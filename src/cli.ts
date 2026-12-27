#!/usr/bin/env node
import { constants, closeSync, fstatSync, openSync, readSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { serializeDocument } from "./exchange.js";
import { applyPatch, audit, makePatch, parsePatch, parseProject } from "./index.js";
import type { Audit, Edit, Project } from "./index.js";

const help = `PluralPier 0.1.0 · Local review of translated JSON

  pluralpier init --source en.json --target fr.json --from en --to fr --out review.json
  pluralpier check --project review.json [--patch edits.json]
  pluralpier propose --project review.json --updated fr.new.json --out edits.json
  pluralpier apply --project review.json --patch edits.json --target fr.json --out fr.new.json

Inputs
  Add --previous en.old.json to detect changed source messages, --syntax icu
  (default), interpolation or plain, and optionally --glossary terms.json.
  Instead of --project, use the same inputs as init. With a project, --source,
  --target and --previous replace the embedded files before checking edits.

Checks
  --format text|json|markdown  --fail-on error|warning|never  [--out FILE]
  Reports include key names and diagnostic codes, not the translated copy.
  Defaults are text to stdout and exit 1 for errors. Invalid input or conflicts exit 2.

Decisions
  propose includes changed translations. Repeat --approve /key to accept existing
  text after review. Use --remove /key for each orphan absent from the updated file.
  Keys are JSON Pointers. Outputs are new files. Project and patch files contain copy.
  apply checks every edited key. Use check for a separate whole-project audit.
`;

const common = ["project", "source", "target", "previous", "from", "to", "syntax", "glossary", "out"];
const commandOptions = new Map([
  ["init", common.filter((name) => name !== "project")],
  ["check", [...common, "patch", "format", "fail-on"]],
  ["propose", [...common, "updated", "approve", "remove"]],
  ["apply", [...common, "patch"]],
]);
type Options = { [key: string]: string[] | undefined };

function optionsFor(command: string, args: string[]): Options {
  const supported = commandOptions.get(command);
  if (!supported) throw new Error("Expected init, check, propose or apply. See pluralpier --help.");
  const options = Object.fromEntries(supported.map((name) => [name, { type: "string" as const, multiple: true as const }]));
  const { values } = parseArgs({ args, strict: true, allowPositionals: false, options });
  for (const [key, valuesForKey] of Object.entries(values)) {
    if (!valuesForKey || valuesForKey.some((s) => !s.length)) throw new Error("Empty --" + key);
    if (valuesForKey.length > 1 && key !== "approve" && key !== "remove") {
      throw new Error("Repeated --" + key);
    }
    if (new Set(valuesForKey).size !== valuesForKey.length) throw new Error("Repeated --" + key + " value");
  }
  return values;
}

function required(opts: Options, key: string) {
  const value = opts[key]?.[0];
  if (value === undefined) throw new Error("Missing --" + key);
  return value;
}

function read(path: string, maxMiB = 64, preserveBOM = false): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error("Expected a regular file.");
    if (info.size > maxMiB * 1024 * 1024) throw new Error("Input exceeds " + maxMiB + " MiB.");
    const data = Buffer.alloc(info.size + 1);
    let pos = 0;
    while (pos < data.length) {
      const got = readSync(fd, data, pos, data.length - pos, null);
      if (!got) break;
      pos += got;
    }
    if (pos !== info.size || fstatSync(fd).mtimeMs !== info.mtimeMs) throw new Error("Input changed while reading.");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: preserveBOM }).decode(data.subarray(0, pos));
  } finally {
    closeSync(fd);
  }
}

function newFile(path: string, data: string) {
  // Exclusive creation also rejects existing symlinks and protects input files.
  writeFileSync(path, data, { flag: "wx", mode: 0o600, flush: true });
}

function load(opts: Options): Project {
  const original = opts.project && parseProject(read(required(opts, "project")));
  if (original && (opts.from || opts.to || opts.syntax || opts.glossary)) {
    throw new Error("Use the locales, syntax and glossary from the project, or start a new review.");
  }
  const base = original ?? {
    format: "pluralpier.project/1",
    sourceLocale: required(opts, "from"),
    targetLocale: required(opts, "to"),
    syntax: opts.syntax?.[0] ?? "icu",
  };
  const input: Record<string, unknown> = { ...base };
  for (const key of ["source", "target", "previous"]) {
    if (opts[key] || (!original && key !== "previous")) input[key] = read(required(opts, key), 32, true);
  }
  let text = JSON.stringify(input);
  if (opts.glossary) {
    const glossary = read(required(opts, "glossary"), 2);
    let terms: unknown;
    try {
      terms = JSON.parse(glossary);
    } catch {
      // Native JSON diagnostics can contain a literal excerpt of private copy.
      throw new Error("Invalid glossary JSON. Check commas, quotes and brackets.");
    }
    if (!Array.isArray(terms)) throw new Error("Expected a glossary array.");
    // Preserve the raw text so the same duplicate-key checks apply to all inputs.
    text = text.slice(0, -1) + ',"glossary":' + glossary + '}';
  }
  return parseProject(text);
}

