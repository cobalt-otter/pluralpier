import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const temp = mkdtempSync(join(tmpdir(), "pluralpier-pack-"));
const cache = join(temp, "cache");
const npmPath = process.env.npm_execpath;
assert.ok(npmPath, "Run via npm run test:package");
function run(args, cwd = temp) {
  return execFileSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 30000 });
}
const npm = (args, cwd) => run([npmPath, "--cache", cache, "--offline", "--ignore-scripts", "--no-audit", "--no-fund", ...args], cwd);
try {
  const [pack] = JSON.parse(npm(["pack", "--json", "--pack-destination", temp], process.cwd()));
  assert.equal(pack.filename, "pluralpier-0.1.0.tgz");
  const files = pack.files.map(f => f.path);
  for (const name of ["dist/index.js", "dist/index.d.ts", "dist/cli.js", "dist/engine.d.ts",
    "dist/protocol.d.ts", "docs/contract.md", "docs/engine.md", "docs/workbench.md", "docs/workbench.png",
    "site/index.html", "site/app.js", "site/app.css", "site/mark.svg", "examples/festival.project.json",
    "examples/festival.patch.json", "THIRD_PARTY_NOTICES.md", "LICENSE", "CONTRIBUTING.md", "README.md", "README.zh-CN.md"]) {
    assert.ok(files.includes(name), "Missing " + name);
  }
  assert.deepEqual(files.filter(name => name.endsWith(".js")).sort(), ["dist/cli.js", "dist/index.js", "site/app.js"]);
  assert.ok(!files.some(name => /^(web|scripts|src|tests|node_modules|\.github)\//.test(name)));
  writeFileSync(join(temp, "package.json"), '{"type":"module","private":true}');
  npm(["install", "--prefix", temp, "./" + pack.filename]);
  const lib = join(temp,"node_modules","pluralpier");
  for (const name of files) assert.deepEqual(readFileSync(join(lib, name)), readFileSync(name), name);
  const project = join(lib, "examples","festival.project.json");
  const patch = join(lib, "examples","festival.patch.json");
  const check = ["check", "--project", project, "--patch", patch, "--fail-on", "warning"];
  const expected = "46 keys · 0 errors · 0 warnings · 12 reviewed";
  assert.equal(run([join(lib, "dist","cli.js"), ...check]).trim(), expected);
  if (process.platform !== "win32") {
    const bin = join(temp,"node_modules",".bin","pluralpier");
    assert.equal(execFileSync(bin, check, { cwd: temp, encoding: "utf8" }).trim(), expected);
  }
  copyFileSync("portable/pluralpier.mjs", join(temp, "pluralpier.mjs"));
  assert.equal(run(["pluralpier.mjs",...check]).trim(), expected);
  const probe = `import {readFileSync} from 'node:fs';
import {audit, applyPatch, parseProject, parsePatch} from 'pluralpier';
const p=parseProject(readFileSync(process.argv[1],'utf8'));
const patch=parsePatch(readFileSync(process.argv[2],'utf8'));
if(audit(p,patch).summary.errors) throw Error("unexpected diagnostics");
process.stdout.write(applyPatch(p,patch))`;
  const corrected = run(["--input-type=module", "-e", probe, project, patch]);
  assert.deepEqual(JSON.parse(corrected), JSON.parse(readFileSync("examples/festival.zh-CN.reviewed.json")));
  writeFileSync(join(temp,"typing.ts"), `import { audit, parseProject, type Project, type Entry } from "pluralpier";
declare const raw: string;
const project: Project = parseProject(raw);
const rows: Entry[] = audit(project).entries;
console.log(rows.length);\n`);
  run([resolve("node_modules/typescript/bin/tsc"), "--noEmit", "--strict", "--module", "NodeNext",
    "--target", "ES2022", "--lib", "ES2023,DOM", "typing.ts"]);
  console.log("Offline npm installation with an empty cache, CLI, ESM, TypeScript and single-file command passed.", pack.size, "bytes");
} finally {
  rmSync(temp, { force: true, recursive: true });
}
