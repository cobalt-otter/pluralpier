# Review engine

The seven functions in [the public contract](contract.md) run synchronously in memory. They return new data, leave the supplied objects alone and perform no I/O. Decode UTF-8 strictly before passing strings to the engine. Keep project and patch files private when they contain sensitive copy.

## A review from JavaScript

```js
import { applyPatch, audit, checkText, makePatch, parseProject } from "pluralpier"

const project = parseProject(projectText)
const row = audit(project).entries.find(entry => entry.key === "/menu/save")
if (row && row.source !== null) {
  const issues = checkText(project, row, "Enregistrer")
  if (!issues.some(issue => issue.severity === "error")) {
    const patch = makePatch(project, [{ key: row.key, value: "Enregistrer" }])
    const report = audit(project, patch)
    const targetText = applyPatch(project, patch)
    // Show report.summary and offer targetText as a separate download.
  }
}
```

Use `parsePatch` for a received patch. It checks the document structure, rejects duplicate changes and sorts by JSON Pointer. Pass the result intact to `audit` or `applyPatch` to verify it against the project. Rebuilding an incoming patch with `makePatch` would replace the evidence needed to catch stale approvals. A patch provides no proof of who approved it.

## Keys, edits and conflicts

- Catalogs are strict JSON objects. Duplicate names after decoding escapes, arrays, non-string leaves and unpaired surrogates fail import. Empty objects and empty string values are valid. Direct JavaScript inputs should use ordinary data records and dense arrays. Getters, unknown document fields and class instances are rejected. Use the text parsers for untrusted input. JavaScript proxies can execute code during property inspection.
- A key is a JSON Pointer. Each segment escapes `~` as `~0` and `/` as `~1`. The empty property name maps to `/`. A dot is literal. Maps keep keys such as `__proto__` separate from inherited properties. Entries and patch changes use UTF-16 code unit order.
- A change records the exact decoded source, prior source and original translation at its key. Absent strings use `null`. A source change requires an existing prior message at the same key, including a prior empty string. A missing target takes precedence. Without prior text the engine cannot infer a change.
- Review may acknowledge unchanged text. Keep the patch with the original project to retain that decision. The output catalog alone has no review history. The reviewed count covers surviving entries. Deleted orphans disappear from the audit.
- Both review and application check locale tags and syntax exactly, compare the three recorded values and recheck the proposed text. A blocking error on a reviewed key aborts the operation. Unrelated findings remain visible in the audit. `checkText` uses the supplied entry and review settings for a fast draft check. The patch operations independently read the catalogs.
- Only `value: null` deletes an actual orphan. Empty parent objects remain. A patch cannot write through an existing string or replace an object, even if empty. Changes between an object and a string require a separate catalog migration.
- Application groups edits by path and copies untouched ranges from the original JSON. Existing property order, escapes and spacing survive value updates. Insertions append in pointer order with inferred indentation. Deletions may adjust adjacent whitespace. The complete output must pass catalog validation.

## What the checks mean

The engine checks structure and provides review hints. A fluent speaker should verify meaning, tone, grammar and the behavior of the translated message in the application.

ICU mode uses the pinned FormatJS parser and formatter. It visits all branches, requires `other`, checks argument names and all formatting roles per name, and compares rich-text tag names. Repeated select controls retain their groups of labels. Plurals and ordinals preserve offsets and exact integer cases such as `=0`. Use canonical integers and nonnegative offsets. Named plural forms can vary across languages. The engine recognizes the six standard categories and leaves their selection to the runtime's `Intl.PluralRules`. It does not require every possible category or flag unreachable categories.

Argument order, repetition counts, placement within branches, placement of `#`, tag nesting across languages and style equivalence are outside the comparison. FormatJS checks syntax within each message. Parsed skeletons are checked against the runtime's formatters. Some unknown style names and skeleton tokens fall back to defaults in FormatJS. Use an explicit currency skeleton such as `::currency/EUR`. No application-specific named formats or tag handlers are loaded.

Interpolation mode accepts `{{name}}` and `{{ user.name }}`. Each nonempty segment may contain Unicode letters, combining marks, numbers, underscores, hyphens and dollar signs. Dots are part of the sample value key. Double braces are reserved for placeholders. Plain mode preserves the entire string.

`preview` returns one control per name and the values used. Numeric arguments accept finite numbers or numeric strings. Date and time controls use UTC epoch milliseconds. The defaults are 2 for numbers, a fixed UTC timestamp for dates, the first select label and Alex for text. Paired rich-text tags contribute their contents. Other text, including markup in supplied values, can appear verbatim. Render the result and diagnostics with `textContent`. Locale support, formatting and fallback depend on the host's Intl data.

Glossary hints use NFC normalization, locale-specific lowercase conversion and substring matching. They can match a part of a word or a placeholder. Suggestions use exact source strings. An orphan may supply a move if its former source matches and the translation passes checks. Reuse comes from current, error-free rows. At most five distinct alternatives appear per row, with moves first. Applying one never removes another key.

## Resource limits

String limits count JavaScript UTF-16 code units. The CLI and browser enforce an additional 64 MiB UTF-8 size limit on project and patch files. Auditing a patch validates the resulting file as a whole, including its property count and the space consumed by escaping.

| Input or result | Limit |
| --- | --- |
| Project or patch document | 67,108,864 units and 700,000 JSON values |
| Each catalog, including the output | 8,388,608 units, 50,000 properties, 64 levels |
| JSON Pointer | 8,192 units each, 8,388,608 combined per catalog |
| Locale tag | 128 units, accepted by `Intl.Locale` |
| Glossary | 512 pairs, 256 units per nonblank side |
| Edits or changes | 100,000 items, 67,108,864 combined units of field values |
| Message | 65,536 units, 256 distinct arguments, 2,048 elements including choice branches, 64 nested levels |
| Preview | 256 supplied values, 65,536 units per string, 1,048,576 units for estimated expansion and final text |
| Audit | 200,000 combined diagnostics and argument controls |

Excessive message complexity produces a syntax finding during review. Invalid documents, unsupported edits and malformed previews throw an error. The preview estimate includes argument occurrences in all branches. For large catalogs, perform synchronous operations in a worker to keep a browser interface responsive.