function propose(project: Project, opts: Options) {
  const updated = read(required(opts, "updated"), 32, true);
  const before = new Map(audit(project).entries.map((e) => [e.key, e]));
  const actual = new Map(audit({ ...project, target: updated }).entries.map((e) => [e.key, e.target]));
  const removals = new Set(opts.remove);
  const approvals = new Set(opts.approve);
  const edits: Edit[] = [];
  for (const key of actual.keys()) {
    if (!before.has(key)) throw new Error("Updated catalog introduced an unknown key " + key);
  }
  for (const [key, entry] of before) {
    const value = actual.get(key) ?? null;
    if (value === null && entry.target !== null) {
      if (entry.state !== "orphan" || !removals.delete(key)) {
        throw new Error("Unapproved removal at " + key + ". Only orphaned keys can be removed with --remove.");
      }
      edits.push({ key, value });
    } else if (value !== entry.target) {
      edits.push({ key, value });
    } else if (value !== null && entry.source !== null && approvals.delete(key)) {
      edits.push({ key, value });
    }
  }
  if (removals.size) throw new Error("--remove must name an omitted orphan.");
  if (approvals.size) throw new Error("--approve must name an unchanged, translated source key.");
  const patch = makePatch(project, edits);
  // Also check structural compatibility before handing the file to someone else.
  applyPatch(project, patch);
  return patch;
}

function quoted(text: string) {
  return JSON.stringify(text).replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, (c) =>
    "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}
function markdownKey(text: string) {
  return quoted(text).slice(1, -1).replace(/[&<>`|\[\]\\]/g, (ch) => "&#" + ch.charCodeAt(0) + ";");
}

function report(result: Audit, format: string) {
  const { summary, entries } = result;
  const findings = entries.flatMap((entry) => entry.issues.map(({severity, code}) => ({
    key: entry.key, severity, code,
  })));
  if (format === "json") return JSON.stringify({ summary, findings }, null, 2) + "\n";
  const header = summary.total + " keys · " + summary.errors + " errors · " + summary.warnings +
    " warnings · " + summary.reviewed + " reviewed";
  if (format === "text") {
    return [header, ...findings.map((f) => f.severity + "  " + f.code + "  " + quoted(f.key))].join("\n") + "\n";
  }
  if (format === "markdown") {
    const lines = ["## PluralPier", "", header, ""];
    if (findings.length) lines.push("| Level | Check | JSON Pointer |", "| --- | --- | --- |");
    for (const f of findings) lines.push("| " + f.severity + " | " + f.code + " | `" + markdownKey(f.key) + "` |");
    return lines.join("\n") + "\n";
  }
  throw new Error("Expected --format text, json or markdown.");
}

function main(args: string[]) {
  if (args.length === 1 && args[0] === "--version") return console.log("0.1.0");
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) return process.stdout.write(help);
  const [command, ...rest] = args;
  const opts = optionsFor(command, rest);
  const project = load(opts);
  if (command === "check") {
    const threshold = opts["fail-on"]?.[0] ?? "error";
    if (!["error", "warning", "never"].includes(threshold)) throw new Error("Unknown --fail-on threshold.");
    const patch = opts.patch && parsePatch(read(required(opts, "patch")));
    const result = audit(project, patch);
    const data = report(result, opts.format?.[0] ?? "text");
    if (opts.out) newFile(required(opts, "out"), data);
    else process.stdout.write(data);
    const { errors, warnings } = result.summary;
    if (threshold !== "never" && (errors || (threshold === "warning" && warnings))) process.exitCode = 1;
    return;
  }
  const out = required(opts, "out");
  if (command === "apply") {
    newFile(out, applyPatch(project, parsePatch(read(required(opts, "patch")))));
  } else {
    const result = command === "init" ? project : propose(project, opts);
    newFile(out, serializeDocument(result));
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : "Unable to process request";
  process.stderr.write("pluralpier: " + quoted(message.slice(0, 500)).slice(1, -1) + "\n");
  process.exitCode = 2;
}
