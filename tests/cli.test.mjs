import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const cli = resolve("dist/cli.js");
function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "pluralpier-cli-"));
  const path = name => join(cwd, name);
  const read = name => readFileSync(path(name), "utf8");
  const write = (name, data) => writeFileSync(path(name), data);
  const run = (status, ...args) => {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", timeout: 12000 });
    assert.equal(r.status, status, JSON.stringify({ args, stdout: r.stdout?.slice(0, 300), stderr: r.stderr }));
    if (status < 2) assert.equal(r.stderr, "");
    return { out: r.stdout, error: r.stderr };
  };
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return { path, read, write, run };
}
const festival = resolve("examples/festival.project.json");

test("standalone CLI reads strict sample files and writes a portable project", (t) => {
  const { run, read } = workspace(t);
  assert.match(run(0, "--help").out, /pluralpier check/);
  assert.equal(run(0, "--version").out.trim(), "0.1.0");
  const sample = suffix => resolve("examples/festival." + suffix + ".json");
  run(0, "init", "--source", sample("en"), "--target", sample("zh-CN"), "--previous",
    sample("en.previous"), "--glossary", sample("glossary"), "--from", "en",
    "--to", "zh-CN", "--out", "demo.project.json");
  assert.deepEqual(JSON.parse(read("demo.project.json")), JSON.parse(readFileSync(festival)));
  const report = JSON.parse(run(1, "check", "--project", "demo.project.json", "--format", "json").out);
  assert.ok(report.summary.errors >= 3 && report.summary.warnings >= 2);
  assert.ok(report.findings.some(x => x.key === "/tickets/refund" && x.code === "changed"));
  assert.ok(report.findings.some(x => x.key === "/booking/count" && x.code === "missing"));
  assert.ok(!JSON.stringify(report).includes("48 hours"));
  assert.match(run(0, "check", "--project", festival, "--fail-on", "never").out, /errors/);
  run(1, "check", "--project", festival, "--format", "markdown", "--out", "report.md");
  assert.match(read("report.md"), /tickets\/refund/);
});

test("proposal, acknowledgement, deliberate removal and checked application round-trip", (t) => {
  const { run, write, read, path } = workspace(t);
  const project = {
    format: "pluralpier.project/1", sourceLocale: "en", targetLocale: "fr", syntax: "icu",
    source: '{"copy":"New","same":"Changed","title":"Hello {name}","new":"Now"}',
    previous: '{"copy":"Old","same":"Hi","title":"Hello {name}","old":"Gone"}',
    target: '{"copy":"Vieille","same":"Salut","title":"Bonjour {name}","old":"Supprimer"}\n',
  };
  write("project", JSON.stringify(project));
  const revised = { copy:"Copie", same:"Salut", title:"Bonjour {name}", new:"Maintenant" };
  write("updated", JSON.stringify(revised));
  run(2, "propose", "--project", "project", "--updated", "updated", "--out", "review");
  assert.ok(!existsSync(path("review")));
  run(0, "propose", "--project", "project", "--updated", "updated", "--remove", "/old",
    "--approve", "/same", "--out", "review");
  assert.deepEqual(JSON.parse(read("review")).changes.map(c => c.key), ["/copy","/new","/old","/same"]);
  run(0, "check", "--project", "project", "--patch", "review", "--fail-on", "warning");
  run(0, "apply", "--project", "project", "--patch", "review", "--out", "out.json");
  assert.deepEqual(JSON.parse(read("out.json")), revised);
  assert.equal(read("project"), JSON.stringify(project));
  run(2, "apply", "--project", "project", "--patch", "review", "--out", "out.json");
  assert.deepEqual(JSON.parse(read("out.json")), revised);
  project.target = project.target.replace("Vieille", "Autre");
  write("conflict", JSON.stringify(project));
  run(2, "apply", "--project", "conflict", "--patch", "review", "--out", "blocked");
  assert.ok(!existsSync(path("blocked")));
  const invalid = { ...revised, title:"Bonjour" };
  write("updated", JSON.stringify(invalid));
  run(2, "propose", "--project", "project", "--updated", "updated", "--remove", "/old", "--out", "bad");
  assert.ok(!existsSync(path("bad")));
});

