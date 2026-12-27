import type { Audit, Entry, Patch, Project, State, Suggestion } from "./protocol.js";
import { preparePatch } from "./engine/patch.js";
import { reviewer, type Review } from "./engine/review.js";
import { readProject } from "./engine/validation.js";

export { parseProject, parsePatch } from "./engine/validation.js";
export { makePatch, applyPatch } from "./engine/patch.js";
export { preview } from "./engine/messages.js";
export { checkText } from "./engine/review.js";

const MAX_SUGGESTIONS = 5;

function suggest(entries: Entry[], review: Review) {
  // Bounded indexes keep very common source strings from creating an
  // all-pairs search. Prefer exact moves to reuse and stable pointer order.
  const moved = new Map<string, Suggestion[]>();
  const reuse = new Map<string, Suggestion[]>();
  for (const row of entries) {
    const orphan = row.state === "orphan";
    const original = orphan ? row.previous : row.source;
    if (original === null || !row.target || row.state === "changed" ||
        row.issues.some(i => i.severity === "error")) continue;
    const index = orphan ? moved : reuse;
    const list = index.get(original) ?? [];
    // Keep one spare candidate in case the recipient supplied a suggestion.
    if (list.length > MAX_SUGGESTIONS || list.some(item => item.text === row.target)) continue;
    if (orphan && review(original, row.target).issues.some(i => i.severity === "error")) continue;
    list.push({ kind: orphan ? "moved" : "reuse", from: row.key, text: row.target });
    index.set(original, list);
  }
  for (const row of entries) {
    if (row.source === null) continue;
    for (const index of [moved, reuse]) {
      for (const item of index.get(row.source) ?? []) {
        if (item.from === row.key || item.text === row.target ||
            row.suggestions.some(other => other.text === item.text)) continue;
        row.suggestions.push({ ...item });
        if (row.suggestions.length === MAX_SUGGESTIONS) break;
      }
      if (row.suggestions.length === MAX_SUGGESTIONS) break;
    }
  }
}

export function audit(project: Project, patch?: Patch): Audit {
  const files = readProject(project);
  const review = reviewer(project);
  const changes = new Map(patch === undefined ? [] :
    preparePatch(project, files, patch, review).changes.map(change => [change.key, change.value]));
  const keys = new Set([...files.source.leaves.keys(), ...files.target.leaves.keys()]);
  const entries: Entry[] = [];
  const summary: Audit["summary"] = {
    total: 0, errors: 0, warnings: 0, reviewed: 0,
    states: { missing: 0, current: 0, changed: 0, orphan: 0 },
  };
  let details = 0;
  for (const key of [...keys].sort()) {
    const edit = changes.get(key);
    if (edit === null) continue;
    const reviewed = edit !== undefined;
    const source = files.source.leaves.get(key) ?? null;
    const previous = files.previous?.leaves.get(key) ?? null;
    const before = files.target.leaves.get(key) ?? null;
    const target = edit ?? before;
    const state: State = source === null ? "orphan"
      : target === null ? "missing"
      : !reviewed && previous !== null && previous !== source ? "changed" : "current";
    const result = review(source, target, state);
    details += result.issues.length + result.arguments.length;
    if (details > 200_000) throw new Error("Audit exceeds 200000 diagnostics and arguments.");
    entries.push({ key, state, source, previous, before, target, reviewed, ...result, suggestions: [] });
    summary.total++;
    summary.states[state]++;
    if (reviewed) summary.reviewed++;
    for (const issue of result.issues) {
      if (issue.severity === "error") summary.errors++;
      else summary.warnings++;
    }
  }
  suggest(entries, review);
  return { entries, summary };
}
