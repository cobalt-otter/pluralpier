// The same project, audit and patch formats travel between the browser and CLI.
export type Syntax = "icu" | "interpolation" | "plain";
export interface Term {
  source: string;
  target: string;
}

export interface Project {
  format: "pluralpier.project/1";
  sourceLocale: string;
  targetLocale: string;
  syntax: Syntax;
  /** Text of a strict nested JSON object with string leaves. */
  source: string;
  target: string;
  /** Previous source catalog, used to detect source changes and moved keys. */
  previous?: string;
  glossary?: Term[];
}

export type State = "missing" | "changed" | "orphan" | "current";
export type IssueCode =
  | "missing" | "changed" | "orphan" | "empty" | "source-syntax" | "target-syntax"
  | "missing-argument" | "extra-argument" | "argument-type" | "tag-mismatch"
  | "selector-mismatch" | "offset-mismatch" | "term" | "edge-space" | "unchanged";
export interface Issue {
  code: IssueCode;
  severity: "error" | "warning";
  /** Plain-text diagnostic. The UI can localize via code and details. */
  message: string;
  detail?: string;
}

export interface Suggestion {
  kind: "moved" | "reuse";
  from: string;
  text: string;
}

export interface Argument {
  name: string;
  kind: "string" | "number" | "date" | "time" | "plural" | "ordinal" | "select";
  options?: string[];
}
export interface Entry {
  /** RFC 6901 JSON Pointer, including a leading slash. */
  key: string;
  state: State;
  source: string | null;
  previous: string | null;
  /** Value in the input translation. null means no such key, distinct from "". */
  before: string | null;
  /** Value after an optional patch. */
  target: string | null;
  reviewed: boolean;
  issues: Issue[];
  arguments: Argument[];
  suggestions: Suggestion[];
}
export interface Audit {
  entries: Entry[];
  summary: {
    /** Number of entries, excluding removed orphans. */
    total: number;
    /** Number of error and warning diagnostics, not number of keys. */
    errors: number;
    warnings: number;
    reviewed: number;
    states: Record<State, number>;
  };
}

export interface Edit {
  key: string;
  /** null only permits a deliberate deletion of an orphaned translation. */
  value: string | null;
}
export interface Change extends Edit {
  source: string | null;
  before: string | null;
  /** Exact prior source, used to prevent an acknowledgement outliving its basis. */
  previous: string | null;
}
export interface Patch {
  format: "pluralpier.patch/1";
  sourceLocale: string;
  targetLocale: string;
  syntax: Syntax;
  changes: Change[];
}
export interface Preview {
  text: string;
  /** Placeholders and select labels, in first appearance order. */
  arguments: Argument[];
  /** Sample values used to format the result. Dates use UTC epoch milliseconds. */
  values: Record<string, string | number>;
}
