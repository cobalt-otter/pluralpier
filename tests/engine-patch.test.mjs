import test from "node:test";
import assert from "node:assert/strict";
import { parsePatch, makePatch, applyPatch, audit } from "../dist/index.js";

const project = (source, target, extra = {}) => ({
  format: "pluralpier.project/1", sourceLocale: "en", targetLocale: "de", syntax: "plain",
  source: JSON.stringify(source), target: JSON.stringify(target), ...extra,
});
const pointer = (...path) => "/" + path.map(k => k.replaceAll("~", "~0").replaceAll("/", "~1")).join("/");
const edit = (key, value) => ({ key, value });

test("sorted checked changes guard all three files while retaining unrelated edits", () => {
  const p = project({ a: "new", b: "different", c: "added" }, { a: "alt", b: "anders", old: "gone" },
                    { previous: '{"a":"old","old":"obsolete"}' });
  const edits = Object.freeze([edit("/old", null), edit("/c", "neu"), edit("/a", "alt")].map(Object.freeze));
  const patch = makePatch(Object.freeze(p), edits);
  assert.deepEqual(patch.changes, [
    { key: "/a", source: "new", previous: "old", before: "alt", value: "alt" },
    { key: "/c", source: "added", previous: null, before: null, value: "neu" },
    { key: "/old", source: null, previous: "obsolete", before: "gone", value: null },
  ]);
  assert.deepEqual(parsePatch(JSON.stringify(patch)), patch);
  const different = { ...p, source: '{"a":"new","c":"added"}', target: '{"a":"alt","b":"other","old":"gone"}' };
  assert.deepEqual(JSON.parse(applyPatch(different, patch)), { a: "alt", b: "other", c: "neu" });
  for (const changed of [
    { source: '{"a":"newer","c":"added"}' }, { previous: "{}" }, { previous: '{"a":"new","old":"obsolete"}' },
    { target: '{"a":"alt","old":"gone","c":""}' }, { target: '{"a":"neu","old":"gone"}' },
    { sourceLocale: "fr" }, { targetLocale: "zh" }, { syntax: "icu" },
  ]) {
    assert.throws(() => applyPatch({ ...p, ...changed }, patch));
    assert.throws(() => audit({ ...p, ...changed }, patch));
  }
});

test("existing-value changes preserve every byte outside the changed string tokens", () => {
  const target = ' \r\n{\t"10" : "ten", "2":"two",\r\n  "\\u0078" : "\\u0041", "z" : { "a":"line\\nend" } }\r\n';
  const p = { ...project({ x: "A", z: { a: "new" } }, {}), target };
  for (const edits of [[], [edit("/x", "A")]]) assert.equal(applyPatch(p, makePatch(p, edits)), target);
  const value = '"\r\n😃\\\t\u0000';
  const patch = makePatch(p, [edit("/z/a", value), edit("/x", "A")]);
  assert.equal(applyPatch(p, patch), target.replace('"line\\nend"', JSON.stringify(value)));
  const extra = { ...p, source: '{"new":{"y":"hello"}}' };
  const added = applyPatch(extra, makePatch(extra, [edit("/new/y", "hallo")]));
  assert.ok(added.indexOf('"10"') < added.indexOf('"2"'));
  assert.match(added, /"\\u0078" : "\\u0041"/);
  assert.doesNotMatch(added, /(?<!\r)\n/);
  assert.ok(added.endsWith("\r\n"));
});

test("only deliberate orphan deletes, no implicit conversions at either side of an object", () => {
  const p = project({ parent: "new", old: { child: "new" }, obj: "x" },
                    { parent: { nested: "keep" }, old: "keep", obj: {} });
  for (const edits of [
    [edit("/parent", "x")], [edit("/old/child", "x")], [edit("/obj", "x")],
    [edit("/old", null), edit("/old/child", "x")],
    [edit("/parent/nested", null), edit("/parent", "x")],
    [edit("/absent", null)], [edit("/parent/nested", "x")], [edit("/obj", null)],
  ]) assert.throws(() => makePatch(p, edits));
  const deletion = makePatch(p, [edit("/parent/nested", null)]);
  assert.deepEqual(JSON.parse(applyPatch(p, deletion)), { parent: {}, old: "keep", obj: {} });
  const empty = project({ a: "new" }, {});
  const patch = makePatch(empty, [edit("/a", "neu")]);
  assert.throws(() => applyPatch({ ...empty, target: '{"a":{"unsafe":"sibling"}}' }, patch));
  assert.throws(() => audit({ ...empty, target: '{"a":{}}' }, patch));
});

test("untrusted patch shape, duplicate changes, pointer escapes, stale metadata and injected bad translations", () => {
  const p = project({ a: "{x}", b: "text" }, { a: "{x}!" }, { syntax: "icu" });
  const patch = makePatch(p, [edit("/a", "Hi {x}")]);
  const [change] = patch.changes;
  assert.throws(() => parsePatch(JSON.stringify(patch).replace('"before":', '"before":null,"before":')), /duplicate/i);
  for (const bad of [
    { format: "patch" }, { changes: [null] }, { unknown: "extra" }, { changes: [change, change] },
    ...["", "a", "/bad~", "/x~2", "/~~~0", "#/a", "/\udffe"].map(key => ({ changes: [{ ...change, key }] })),
    ...[{ value: null }, { source: null }, { previous: undefined }, { before: [] }, { key: false }].map(
      fields => ({ changes: [{ ...change, ...fields }] }),
    ),
  ]) {
    const candidate = { ...patch, ...bad };
    assert.throws(() => parsePatch(JSON.stringify(candidate)));
    assert.throws(() => audit(p, candidate));
    assert.throws(() => applyPatch(p, candidate));
  }
  for (const bad of [{ source: "lie" }, { previous: "" }, { before: null }, { value: "" }, { value: "{x" }, { value: "{y}" }]) {
    const candidate = { ...patch, changes: [{ ...change, ...bad }] };
    assert.throws(() => audit(p, candidate), /\/a/);
    assert.throws(() => applyPatch(p, candidate), /\/a/);
  }
  for (const invalid of [null, {}, [null], Array(2), [edit("/a", null)], [edit("/a", 1)], [edit("/b", "x"), edit("/b", "y")]]) {
    assert.throws(() => makePatch(p, invalid));
  }
});

