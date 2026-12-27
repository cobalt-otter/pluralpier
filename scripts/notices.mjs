import { readFileSync, writeFileSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
const groups = new Map();
for (const pkg of ["@formatjs/fast-memoize", "@formatjs/icu-messageformat-parser",
  "@formatjs/icu-skeleton-parser", "intl-messageformat", "jsonc-parser"]) {
  const base = "node_modules/" + pkg + "/";
  const { version, license } = JSON.parse(read(base + "package.json"));
  const text = read(base + "LICENSE.md").trimEnd();
  if (!groups.has(text)) groups.set(text, []);
  groups.get(text).push("- " + pkg + "@" + version + " (" + license + ")");
}
const notices = [
  "# Third-party notices",
  "The PluralPier CLI, ES module and workbench bundle the following open-source libraries. No external fonts, hosted runtime scripts or translation services are required.",
  ...Array.from(groups, ([license, names]) => names.join("\n") + "\n\n" + license),
  "TypeScript, esbuild, Playwright and Node.js type definitions are used only for development and verification. The Node.js runtime and browser binaries are not redistributed.",
].join("\n\n") + "\n";
if (process.argv.includes("--write")) writeFileSync("THIRD_PARTY_NOTICES.md", notices);
else if (read("THIRD_PARTY_NOTICES.md") !== notices)
  throw new Error("Review the dependency licenses and run node scripts/notices.mjs --write");
