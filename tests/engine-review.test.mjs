import test from "node:test";
import assert from "node:assert/strict";
import { audit, checkText, makePatch, parseProject, preview } from "../dist/index.js";

const project = (source, target, extra = {}) => ({
  format: "pluralpier.project/1", sourceLocale: "en", targetLocale: "fr", syntax: "icu",
  source: JSON.stringify(source), target: JSON.stringify(target), ...extra,
});
const codes = issues => issues.map(issue => issue.code);
const errors = issues => codes(issues.filter(i => i.severity === "error"));
const rows = result => Object.fromEntries(result.entries.map(row => [row.key, row]));

test("strict documents reject duplicate decoded names, invalid Unicode, shapes and excessive depth", () => {
  const base = project({}, {});
  for (const source of [
    "", "null", "[]", '"hi"', "true", "// hi\n{}", '{"x":1}', '{"x":null}', '{"x":{ },}',
    '{"n":{"x":"a","\\u0078":"b"}}', '{"a":[]}', '{"k":"\\uDFFF"}', '{"\\ud800":"x"}',
    '{"x":'.repeat(2000) + '"y"' + "}".repeat(2000),
  ]) {
    assert.throws(() => parseProject(JSON.stringify({ ...base, source })), Error, source.slice(0, 80));
    assert.throws(() => audit({ ...base, target: source }), Error, source.slice(0, 80));
  }
  const valid = { ...base, source: '{"\\ud83d\\ude42":"\\ud83d\\ude03"}', previous: "{}" };
  assert.deepEqual(parseProject(JSON.stringify(valid)), valid);
  assert.equal(audit(valid).entries[0].key, "/🙂");
  assert.throws(() => parseProject('{"source":"{}",' + JSON.stringify(base).slice(1)), /duplicate/i);
  for (const bad of [
    { format: null }, { sourceLocale: [] }, { targetLocale: "en_US" }, { syntax: "html" },
    { glossary: [null] }, { glossary: [{ source: "", target: "oui" }] }, { previous: null },
    { source: {} }, { unknown: "field" },
  ]) {
    assert.throws(() => audit({ ...base, ...bad }));
    assert.throws(() => parseProject(JSON.stringify({ ...base, ...bad })));
  }
  assert.throws(() => audit(Object.create(base)));
  assert.throws(() => audit({ ...base, glossary: Array(1) }));
  assert.throws(() => audit({ ...base, get source() { assert.fail("getter executed"); } }), /source/i);
  assert.throws(() => audit(base, null));
});

test("without history, a translation is current even if wrong, missing and empty remain distinct", () => {
  const p = project({ name: "{who}", blank: "", required: "Hello", missing: "X", group: {} },
                    { name: "Bonjour", blank: "", required: "", obsolete: "Y" });
  const result = audit(p);
  const byKey = rows(result);
  assert.deepEqual(result.summary, {
    total: 5, errors: 3, warnings: 1, reviewed: 0,
    states: { missing: 1, changed: 0, current: 3, orphan: 1 },
  });
  assert.deepEqual(codes(byKey["/blank"].issues), []);
  assert.equal(byKey["/required"].before, "");
  assert.deepEqual(errors(byKey["/required"].issues), ["empty"]);
  assert.equal(byKey["/missing"].before, null);
  assert.deepEqual(errors(byKey["/name"].issues), ["missing-argument"]);
  assert.deepEqual(codes(byKey["/obsolete"].issues), ["orphan"]);
});

