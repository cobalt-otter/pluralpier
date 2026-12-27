# A review that travels between a repository and a translator

A project embeds the exact inputs. This makes it convenient to review on another machine. A patch contains selected decisions with the original source and translation for each key. To check that work against a changing repository, supply the current files on disk again.

Use Node.js 22.18+ and the downloadable `pluralpier.mjs`. In a source checkout run `npm ci --ignore-scripts` and `npm run build`, then substitute `node portable/pluralpier.mjs` for `node pluralpier.mjs`. The package installs a `pluralpier` command. All paths are relative to the current directory.

## Create a project

```sh
node pluralpier.mjs init --from en --to zh-CN --syntax icu \
  --source examples/festival.en.json \
  --previous examples/festival.en.previous.json \
  --target examples/festival.zh-CN.json \
  --glossary examples/festival.glossary.json \
  --out festival-review.json
```

Check the review in the browser using **Open files → Project**. Without a previous source, unchanged keys still receive syntax checks but source changes and moved-key hints are unavailable. Choose `--syntax plain` for literal messages or `--syntax interpolation` for placeholders such as `{{name}}`. ICU is the default.

## Turn reviewed files into a patch

If you edited the target in another tool, a proposal can compare it with the translation in your saved project. Removing an obsolete translation requires both omitting it in the revised file and naming it with `--remove`. A source key cannot be removed through a translation patch.

```sh
node pluralpier.mjs propose --project festival-review.json \
  --updated examples/festival.zh-CN.reviewed.json \
  --remove /booking/reserveButton --remove /common/oldLink \
  --out festival-edits.json
```

A changed translation becomes a proposed edit. For a source change that needs no translation change, use `--approve /some/key` to confirm the text explicitly. The browser can export a patch directly. The command-line tool always expects a complete revised catalog for `--updated`.

## Check in CI, then apply

```sh
node pluralpier.mjs check --project festival-review.json \
  --source examples/festival.en.json --target examples/festival.zh-CN.json \
  --previous examples/festival.en.previous.json \
  --patch festival-edits.json --format markdown --fail-on warning \
  --out review-summary.md
node pluralpier.mjs apply --project festival-review.json \
  --source examples/festival.en.json --target examples/festival.zh-CN.json \
  --previous examples/festival.en.previous.json \
  --patch festival-edits.json --out festival-release.zh-CN.json
```

The check accepts `text`, `json` and `markdown`. JSON contains a summary and a list of `{ key, severity, code }` findings. Reports omit translation bodies, but key names may also be confidential. Validation errors can mention invalid keys and field names. Keep those logs private when necessary.

| Exit code | Meaning |
| --- | --- |
| 0 | The command succeeded under the selected threshold |
| 1 | A check reached the threshold for findings. A requested report is still written |
| 2 | Invalid arguments, bad data, a patch conflict or a filesystem error |

The default `error` threshold only fails on errors. Select `warning` for errors or warnings. Use `never` to capture findings during a migration without failing on them. Conflicts always abort. Use a fresh path for output. The tool refuses to overwrite existing files and does not stage, commit, upload or modify the inputs.

The CLI reads regular UTF-8 files up to 64 MiB for projects and patches, 32 MiB per catalog or revised input and 2 MiB for a glossary. [Engine limits](engine.md#resource-limits) also apply. The CLI checks the encoded size of a project or patch before creating an output file. It uses compact JSON if indentation alone would exceed the limit. A large catalog can fit individually but become too large to exchange when combined with other files. Split it into smaller namespaces. A leading UTF-8 byte-order mark in a target catalog survives both unchanged and edited exports. A project can contain three full catalogs. A patch can include previous and current copy. Treat each file as carefully as the source data it contains.

If your main branch changed while a review was in progress, pass new source and target files along with the same previous-source snapshot used to create the decisions. Check each conflicting key again. After the new translation ships, keep the source it was reviewed against as the baseline for your next review.
