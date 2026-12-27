# PluralPier

**The refund deadline changed from 48 hours to 2. Does every language still say the right thing?**

[Open the review desk](https://cobalt-otter.github.io/pluralpier/) · [Download offline HTML](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.html) · [Single-file CLI](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.mjs) · [简体中文](README.zh-CN.md)

PluralPier compares your current source messages, their previous wording and one translation. A human reviews what changed. The same checks run in the browser, in Node.js and in CI. No account, API key, database or translation service is required.

[![A source diff highlights 48 and 2 in the festival refund rule while the Chinese translation still says 48 hours](docs/workbench.png)](https://cobalt-otter.github.io/pluralpier/)

## A review in a minute

1. Open the [festival demo](https://cobalt-otter.github.io/pluralpier/). The first selected key, `/tickets/refund`, has a perfectly valid translation of the previous rule. Replace **48** with **2** and choose **Approve & next**.
2. In `/booking/count`, preview the English message with 0, 1 and 2 tickets. Try `{count, plural, =0 {尚未选票} other {已选 # 张票}}` in Chinese.
3. Look at `/booking/primary`. Its text matches a retired key, so its earlier translation is available as a suggestion. Reuse it if it fits. Deleting the old key is a separate decision.
4. Open **Edits** to inspect your decisions, then **Export → Checked patch**. Download the original project too if you want to resume later.

**Save before leaving the page.** The desk keeps changes in memory. Only approved entries go into a patch. A full translation export includes other, unreviewed entries as they were. Drafts stay in the tab. Open the project, then load the patch to continue a review.

## When each check helps

| Situation | What PluralPier does |
| --- | --- |
| The English source changed but the key stayed put | Shows the earlier source next to the new text and queues it for review |
| A message moved or the same copy appears elsewhere | Suggests a matching translation and shows its origin |
| A translated string lost a variable | Identifies missing, additional and incompatible arguments |
| A plural or select message has branches | Lets you vary the inputs. Checks named select choices, exact numeric cases and offsets while allowing language-specific plural categories |
| A translator and an engineer edited the same key | Checks the old translation and both source versions before applying the patch |
| A term or surrounding whitespace drifted | Adds an advisory finding a reviewer can inspect |

Use **Open files → Catalogs** to supply nested or flat JSON and choose **ICU**, **Interpolation** for double braces, or **Plain text**. The [workbench guide](docs/workbench.md) covers keyboard controls, glossary hints, locale tags and importing a patch.

## Try the CLI

Download [pluralpier.mjs](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.mjs) and run it with Node.js 22.18 or newer. Verify downloads against the published [checksums](https://github.com/cobalt-otter/pluralpier/releases/latest/download/SHA256SUMS.txt). The CLI file includes its runtime libraries. For the examples below, use the repository's [examples directory](examples/) or extract the [festival review kit](https://github.com/cobalt-otter/pluralpier/releases/latest/download/festival-review.zip) beside the CLI.

```sh
# The sample deliberately starts with 7 errors and 8 warnings.
node pluralpier.mjs check --project examples/festival.project.json --fail-on never

# Inspect the checked edits and run a strict whole-catalog check.
node pluralpier.mjs check --project examples/festival.project.json \
  --patch examples/festival.patch.json --fail-on warning

# Check the inputs on disk before writing a separate output file.
node pluralpier.mjs apply --project examples/festival.project.json \
  --source examples/festival.en.json --previous examples/festival.en.previous.json \
  --target examples/festival.zh-CN.json --patch examples/festival.patch.json \
  --out reviewed.json
```

The checked festival patch addresses 12 translations and removes two obsolete entries. The resulting catalog has 46 messages. The review stores literal before and after values. The original files remain untouched.

### Use it with your repository

```sh
node pluralpier.mjs init --source locales/en.json --previous old/en.json \
  --target locales/fr.json --from en --to fr --syntax icu --out review.json
node pluralpier.mjs check --project review.json --format markdown --out findings.md
```

| Command | What you get |
| --- | --- |
| `init` | A portable review project. Optional `--glossary terms.json` adds source and target pairs |
| `check` | A text, Markdown or JSON report. Add `--patch edits.json` to check a proposed result |
| `propose` | A patch from a revised translation supplied with `--updated FILE`. Repeat `--approve /path` for unchanged acknowledgements and `--remove /path` for intentionally omitted orphans |
| `apply` | A new translation file after validating every patch entry. Unrelated changes to the target are preserved |

Use `check` with `--fail-on error` (default), `warning` or `never`. Exit codes are 0 for a passing run, 1 when findings meet the threshold and 2 for invalid input, conflicts or file errors. File outputs require a new path. A successful apply covers only the edited keys. Run `check` as well to check the entire catalog.

### As a library

Install the [local package](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier-0.1.0.tgz) with `npm install --offline --ignore-scripts ./pluralpier-0.1.0.tgz`. Use the typed ES module in your own tooling.

```js
import { readFileSync } from "node:fs";
import { audit, parseProject } from "pluralpier";

const project = parseProject(readFileSync("examples/festival.project.json", "utf8"));
const { entries } = audit(project);
console.log(entries.filter(e => e.state === "changed").map(e => e.key));
```

## Data and limits

- Files are strict UTF-8 JSON objects with string leaves. The previous source is optional. Without it, the desk cannot detect changed wording. Arrays and duplicate properties are rejected. A leading UTF-8 byte-order mark on the translation is preserved, including after edits.
- Catalogs are limited to 8,388,608 UTF-16 code units and 50,000 properties each. The browser runs the analysis in memory. Start with one namespace for large systems. See [engine limits](docs/engine.md#resource-limits).
- Project and patch files must each fit within 64 MiB of UTF-8. The desk validates the combined result before accepting new edits. Split large catalogs by feature if an exchange file reaches the limit.
- Plain-text previews do not run HTML. Glossary checks are substring hints. A message can pass every structural check while conveying the wrong meaning. Review the language and the application context.
- Reports contain keys and finding codes. Catalogs, project files and patches can contain private product copy. Review them before sharing. A checked patch can detect conflicts, but it does not prove who wrote it.

[Build and test](CONTRIBUTING.md) · [Review model](docs/contract.md) · [Engine API](docs/engine.md) · [CLI walkthrough](docs/cli.md) · [Notices](THIRD_PARTY_NOTICES.md) · [MIT license](LICENSE)