test("exact moves and compatible reuse, review state and effective values", () => {
  const p = project(
    { new: "Hi {u}", twin: "Hi {u}", broken: "Hi {u}", close: "Hi  {u}", now: "Now", child: "X" },
    { old: "Salut {u}", twin: "Coucou {u}", broken: "Salut {v}", now: "Maintenant", child: "Y", gone: "Bad" },
    { previous: JSON.stringify({ old: "Hi {u}", now: "", gone: "Hi {u}" }) },
  );
  const base = rows(audit(p));
  assert.equal(base["/now"].state, "changed");
  assert.deepEqual(codes(base["/now"].issues), ["changed"]);
  assert.equal(base["/child"].state, "current");
  assert.deepEqual(base["/new"].suggestions, [
    { kind: "moved", from: "/old", text: "Salut {u}" },
    { kind: "reuse", from: "/twin", text: "Coucou {u}" },
  ]);
  assert.deepEqual(base["/close"].suggestions, []);
  assert.deepEqual(checkText(p, base["/now"], "Maintenant"), []);
  const patch = makePatch(p, [
    { key: "/new", value: "Salut {u}" }, { key: "/now", value: "Maintenant" },
    { key: "/gone", value: null },
  ]);
  const result = audit(p, patch);
  const checked = rows(result);
  assert.equal(result.summary.reviewed, 2);
  assert.equal(checked["/gone"], undefined);
  assert.equal(checked["/old"].state, "orphan");
  assert.equal(checked["/now"].state, "current");
  assert.equal(checked["/now"].reviewed, true);
  assert.equal(checked["/new"].target, "Salut {u}");
  assert.equal(checked["/new"].before, null);
  assert.equal(checked["/new"].state, "current");
  assert.deepEqual(errors(checked["/broken"].issues).sort(), ["extra-argument", "missing-argument"]);
  assert.equal(result.summary.errors, 3);
});

test("diagnostics are per issue and use the correct locale, syntax and glossary", () => {
  const p = project({ a: " Save Draft ", b: "x", c: "{who", d: "X", e: "{who}" },
                    { a: "Enregistrer", b: "x", c: "{who", d: "{x", e: "{who, number}" },
                    { glossary: [{ source: "draft", target: "Brouillon" }] });
  const result = audit(Object.freeze(p));
  const match = rows(result);
  assert.deepEqual(codes(match["/a"].issues).sort(), ["edge-space", "term"]);
  assert.deepEqual(checkText(p, match["/a"], " Enregistrer le brouillon "), []);
  assert.deepEqual(codes(match["/b"].issues), ["unchanged"]);
  assert.deepEqual(errors(match["/c"].issues).sort(), ["source-syntax", "target-syntax"]);
  assert.deepEqual(errors(match["/d"].issues), ["target-syntax"]);
  assert.deepEqual(errors(match["/e"].issues), ["argument-type"]);
  assert.equal(result.summary.errors, 4);
  assert.throws(() => makePatch(p, [{ key: "/c", value: "ok" }]), /source/i);
  assert.throws(() => checkText(p, match["/a"], null));
});

test("ICU tracks nested roles, exact selectors, offsets, select labels and tags across every branch", () => {
  const src = "{n, plural, offset:1 =0 {None} one {<b>{u}</b>} other {{g, select, a {A} other {B}} and #}}";
  const good = "{n, plural, offset:1 =0 {Rien} other {{g, select, other {B} a {A}} <b>{u}</b> #}}";
  const p = project({ a: src }, { a: good });
  const row = audit(p).entries[0];
  assert.deepEqual(row.issues, []);
  assert.deepEqual(row.arguments.map(a => a.kind), ["plural", "string", "select"]);
  for (const [message, code] of [
    [good.replace("=0", "=1"), "selector-mismatch"],
    [good.replace("a {A}", "y {A}"), "selector-mismatch"],
    [good.replace("offset:1", "offset:2"), "offset-mismatch"],
    [good.replace("<b>{u}</b>", "{u}"), "tag-mismatch"],
    [good.replace("plural", "selectordinal"), "argument-type"],
    [good.replace("{u}", "{u, date}"), "argument-type"],
    [good.replace("other {B}", "other {{new}}"), "extra-argument"],
    [good.replace("other {B}", "b {B}"), "target-syntax"],
    [good.replace("=0", "never"), "target-syntax"],
  ]) {
    assert.ok(errors(checkText(p, row, message)).includes(code), message);
    assert.throws(() => makePatch(p, [{ key: "/a", value: message }]));
  }
  const roles = project({ x: "{a} {a, number}" }, { x: "{a, number}" });
  assert.deepEqual(errors(audit(roles).entries[0].issues), ["argument-type"]);
});

