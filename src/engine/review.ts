import type { Argument, Entry, Issue, IssueCode, Project } from "../protocol.js";
import { analyzer, type Message } from "./messages.js";
import { checkPointer, checkSettings, describe, record, stringField } from "./validation.js";

function issue(code: IssueCode, severity: Issue["severity"], message: string, detail?: string): Issue {
  return detail === undefined ? { code, severity, message }
    : { code, severity, message: `${message} ${detail}`, detail };
}

function same<T>(a: Set<T>, b: Set<T>) {
  return a.size === b.size && [...a].every(item => b.has(item));
}

function compare(source: Message, target: Message, issues: Issue[]) {
  for (const [name, expected] of source.uses) {
    const actual = target.uses.get(name);
    if (!actual) {
      issues.push(issue("missing-argument", "error", "Missing argument", name));
    } else if (!same(expected.kinds, actual.kinds)) {
      const detail = `${name} (${[...expected.kinds].join(", ")} → ${[...actual.kinds].join(", ")})`;
      issues.push(issue("argument-type", "error", "Argument types differ for", detail));
    } else {
      const matchingGroups = same(expected.selectors, actual.selectors);
      if (!matchingGroups) {
        issues.push(issue("selector-mismatch", "error", "Check select labels and exact numeric cases for", name));
      }
      // A label change alone should not also produce an offset error. When
      // labels match, check that each group kept its own offset.
      if (!same(expected.offsets, actual.offsets) || (matchingGroups && !same(expected.groupOffsets, actual.groupOffsets))) {
        issues.push(issue("offset-mismatch", "error", "Plural offsets differ for", name));
      }
    }
  }
  for (const name of target.uses.keys()) {
    if (!source.uses.has(name)) issues.push(issue("extra-argument", "error", "Unexpected argument", name));
  }
  if (!same(source.tags, target.tags)) {
    const tags = [...new Set([...source.tags, ...target.tags])].filter(t => source.tags.has(t) !== target.tags.has(t));
    issues.push(issue("tag-mismatch", "error", "Rich-text tags differ", tags.join(", ")));
  }
}

function inspect(text: string | null, analyze: (text: string) => Message,
                 side: "source" | "target", issues: Issue[]): Message | undefined {
  if (text === null) return;
  try {
    return analyze(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Invalid message.";
    issues.push(issue(`${side}-syntax`, "error", side === "source" ? "Invalid source." : "Invalid translation.", reason));
  }
}

function fold(text: string, locale: string) {
  return text.normalize("NFC").toLocaleLowerCase(locale);
}

function differentWhitespace(a: string, b: string) {
  const leading = (s: string) => s.slice(0, s.length - s.trimStart().length);
  const trailing = (s: string) => s.slice(s.trimEnd().length);
  return leading(a) !== leading(b) || trailing(a) !== trailing(b);
}

// Reuse locale and glossary preparation within a single synchronous operation.
// No state from one project or review is retained between calls.
export function reviewer(project: Project) {
  const readSource = analyzer(new Intl.Locale(project.sourceLocale), project.syntax);
  const readTarget = analyzer(new Intl.Locale(project.targetLocale), project.syntax);
  const glossary = (project.glossary ?? []).map(term => ({
    source: fold(term.source, project.sourceLocale),
    target: fold(term.target, project.targetLocale),
    detail: `${term.source} → ${term.target}`,
  }));

  return function review(source: string | null, target: string | null, state: Entry["state"] = "current") {
    const issues: Issue[] = [];
    if (state === "changed") issues.push(issue("changed", "warning", "The source changed. Review the translation."));
    if (state === "orphan") issues.push(issue("orphan", "warning", "This translation has no current source."));
    if (target === null) issues.push(issue("missing", "error", "Missing translation."));
    const original = inspect(source, readSource, "source", issues);
    const translated = inspect(target, readTarget, "target", issues);
    if (source !== null && target !== null) {
      if (source && !target) {
        issues.push(issue("empty", "error", "The translation is empty."));
      } else {
        if (original && translated) compare(original, translated, issues);
        if (source && source === target) {
          issues.push(issue("unchanged", "warning", "The translation matches the source exactly."));
        }
        if (differentWhitespace(source, target)) {
          issues.push(issue("edge-space", "warning", "Leading or trailing whitespace differs."));
        }
        if (glossary.length) {
          const from = fold(source, project.sourceLocale);
          const to = fold(target, project.targetLocale);
          for (const term of glossary) {
            if (from.includes(term.source) && !to.includes(term.target)) {
              issues.push(issue("term", "warning", "Check glossary term", term.detail));
            }
          }
        }
      }
    }
    const args: Argument[] = original?.arguments ?? (source === null ? translated?.arguments ?? [] : []);
    return { issues, arguments: args };
  };
}
export type Review = ReturnType<typeof reviewer>;

export function checkText(project: Project, entry: Entry, value: string): Issue[] {
  checkSettings(project);
  record(entry, "entry", ["key", "source"], [
    "previous", "state", "before", "target", "reviewed", "issues", "suggestions", "arguments",
  ]);
  checkPointer(entry.key);
  if (entry.source === null) throw new Error(`Cannot translate orphan ${describe(entry.key)}.`);
  stringField(entry.source, "Entry source");
  stringField(value, "Translation");
  return reviewer(project)(entry.source, value).issues;
}
