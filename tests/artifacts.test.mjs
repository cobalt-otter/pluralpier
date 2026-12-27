import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const read = path => readFileSync(path, "utf8");
const hash = text => createHash("sha256").update(text).digest("base64");

test("the portable page contains the two hashed site assets and no cross-origin dependencies", () => {
  const html = read("portable/pluralpier.html");
  const site = read("site/index.html");
  assert.deepEqual(readdirSync("site").sort(), [
    ".nojekyll", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt", "app.css", "app.js", "index.html", "mark.svg",
  ]);
  for (const [tag, directive, file] of [["script", "script", "app.js"], ["style", "style", "app.css"]]) {
    const text = read("site/" + file);
    const match = html.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"));
    assert.ok(match, tag);
    assert.equal(match[1], text);
    assert.ok(html.includes(directive + "-src 'sha256-" + hash(text) + "'"), directive);
    assert.ok(site.includes(directive + "-src 'self'"));
    assert.doesNotMatch(text, /sourceMappingURL=|\/Users\/|\/private\/tmp\//);
  }
  assert.match(html, /href="data:image\/svg\+xml;base64,/);
  assert.doesNotMatch(html, /<(?:script|link|img)\b[^>]+(?:src|href)="(?!data:)/i);
  for (const page of [html, site]) {
    assert.ok(page.indexOf("Content-Security-Policy") > 0);
    assert.ok(page.indexOf("Content-Security-Policy") < page.indexOf("<script"));
    assert.match(page, /default-src 'none'/);
    assert.match(page, /connect-src 'none'/);
    assert.doesNotMatch(page, /'unsafe-eval'|'unsafe-inline'/);
  }
});

test("bundled libraries and the product retain their notices", () => {
  const notices = read("THIRD_PARTY_NOTICES.md");
  const product = read("LICENSE");
  for (const name of ["@formatjs/fast-memoize", "@formatjs/icu-messageformat-parser",
    "@formatjs/icu-skeleton-parser", "intl-messageformat", "jsonc-parser"]) {
    const root = "node_modules/" + name;
    const { version } = JSON.parse(read(root + "/package.json"));
    assert.ok(notices.includes(name + "@" + version), name);
    assert.ok(notices.includes(read(root + "/LICENSE.md").replaceAll("\r\n", "\n").trimEnd()), name);
  }
  assert.equal(read("site/LICENSE.txt"), product);
  assert.equal(read("site/THIRD_PARTY_NOTICES.txt"), notices);
  for (const asset of ["portable/pluralpier.html", "dist/cli.js", "dist/index.js"]) {
    const contents = read(asset);
    assert.ok(contents.includes(product.trimEnd()), asset);
    assert.ok(contents.includes(notices.trimEnd()), asset);
  }
});

test("the festival project can be reconstructed from its separate inputs", () => {
  const project = JSON.parse(read("examples/festival.project.json"));
  assert.equal(project.previous, read("examples/festival.en.previous.json"));
  assert.equal(project.source, read("examples/festival.en.json"));
  assert.equal(project.target, read("examples/festival.zh-CN.json"));
  assert.deepEqual(project.glossary, JSON.parse(read("examples/festival.glossary.json")));
  assert.equal(project.targetLocale, "zh-CN");
  assert.equal(project.sourceLocale, "en");
  assert.equal(project.syntax, "icu");
});