test("ICU preview renders local examples with proper plurals, ordinal, dates, numbers and rich-text", () => {
  const template = "{n, plural, offset:1 =0 {none} one {<b>{u}</b> + #} few {few #} many {many #} other {other #}}";
  assert.equal(preview(template, "ru", "icu", { n: 0 }).text, "none");
  assert.equal(preview(template, "ru", "icu", { n: 2, u: "<script>" }).text, "<script> + 1");
  assert.equal(preview(template, "ru", "icu", { n: "4" }).text, "few 3");
  assert.equal(preview(template, "ru", "icu", { n: 6 }).text, "many 5");
  assert.equal(preview("{x, selectordinal, one {#st} other {#th}}", "en", "icu", { x: 21 }).text, "21st");
  assert.equal(preview("'{x}' {x, number, ::currency/USD}", "en-US", "icu", { x: 2.25 }).text, "{x} $2.25");
  const dates = preview("{t, date, ::yMMdd} / {t, time, ::HHmm}", "en-US", "icu", { t: 0 });
  assert.match(dates.text, /1970 \/ 00:00$/);
  assert.equal(dates.values.t, 0);
  const branch = "{c, select, 20 {{x}} 2 {{y}} __proto__ {yes} other {no}}";
  const selected = preview(branch, "en", "icu", { c: "__proto__" });
  assert.equal(selected.text, "yes");
  assert.deepEqual(selected.arguments.map(a => a.name), ["c", "x", "y"]);
  assert.deepEqual(selected.arguments[0].options, ["20", "2", "__proto__", "other"]);
  for (const text of ["{n", "{n, plural, other {#} other {#}}", "<a>oops</b>", "{n, plural, bogus {no} other {yes}}"]) {
    assert.throws(() => preview(text, "en", "icu"));
  }
  assert.throws(() => preview(template, "ru", "icu", { n: "NaN" }), /number|numeric/i);
  assert.throws(() => preview("{d, date}", "en", "icu", { d: 1e20 }));
  assert.throws(() => preview("{who}", "en", "icu", { who: () => "x" }));
});

test("plain and interpolation modes do not interpret tags, special names or replacement metacharacters", () => {
  const text = "{ordinary} {{ user.name }} <b>{{__proto__}}</b> {{user.name}}";
  const input = Object.freeze({ "user.name": "$&", ["__proto__"]: "yes" });
  const sample = preview(text, "en", "interpolation", input);
  assert.equal(sample.text, "{ordinary} $& <b>yes</b> $&");
  assert.deepEqual(sample.arguments.map(arg => arg.name), ["user.name", "__proto__"]);
  assert.equal(sample.values.__proto__, "yes");
  assert.equal(preview("{__proto__} {constructor}", "en", "icu", { ["__proto__"]: "a", constructor: "b" }).text, "a b");
  assert.deepEqual(preview(text, "en", "plain"), { text, values: {}, arguments: [] });
  const p = project({ a: text }, { a: "{{user.name}}" }, { syntax: "interpolation" });
  assert.deepEqual(errors(audit(p).entries[0].issues), ["missing-argument"]);
  for (const bad of ["{{", "{{}}", "{{ }}", "{{a..b}}", "{{ hello world }}", "{{a}", "a }}", "{{{name}}}"]) {
    assert.throws(() => preview(bad, "en", "interpolation"), Error, bad);
  }
  assert.throws(() => preview("x", "?", "plain"));
  assert.throws(() => preview("x", "en", "bad"));
});

test("an invalid formatter inside an unselected branch cannot pass review", () => {
  const source = "{g, select, a {Hi} other {{n, number}}}";
  const target = "{g, select, a {Salut} other {{n, number, ::currency/123}}}";
  const p = project({ a: source }, { a: target });
  assert.deepEqual(errors(audit(p).entries[0].issues), ["target-syntax"]);
  assert.throws(() => preview(target, "fr", "icu", { g: "a" }), /number|currency/i);
  assert.throws(() => makePatch(p, [ { key: "/a", value: target } ]));
  assert.equal(preview("{n, number, ::currency/EUR}", "de", "icu", { n: 3 }).text.includes("3,00"), true);
});

