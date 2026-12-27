**The source changed from 48 hours to 2. Catch translations that still say 48.**

[Open the review desk](https://cobalt-otter.github.io/pluralpier/) · [简体中文](https://github.com/cobalt-otter/pluralpier/blob/v0.1.0/README.zh-CN.md) · [CLI walkthrough](https://github.com/cobalt-otter/pluralpier/blob/v0.1.0/docs/cli.md)

Start with the festival demo. Review the refund change, try 0 and 2 in the ticket-count preview, then inspect the suggested translation for a moved booking key. Only explicitly approved edits enter a patch. Save the original project and checked patch before closing the tab.

| File | Use |
| --- | --- |
| `pluralpier.html` | Standalone review desk with English and Simplified Chinese controls |
| `pluralpier.mjs` | Standalone CLI for Node.js 22.18+ |
| `festival-review.zip` | Synthetic catalogs, previous source, glossary, project, checked patch and reviewed translation |
| `pluralpier-0.1.0.tgz` | Typed JS library and CLI for offline npm installation |
| `pluralpier-0.1.0-site.zip` | Static web assets for self-hosting |

With the extracted `examples` folder and CLI in the same directory, run

```sh
node pluralpier.mjs check --project examples/festival.project.json --patch examples/festival.patch.json --fail-on warning
```

Use strict JSON with string leaves. Project and patch downloads include original copy. The checks help catch structural mistakes. A person still needs to review meaning and tone. Verify downloads against `SHA256SUMS.txt`.