test("reports keep message bodies out and protect terminals and Markdown", (t) => {
  const { run, write } = workspace(t);
  const key = "\x1b[31m\n::error::[bad](https://example.test) | <img src=x> `";
  write("p", JSON.stringify({
    format:"pluralpier.project/1",sourceLocale:"en",targetLocale:"fr",syntax:"plain",
    source:JSON.stringify({[key]:"Do not disclose!"}),target:"{}",
  }));
  for (const format of ["text","markdown","json"]) {
    const {out} = run(1, "check", "--project", "p", "--format", format);
    assert.doesNotMatch(out, /Do not disclose|\x1b|^::error/m);
    if (format === "markdown") assert.doesNotMatch(out, /<img|\[bad\]\(/);
  }
});

test("wrong inputs, disallowed paths and duplicate switches never clobber files", (t) => {
  const { path, run, write, read } = workspace(t);
  write("bad", Buffer.from([0xff, 0xfe, 0xe0]));
  write("untouched", "keep me");
  for (const args of [
    [], ["check"], ["unknown"], ["check","--project","bad"], ["check","--project","."],
    ["check","--project",festival,"--format","txt"], ["check","--project",festival,"--project",festival],
    ["check","--project",festival,"--fail-on","none"], ["check","--project",festival,"--unknown","on"],
    ["init","--source","bad","--target","bad","--from","en","--to","fr","--out","never"],
    ["apply","--project",festival,"--patch","bad","--out","untouched"],
    ["propose","--project",festival,"--updated",festival,"--out","never"],
  ]) {
    const result = run(2, ...args);
    assert.ok(result.error && !result.out);
    assert.doesNotMatch(result.error, /\n\s+at /);
  }
  if (process.platform !== "win32") {
    symlinkSync(path("untouched"),path("alias"));
    run(2,"check","--project",festival,"--out","alias");
  }
  assert.equal(read("untouched"), "keep me");
  assert.ok(!existsSync(path("never")));
});

test("malformed glossary errors disclose no glossary fragments", (t) => {
  const {write, run} = workspace(t);
  write("en", '{"a":"Pass"}'); write("fr", '{"a":"Billet"}');
  for (const text of ['[{"source":"pass","target":"FESTIVAL_PRIVATE"},]', '["FESTIVAL_PRIVATE" 0]', '{"target":"FESTIVAL_PRIVATE"}']) {
    write("terms", text);
    const r = run(2, "check", "--source", "en", "--target", "fr", "--from", "en", "--to", "fr",
      "--glossary", "terms", "--fail-on", "never", "--format", "json");
    assert.equal(r.out, "");
    assert.match(r.error, /glossary/i);
    assert.doesNotMatch(r.error, /FESTIVAL_PRIVATE/);
  }
});

test("untouched and edited catalogs preserve a single UTF-8 BOM and embedded line endings", (t) => {
  const {write, run, read} = workspace(t);
  const target = '\uFEFF{\r\n  "title": "Une\\r\\nphrase",\r\n  "note": "Ancienne"\r\n}\r\n';
  write("fr", target);
  write("en", '\uFEFF{"title":"Line","note":"Changed"}');
  run(0, "init", "--source", "en", "--target", "fr", "--from", "en","--to","fr","--out","review");
  const project = JSON.parse(read("review"));
  assert.equal(project.target, target);
  for (const [i, revised] of [target, target.replace("Ancienne", "Révisée")].entries()) {
    write("revised", revised);
    run(0,"propose","--project","review","--updated","revised","--out","edit"+i);
    run(0,"apply","--project","review","--patch","edit"+i,"--out","result"+i);
    assert.equal(read("result"+i), revised);
  }
});

test("check and apply both reject a combined result beyond the target limit", (t) => {
  const {write, run, path} = workspace(t);
  const target = '{"a":"un","b":"deux"}'.padEnd(8 * 1024 * 1024 - 2);
  const project = { format:"pluralpier.project/1",sourceLocale:"en",targetLocale:"fr",
    syntax:"plain", source:'{"a":"one","b":"two"}', target };
  write("project", JSON.stringify(project));
  write("patch", JSON.stringify({
    format:"pluralpier.patch/1",sourceLocale:"en",targetLocale:"fr",syntax:"plain",
    changes:[
      {key:"/a",source:"one",before:"un",previous:null,value:"un.."},
      {key:"/b",source:"two",before:"deux",previous:null,value:"deux.."},
    ],
  }));
  for (const mode of ["check","apply"]) {
    run(2, mode, "--project", "project", "--patch","patch","--out","bad");
    assert.ok(!existsSync(path("bad")));
  }
});
