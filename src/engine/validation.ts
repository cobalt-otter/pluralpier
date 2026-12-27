import { printParseErrorCode, visit } from "jsonc-parser";
import type { Change, Edit, Patch, Project, Syntax } from "../protocol.js";

export const MAX_MESSAGE = 65_536;
export const MAX_CATALOG = 8 * 1024 * 1024;
const MAX_DOCUMENT = 64 * 1024 * 1024;
const MAX_MEMBERS = 50_000;
const MAX_DEPTH = 64;
const MAX_POINTER = 8_192;
const MAX_PATHS = 8 * 1024 * 1024;

export function describe(value: string): string {
  return JSON.stringify(value.length > 128 ? value.slice(0, 128) + "…" : value);
}

export function stringField(value: unknown, label: string, limit = MAX_MESSAGE): asserts value is string {
  if (typeof value !== "string") throw new Error(`${label} must be a string.`);
  if (value.length > limit) throw new Error(`${label} exceeds the ${limit} character limit.`);
  // With the Unicode flag a valid surrogate pair is one non-surrogate code point.
  if (/[\uD800-\uDFFF]/u.test(value)) throw new Error(`${label} contains an unpaired surrogate.`);
}

// Inspect names before JSON.parse can collapse duplicates. Abort the visitor at
// the first error, including excessive nesting, instead of using error recovery.
function document(text: string, label: string, catalog = false): unknown {
  stringField(text, label, catalog ? MAX_CATALOG : MAX_DOCUMENT);
  // Keep the original catalog text intact for round trips. Only its parser
  // view skips an optional leading byte-order mark.
  if (catalog && text.startsWith("\uFEFF")) text = text.slice(1);
  const stack: Set<string>[] = [];
  let count = 0;
  const budget = catalog ? MAX_MEMBERS + 1 : 700_000;
  function item() {
    if (++count > budget) throw new Error(`${label} exceeds the JSON value limit (${budget}).`);
  }
  function open() {
    item();
    if (stack.length >= MAX_DEPTH) throw new Error(`${label} exceeds the nesting limit (${MAX_DEPTH}).`);
    stack.push(new Set());
  }
  function close() { stack.pop(); }

  visit(text, {
    onArrayBegin: open, onArrayEnd: close, onObjectBegin: open, onObjectEnd: close,
    onLiteralValue: item,
    onObjectProperty(name, _offset, _length, line, column) {
      const seen = stack[stack.length - 1];
      if (seen.has(name)) {
        throw new Error(`${label} has duplicate key ${describe(name)} at ${line + 1}:${column + 1}.`);
      }
      seen.add(name);
    },
    onError(code, _offset, _length, line, column) {
      throw new Error(`Invalid ${label} JSON at ${line + 1}:${column + 1} (${printParseErrorCode(code)}).`);
    },
  }, { disallowComments: true, allowTrailingComma: false });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid ${label} JSON.`);
  }
}

// Public functions accept ordinary JS data as well as parsed documents. Read
// only own data properties and reject sparse arrays, getters and extra fields.
export function record(value: unknown, label: string, required?: string[], optional: string[] = []): void {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    throw new Error(`${label} must be an object.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || (required && !required.includes(key) && !optional.includes(key))) {
      throw new Error(`Unexpected field in ${label}: ${describe(String(key))}.`);
    }
    const field = Object.getOwnPropertyDescriptor(value, key)!;
    if (!field.enumerable || !("value" in field)) {
      throw new Error(`${label} field ${describe(key)} must be a data property.`);
    }
  }
  for (const name of required ?? []) {
    if (!Object.hasOwn(value, name)) throw new Error(`Missing ${label} field ${name}.`);
  }
}

function list(values: unknown, label: string, limit: number) {
  if (!Array.isArray(values) || Object.getPrototypeOf(values) !== Array.prototype || values.length > limit) {
    throw new Error(`${label} must be an array with at most ${limit} entries.`);
  }
  if (Reflect.ownKeys(values).length !== values.length + 1) throw new Error(`Invalid ${label} array.`);
  for (let i = 0; i < values.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(values, i);
    if (!descriptor?.enumerable || !("value" in descriptor)) throw new Error(`Invalid ${label} item ${i}.`);
  }
}

export function checkLocale(value: string, label: string): Intl.Locale {
  stringField(value, label, 128);
  try {
    return new Intl.Locale(value);
  } catch {
    throw new Error(`Invalid ${label} language tag ${describe(value)}.`);
  }
}

export function checkSyntax(syntax: Syntax) {
  if (syntax !== "plain" && syntax !== "interpolation" && syntax !== "icu") {
    throw new Error("Syntax must be icu, interpolation or plain.");
  }
}

