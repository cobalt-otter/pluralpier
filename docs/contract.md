# The review model

PluralPier reviews one target language at a time. Import two strict UTF-8 JSON objects with string leaves and optionally an older source file. Nested keys and flat keys may coexist. A literal key named `cart.total` and a key nested inside `cart` occupy separate rows, identified by JSON Pointers. An empty object is allowed. Array and non-string leaves are rejected. A saved project embeds the full input text. A patch contains only reviewed keys and the exact old and new text needed to check those edits. Both files can contain sensitive copy. Share them deliberately.

`src/protocol.ts` defines the serialized file shapes and result types. The public ES module exposes these synchronous functions. Invalid documents, incompatible edits and malformed previews throw an Error with a concise plain-text diagnostic.

```ts
parseProject(text: string): Project
parsePatch(text: string): Patch
audit(project: Project, patch?: Patch): Audit
checkText(project: Project, entry: Entry, value: string): Issue[]
makePatch(project: Project, edits: Edit[]): Patch
applyPatch(project: Project, patch: Patch): string
preview(text: string, locale: string, syntax: Syntax,
        values?: Record<string, string | number>): Preview
```

## States and review

- **Missing**. A source key has no translation. An empty string remains distinct and is diagnosed separately.
- **Changed**. A translation exists and its source differs from the previous source under the same key. Without a previous file this signal is unavailable.
- **Orphan**. A translated key no longer appears in the current source. Removal always requires a deliberate edit.
- **Current**. No source change was detected. Check the diagnostics before treating it as ready.

The base state reflects the two sources and original translation. In an audit with a patch, entries use their effective new translation. A reviewed change becomes current, a filled missing translation becomes current, and a deleted orphan disappears. Reviewed acknowledgements are meaningful even when the target text is unchanged. Malformed messages, missing translations, empty translations of nonempty sources and incompatible arguments are errors. Source changes, redundant keys, suspicious whitespace, unchanged copy or glossary mismatches are advisory. `checkText` tests one proposed translation as reviewed, without reparsing the entire project. Every suggestion is advisory. Moved keys require an exact match to the former source under a now orphaned key. Reuse only considers equal source messages with compatible translations. A suggestion never removes its source key.

## Applying changes

An edit can replace a translation, add a missing translation, confirm existing text or delete an orphan. Patches are sorted by canonical pointer. A patch cannot silently discard a sibling, replace a non-string subtree or mix two different languages or syntax modes. Review and apply validate every change against the exact current source, previous source and original target. An unrelated edit elsewhere should not block application. Duplicate changes, invalid pointers, edits on missing source keys other than removing an actual orphan, altered inputs for reviewed keys and new blocking diagnostic errors abort the operation. No partial output is returned. Changes do not exempt the rest of the project from audit. Patch data is parsed as untrusted input. A patch is not an authentication mechanism.

The output of `applyPatch` is the updated JSON text, never a filesystem write. Preserve unrelated values, key order, original line breaks and indentation where practical. Only changed values are rewritten when every edit updates an existing string. Empty patches and unchanged approvals preserve the original file byte for byte. A leading UTF-8 byte-order mark in a catalog is part of that text and survives edits. An audit with a patch checks the combined output against the same catalog limits as the writer. The CLI writes a separate output file.

## Message syntax

ICU mode validates MessageFormat messages including plural, select and rich-text tags. Exact numeric selectors, offsets, argument usage and non-plural select labels matter. Plural categories can differ between languages. The editor renders previews as text. Interpolation mode handles double-brace variable names such as `{{name}}`, including dotted names. Plain mode treats all braces as text. Preview values are local examples and can be overridden. Timestamps are displayed in UTC for reproducibility. Review possible changes of meaning with a fluent speaker.
