# Contributing to PluralPier

Use Node.js 22.18 or newer. The verification matrix covers Node 22.18 and 24. On a clean checkout, install the locked development tools and the browser used by the tests.

```sh
npm ci --ignore-scripts
./node_modules/.bin/playwright install chromium
npm run verify
```

Use `./node_modules/.bin/playwright install --with-deps --only-shell chromium` on a Linux CI image that needs the browser's system dependencies. The browser tests open generated local files with an offline context and synthetic copy. Keep screenshots, inputs and failure logs free of real product data.

## Project map

| Path | Responsibility |
| --- | --- |
| [src/protocol.ts](src/protocol.ts) | The project and patch schema, diagnostics and preview types |
| [src/engine.ts](src/engine.ts) and [src/engine](src/engine) | Strict input checks, catalog indexing, syntax review, safe preview and patch validation |
| [src/cli.ts](src/cli.ts) | Node entry point, bounded file input, reports and exclusive output creation |
| [web](web) | Bilingual browser desk. Render all message data as text |
| [examples](examples) | Original festival samples and the expected result of the checked patch |
| [tests](tests) | Engine, CLI, browser, artifact and offline package tests |

1. Add a minimal failing example first. Test keyboard, touch and both languages if changing an interaction. Re-run the suite from a clean build.
2. Keep the browser and CLI on one review model. Cover changes to source text, same-key target conflicts and unchanged unrelated entries. Preserve public types for compatible updates.
3. Keep network access out of the review flow. The browser does not need an external service. New runtime libraries must ship with their licenses. Review lockfile changes and regenerate notices with `npm run notices` when dependencies change.
4. Check the [review model](docs/contract.md), examples, CLI help and both guides for behavior changes. Describe the problem, test data, fix and remaining limits in your contribution.

## Reproduce a distribution

```sh
npm run build
npm test
npm run test:browser
npm run test:package
npm pack --offline --ignore-scripts
```

The TypeScript check emits into `dist/`. The full build then bundles the public module and CLI, builds the static site in `site/` and writes `portable/pluralpier.html` and `portable/pluralpier.mjs`. Run the complete build again after any direct TypeScript emit. Keep generated artifacts out of the source branch. The package test installs the tarball with an empty npm cache in offline mode and checks public declarations, CLI, bundled libraries and sample results. The source branch uses read-only push checks. The owner can use the [manual release procedure](.github/RELEASING.md) after review.

The README screenshots use the bundled example at 1500×915 and device scale 1. Wait for the page to settle before saving each language. Do not use personal catalog data.