test("special paths and arbitrary Unicode survive structural changes without prototype lookup", () => {
  const source = {
    ["__proto__"]: { constructor: { polluted: "x" } }, "": { "": "empty" },
    "cart.total": "a", cart: { total: "b" }, "a/b": { "~1": "x" }, "😌": "smile", "~": "tilde",
  };
  const p = project(source, { stale: "old" });
  const entries = audit(p).entries;
  assert.deepEqual(entries.map(e => e.key).sort(), [
    "/__proto__/constructor/polluted", "//", "/cart.total", "/cart/total", "/a~1b/~01", "/😌", "/~0", "/stale",
  ].sort());
  const patch = makePatch(p, entries.map(e => edit(e.key, e.source)));
  const roundTrip = parsePatch(JSON.stringify(patch));
  assert.deepEqual(JSON.parse(applyPatch(p, roundTrip)), source);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(audit(p, roundTrip).summary.errors, 0);
});

test("deterministic generated edits round-trip with deletions, additions, empty keys and unusual whitespace", () => {
  let seed = 42;
  const pick = items => items[(seed = Math.imul(1664525, seed) + 1013904223 >>> 0) % items.length];
  const names = ["", "/", "~", "a/b", "~01", "0", "3", "🌱", "\r\n", "x\"y", "toString", "constructor", "__proto__"];
  const values = ["$1", "\\", '"', "\u0000", "\r\n", "e\u0301", "👍🏿", "١", "中文"];
  for (let trial = 0; trial < 80; trial++) {
    const source = Object.create(null);
    const target = Object.create(null);
    const expected = Object.create(null);
    const edits = [];
    for (const group of names) {
      const from = Object.create(null);
      const to = Object.create(null);
      const result = Object.create(null);
      for (const key of new Set(Array.from({ length: 5 }, () => pick(names)))) {
        const op = pick(["keep", "delete", "add", "replace", "orphan"]);
        if (op !== "add") to[key] = pick(values);
        if (op !== "delete" && op !== "orphan") from[key] = "source";
        if (op === "delete") edits.push(edit(pointer(group, key), null));
        else if (op === "keep" || op === "orphan") result[key] = to[key];
        else edits.push(edit(pointer(group, key), result[key] = pick(values)));
      }
      source[group] = from;
      target[group] = to;
      expected[group] = result;
    }
    const json = JSON.stringify(target, null, pick([0, 2, "\t"])).replaceAll("\n", pick(["\r\n", "\n", "\r"]));
    const p = project(source, target, { target: json });
    const patch = makePatch(p, edits.reverse());
    const updated = applyPatch(p, parsePatch(JSON.stringify(patch)));
    assert.deepEqual(JSON.parse(updated), JSON.parse(JSON.stringify(expected)));
    assert.equal(audit({ ...p, target: updated }).summary.errors, 0);
  }
});

test("several thousand identical strings give bounded suggestions and support bulk updates", () => {
  const keys = Array.from({ length: 3500 }, (_, i) => "key" + i);
  const p = project(Object.fromEntries(keys.map(k => [k, "Hey {user}"])),
                    Object.fromEntries(keys.slice(0, 2000).map(k => [k, k + " {user}"])), { syntax: "icu" });
  const result = audit(p);
  assert.equal(result.summary.states.missing, 1500);
  assert.ok(result.entries.every(e => e.suggestions.length <= 5));
  assert.equal(result.entries.find(e => e.key === "/key3000").suggestions.length, 5);
  const patch = makePatch(p, keys.map(k => edit("/" + k, "Hallo {user}")));
  const target = applyPatch(p, patch);
  assert.equal(Object.keys(JSON.parse(target)).length, keys.length);
  assert.equal(audit(p, patch).summary.reviewed, keys.length);
});

test("frozen, unsorted direct inputs are never mutated and unrelated diagnostics survive the patch", () => {
  const p = Object.freeze(project({ a: "{arg}", b: "Hi", z: "{broken" }, { b: "Hallo", z: "oops" }, { syntax: "icu" }));
  const canonical = makePatch(p, [edit("/a", "Hallo {arg}"), edit("/b", "Guten Tag")]);
  const changes = Object.freeze([...canonical.changes].reverse().map(Object.freeze));
  const patch = Object.freeze({ ...canonical, changes });
  assert.deepEqual(parsePatch(JSON.stringify(patch)), canonical);
  assert.equal(audit(p, patch).summary.errors, 1);
  assert.deepEqual(JSON.parse(applyPatch(p, patch)), { a: "Hallo {arg}", b: "Guten Tag", z: "oops" });
  assert.equal(patch.changes[0].key, "/b");
  const accessor = { ...changes[0], get source() { assert.fail("getter executed"); } };
  assert.throws(() => applyPatch(p, { ...patch, changes: [accessor] }), /data property/);
  class Custom extends Array { *[Symbol.iterator]() { assert.fail("custom iterator executed"); } }
  assert.throws(() => applyPatch(p, { ...patch, changes: new Custom(...changes) }), /array/i);
});
