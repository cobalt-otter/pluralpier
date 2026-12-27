import { audit, makePatch, applyPatch } from "../src/index.js";
import { serializeDocument } from "../src/exchange.js";
import type { Audit, Entry, Patch, Project } from "../src/index.js";
import { t } from "./ui.js";

function rank(entry: Entry) {
  if (entry.state === "changed") return 0;
  if (entry.state === "missing") return 1;
  if (entry.state === "orphan") return 4;
  if (entry.issues.some(issue => issue.severity === "error")) return 2;
  return entry.issues.length ? 3 : 5;
}

// A project stays immutable. Only validated approvals affect its audit or downloads.
// Reopening an edit moves it out of the patch and back to a private per-key draft.
export class Review {
  readonly drafts = new Map<string, string>();
  readonly samples = new Map<string, Record<string, string | number>>();
  readonly order: Map<string, number>;
  patch: Patch;
  report: Audit;
  index: Map<string, Entry>;

  constructor(readonly project: Project, readonly filename?: string) {
    this.report = audit(project);
    serializeDocument(project);
    this.report.entries.sort((a, b) => rank(a) - rank(b));
    this.order = new Map(this.report.entries.map((entry, i) => [entry.key, i]));
    this.index = new Map(this.report.entries.map(entry => [entry.key, entry]));
    this.patch = {
      format: "pluralpier.patch/1", sourceLocale: project.sourceLocale,
      targetLocale: project.targetLocale, syntax: project.syntax, changes: [],
    };
  }

  get dirty() { return this.patch.changes.length + this.drafts.size > 0; }

  value(entry: Entry) { return this.drafts.get(entry.key) ?? entry.target ?? ""; }

  write(entry: Entry, value: string) {
    if (value === (entry.target ?? "")) this.drafts.delete(entry.key);
    else this.drafts.set(entry.key, value);
  }

  private set(edits: Map<string, string | null>) {
    const patch = makePatch(this.project, Array.from(edits, ([key, value]) => ({ key, value })));
    // The entire patch must be reopenable and its combined target must fit.
    // Keep every live field untouched if either validation fails.
    serializeDocument(patch);
    const report = audit(this.project, patch);
    report.entries.sort((a, b) => this.order.get(a.key)! - this.order.get(b.key)!);
    const index = new Map(report.entries.map(entry => [entry.key, entry]));
    this.report = report;
    this.index = index;
    this.patch = patch;
  }
  private edits() {
    return new Map(this.patch.changes.map(change => [change.key, change.value]));
  }
  approve(key: string, value: string | null) {
    this.set(this.edits().set(key, value));
    this.drafts.delete(key);
  }
  undo(key: string, reopen = false) {
    const edits = this.edits();
    const value = edits.get(key);
    edits.delete(key);
    this.set(edits);
    if (reopen && typeof value === "string") this.write(this.index.get(key)!, value);
  }
  // Some edits only fit together, e.g. one shortened string offsets a longer
  // one. Withdraw as a single operation, keeping actual text changes editable.
  withdrawAll() {
    const { changes } = this.patch;
    this.set(new Map());
    for (const { key, value } of changes) {
      if (value !== null) this.write(this.index.get(key)!, value);
    }
  }
  // Check the original metadata before extracting edits. A patch must never be
  // rebased onto different files by rebuilding it from its key/value pairs.
  inspect(patch: Patch) {
    applyPatch(this.project, patch);
    const edits = this.edits();
    for (const { key, value } of patch.changes) {
      if (this.drafts.has(key) || (edits.has(key) && edits.get(key) !== value))
        throw new Error(t("Conflicts with a local edit", "与本地编辑冲突") + " · " + key);
      edits.set(key, value);
    }
    return edits;
  }
  merge(patch: Patch) {
    this.set(this.inspect(patch));
  }
}
