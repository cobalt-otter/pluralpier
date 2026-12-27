import { parseTree, type Node } from "jsonc-parser";
import type { Change, Edit, Patch, Project } from "../protocol.js";
import { reviewer, type Review } from "./review.js";
import {
  catalog, checkEdits, checkPatch, compareKeys, describe, MAX_CATALOG, readProject, type Catalogs,
} from "./validation.js";

function basis(files: Catalogs, key: string) {
  return {
    source: files.source.leaves.get(key) ?? null,
    previous: files.previous?.leaves.get(key) ?? null,
    before: files.target.leaves.get(key) ?? null,
  };
}

function validate(files: Catalogs, change: Change, review: Review) {
  const { key, value } = change;
  const at = describe(key);
  const actual = basis(files, key);
  for (const field of ["source", "previous", "before"] as const) {
    if (actual[field] !== change[field]) {
      const name = field === "before" ? "target" : field;
      throw new Error(`Patch conflict at ${at}. The ${name} text has changed.`);
    }
  }
  if (value === null) {
    if (actual.source !== null || actual.before === null) throw new Error(`Only an orphan can be deleted at ${at}.`);
    return;
  }
  if (actual.source === null) throw new Error(`No source message at ${at}.`);
  // Check against the original structure even if another edit would remove
  // the blocking string. Never reinterpret an object as an absent translation.
  if (files.target.objects.has(key)) throw new Error(`Cannot replace a target object at ${at}.`);
  for (let i = key.indexOf("/", 1); i !== -1; i = key.indexOf("/", i + 1)) {
    if (files.target.leaves.has(key.slice(0, i))) {
      throw new Error(`Cannot insert ${at} beneath an existing target string.`);
    }
  }
  const blocking = review(actual.source, value).issues.find(i => i.severity === "error");
  if (blocking) throw new Error(`Invalid edit at ${at}. ${blocking.message}`);
}

function checkedChanges(project: Project, files: Catalogs, patch: Patch, review: Review) {
  checkPatch(patch);
  for (const field of ["sourceLocale", "targetLocale", "syntax"] as const) {
    if (patch[field] !== project[field]) throw new Error(`Patch ${field} does not match the project.`);
  }
  for (const change of patch.changes) validate(files, change, review);
  return [...patch.changes].sort(compareKeys);
}

export function makePatch(project: Project, edits: Edit[]): Patch {
  const files = readProject(project);
  checkEdits(edits);
  const review = reviewer(project);
  const changes = edits.map(({ key, value }) => {
    const change = { key, ...basis(files, key), value };
    validate(files, change, review);
    return change;
  });
  const { sourceLocale, targetLocale, syntax } = project;
  return { format: "pluralpier.patch/1", sourceLocale, targetLocale, syntax, changes: changes.sort(compareKeys) };
}

type Branch = Map<string, Branch | string | null>;

function editTree(changes: Change[]) {
  const root: Branch = new Map();
  for (const { key, value, before } of changes) {
    if (value === before) continue;
    const path = key.slice(1).split("/").map(s => s.replaceAll("~1", "/").replaceAll("~0", "~"));
    let parent = root;
    for (const name of path.slice(0, -1)) {
      const branch = parent.get(name);
      if (branch === undefined) {
        const child: Branch = new Map();
        parent.set(name, child);
        parent = child;
      } else if (branch instanceof Map) parent = branch;
      else throw new Error(`Conflicting edits at ${describe(key)}.`);
    }
    parent.set(path[path.length - 1], value);
  }
  return root;
}

const end = (node: Node) => node.offset + node.length;

// Render a tree of edits against token ranges from the validated original.
// Existing members stay in file order (including integer-like names). This
// also avoids reparsing the whole catalog once for every insertion/deletion.
function render(text: string, edits: Branch): string {
  const root = parseTree(text)!;
  const layout = /(\r\n|\r|\n)([ \t]*)"/.exec(text);
  const newline = layout?.[1] ?? /\r\n|\r|\n/.exec(text.slice(root.offset, end(root)))?.[0] ?? "";
  const indent = layout?.[2].slice(0, 16) ?? "  ";
  const parts: string[] = [];
  let length = 0;
  function emit(part: string) {
    length += part.length;
    if (length > MAX_CATALOG) throw new Error("Updated target exceeds the catalog size limit.");
    parts.push(part);
  }

  function object(branch: Branch, node: Node | undefined, depth: number) {
    const members = node?.children ?? [];
    const first = members[0];
    const last = members[members.length - 1];
    const leading = first ? text.slice(node!.offset + 1, first.offset) : "";
    const gap = newline ? newline + indent.repeat(depth + 1) : "";
    const closing = newline ? newline + indent.repeat(depth) : "";
    let wrote = false;
    emit("{");
    for (let i = 0; i < members.length; i++) {
      const property = members[i];
      const [name, value] = property.children!;
      const replacement = branch.get(name.value);
      branch.delete(name.value);
      if (replacement === null) continue;

      emit(wrote ? text.slice(end(members[i - 1]), property.offset) : leading);
      wrote = true;
      if (replacement === undefined) {
        emit(text.slice(property.offset, end(property)));
      } else {
        emit(text.slice(property.offset, value.offset));
        if (typeof replacement === "string") emit(JSON.stringify(replacement));
        else object(replacement, value, depth + 1);
      }
    }
    for (const [name, replacement] of branch) {
      if (replacement === null) throw new Error("Cannot delete an absent target.");
      if (wrote) emit(",");
      emit(first && leading.length <= 256 ? leading : gap);
      wrote = true;
      emit(JSON.stringify(name));
      emit(newline ? ": " : ":");
      if (typeof replacement === "string") emit(JSON.stringify(replacement));
      else object(replacement, undefined, depth + 1);
    }
    emit(last ? text.slice(end(last), end(node!) - 1) : closing);
    emit("}");
  }

  emit(text.slice(0, root.offset));
  object(edits, root, 0);
  emit(text.slice(end(root)));
  return parts.join("");
}

// Both the audit and the writer must validate the final document. Two valid
// edits can together exceed the property, path or file budget.
export function preparePatch(project: Project, files: Catalogs, patch: Patch, review: Review) {
  const changes = checkedChanges(project, files, patch, review);
  const edits = editTree(changes);
  if (!edits.size) return { changes, output: project.target };
  const bom = project.target.startsWith("\uFEFF") ? "\uFEFF" : "";
  const output = bom + render(project.target.slice(bom.length), edits);
  catalog(output, "updated target");
  return { changes, output };
}

export function applyPatch(project: Project, patch: Patch): string {
  return preparePatch(project, readProject(project), patch, reviewer(project)).output;
}
