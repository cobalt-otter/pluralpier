import test from "node:test";
import assert from "node:assert/strict";
import { serializeDocument } from "../dist/exchange.js";
import { parseProject } from "../dist/index.js";

test("serialized files fit the byte budget, including Unicode and the final newline", () => {
  const small = {format:"pluralpier.project/1",sourceLocale:"en",targetLocale:"ja",syntax:"plain",
    source:'{"title":"Festival"}',target:'{"title":"お祭り🎫"}'};
  const pretty = JSON.stringify(small,null,2) + "\n";
  const compact = JSON.stringify(small) + "\n";
  assert.deepEqual(parseProject(serializeDocument(small)), small);
  assert.equal(serializeDocument(small, Buffer.byteLength(pretty)), pretty);
  assert.equal(serializeDocument(small, Buffer.byteLength(pretty) - 1), compact);
  assert.equal(serializeDocument(small, Buffer.byteLength(compact)), compact);
  assert.throws(() => serializeDocument(small, Buffer.byteLength(compact)-1), /too large|limit/i);
  assert.throws(() => serializeDocument(small, compact.length), /too large|limit/i);
});