const header = ["format", "sourceLocale", "targetLocale", "syntax"];

export function checkSettings(project: Project) {
  record(project, "project", [...header, "source", "target"], ["previous", "glossary"]);
  if (project.format !== "pluralpier.project/1") throw new Error("Unsupported project format.");
  checkSyntax(project.syntax);
  checkLocale(project.sourceLocale, "sourceLocale");
  checkLocale(project.targetLocale, "targetLocale");
  for (const name of ["source", "target", "previous"] as const) {
    if (name === "previous" && project.previous === undefined) continue;
    // checkText calls this on every keystroke. Only catalog import scans the text.
    if (typeof project[name] !== "string") throw new Error(`${name} catalog must be JSON text.`);
  }
  if (project.glossary !== undefined) {
    list(project.glossary, "glossary", 512);
    for (const term of project.glossary) {
      record(term, "glossary term", ["source", "target"]);
      for (const name of ["source", "target"] as const) {
        stringField(term[name], `glossary ${name}`, 256);
        if (!term[name].trim()) throw new Error(`Glossary ${name} cannot be blank.`);
      }
    }
  }
}

function escapeKey(name: string): string {
  return name.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function checkPointer(key: string) {
  stringField(key, "JSON Pointer", MAX_POINTER);
  if (!key.startsWith("/") || /~(?![01])/.test(key) || key.split("/").length > MAX_DEPTH + 1) {
    throw new Error(`Invalid JSON Pointer ${describe(key)}.`);
  }
}

export interface Catalog {
  leaves: Map<string, string>;
  objects: Set<string>;
}

export function catalog(text: string, label: string): Catalog {
  const leaves = new Map<string, string>();
  const objects = new Set<string>();
  let size = 0;
  function walk(value: unknown, key: string) {
    size += key.length;
    if (key.length > MAX_POINTER || size > MAX_PATHS) {
      throw new Error(`${label} catalog exceeds the JSON Pointer length limit.`);
    }
    if (typeof value === "string" && key) {
      stringField(value, `${label} message at ${describe(key)}`);
      leaves.set(key, value);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      objects.add(key);
      for (const [name, child] of Object.entries(value)) {
        stringField(name, `${label} key`, MAX_POINTER);
        walk(child, key + "/" + escapeKey(name));
      }
    } else {
      throw new Error(key ? `${label} at ${describe(key)} must be a string or object.`
        : `${label} catalog must be a JSON object with string leaves.`);
    }
  }
  walk(document(text, label, true), "");
  return { leaves, objects };
}

export function readProject(project: Project) {
  checkSettings(project);
  return {
    source: catalog(project.source, "source"),
    target: catalog(project.target, "target"),
    previous: project.previous === undefined ? undefined : catalog(project.previous, "previous source"),
  };
}
export type Catalogs = ReturnType<typeof readProject>;

export function parseProject(text: string): Project {
  const project = document(text, "project") as Project;
  readProject(project);
  return project;
}

export function checkEdits(edits: Edit[], patch = false) {
  const label = patch ? "changes" : "edits";
  list(edits, label, 2 * MAX_MEMBERS);
  const seen = new Set<string>();
  let size = 0;
  for (const edit of edits) {
    record(edit, label, patch ? ["key", "value", "source", "before", "previous"] : ["key", "value"]);
    checkPointer(edit.key);
    if (seen.has(edit.key)) throw new Error(`Duplicate ${label} for ${describe(edit.key)}.`);
    seen.add(edit.key);
    size += edit.key.length;
    const change = edit as Change;
    const fields = patch ? ["value", "source", "before", "previous"] as const : ["value"] as const;
    for (const name of fields) {
      const value = change[name];
      if (value === null) continue;
      stringField(value, `${name} at ${describe(edit.key)}`);
      size += value.length;
    }
    if (size > MAX_DOCUMENT) throw new Error(`${label} exceed the document size limit.`);
    if (patch && (change.value === null ? change.source !== null || change.before === null : change.source === null)) {
      throw new Error(`Only an orphaned translation can be deleted at ${describe(change.key)}.`);
    }
  }
}

export function checkPatch(patch: Patch) {
  record(patch, "patch", [...header, "changes"]);
  if (patch.format !== "pluralpier.patch/1") throw new Error("Unsupported patch format.");
  checkSyntax(patch.syntax);
  checkLocale(patch.sourceLocale, "sourceLocale");
  checkLocale(patch.targetLocale, "targetLocale");
  checkEdits(patch.changes, true);
}

export function compareKeys(a: Edit, b: Edit) {
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

export function parsePatch(text: string): Patch {
  const patch = document(text, "patch") as Patch;
  checkPatch(patch);
  patch.changes.sort(compareKeys);
  return patch;
}