test("repeated controls preserve groups of selectors and their associated offsets", () => {
  const choices = "{x, select, a {A} other {B}} {x, select, b {B} other {C}}";
  const counts = "{x, plural, offset:1 =0 {a} other {#}} {x, plural, offset:2 =1 {b} other {#}}";
  const p = project({ s: choices, n: counts }, {
    s: "{x, select, a {A} b {B} other {C}} {x, select, other {D}}",
    n: "{x, plural, offset:2 =0 {a} other {#}} {x, plural, offset:1 =1 {b} other {#}}",
  });
  const entries = rows(audit(p));
  assert.deepEqual(errors(entries["/s"].issues), ["selector-mismatch"]);
  assert.deepEqual(errors(entries["/n"].issues), ["offset-mismatch"]);
});

test("review and preview limits prevent unbounded nesting, branches, arguments and value expansion", () => {
  assert.throws(() => preview("a".repeat(65_537), "en", "plain"), /limit/);
  assert.throws(() => preview("<b>".repeat(65) + "x" + "</b>".repeat(65), "en", "icu"), /nest/i);
  const options = Array.from({ length: 2100 }, (_, i) => i + " {}").join(" ");
  assert.throws(() => preview("{v, select, " + options + " other {}}", "en", "icu"), /limit|exceed/i);
  const many = Array.from({ length: 257 }, (_, i) => "{" + i + "}").join("");
  assert.throws(() => preview(many, "en", "icu"), /argument/i);
  assert.throws(() => preview("{v}".repeat(32), "en", "icu", { v: "A".repeat(50_000) }), /large/i);
  assert.throws(() => preview("{a, number}", "en", "icu", { a: Infinity }), /number|finite/i);
  assert.throws(() => preview("ok", "en", "plain", { get a() { assert.fail("getter executed"); } }), /property/i);
});

test("changing both an exact case and an offset reports both problems", () => {
  const source = "{x, plural, offset:1 =0 {None} other {#}}";
  const target = "{x, plural, offset:2 =2 {Aucun} other {#}}";
  const result = audit(project({ a: source }, { a: target }));
  assert.deepEqual(errors(result.entries[0].issues).sort(), ["offset-mismatch", "selector-mismatch"]);
});

test("glossary checks use each language's casing and canonical Unicode equivalents", () => {
  const p = project({ a: "IŞIK", b: "ışık" }, { a: "CAFE\u0301", b: "lumière" }, {
    syntax: "plain", sourceLocale: "tr", glossary: [{ source: "ışık", target: "café" }],
  });
  const result = rows(audit(p));
  assert.deepEqual(result["/a"].issues, []);
  assert.deepEqual(codes(result["/b"].issues), ["term"]);
});

test("suggestions use effective translations, exclude stale donors and disappear with deleted orphans", () => {
  const p = project(
    { missing: "Hi", stale: "Hi", blank: "" },
    { stale: "Bonjour", old: "Salut" },
    { previous: '{"stale":"Bye","old":"Hi"}' },
  );
  const original = rows(audit(p));
  assert.deepEqual(original["/missing"].suggestions, [{ kind: "moved", from: "/old", text: "Salut" }]);
  const patch = makePatch(p, [
    { key: "/stale", value: "Coucou" }, { key: "/old", value: null }, { key: "/blank", value: "" },
  ]);
  const reviewed = rows(audit(p, patch));
  assert.deepEqual(reviewed["/missing"].suggestions, [{ kind: "reuse", from: "/stale", text: "Coucou" }]);
  assert.equal(reviewed["/blank"].target, "");
  assert.equal(reviewed["/blank"].state, "current");
  assert.deepEqual(reviewed["/blank"].issues, []);
});
