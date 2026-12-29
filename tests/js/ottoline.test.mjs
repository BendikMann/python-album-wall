// Run with: node --test tests/js/ottoline.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { remark } from "../../chronology/static/crate/ottoline.js";

test("says something else each time", () => {
  for (const found of [null, 0, 24]) for (let i = 0, before = ""; i < 50; i++) {
    const line = remark(found, { before });
    assert.ok(line);
    assert.notEqual(line, before);
    before = line;
  }
});

test("only helps out when nothing was found", () => {
  const all = (found) => new Set(Array.from({ length: 200 }, () => remark(found)));
  assert.ok(![...all(0)].some((line) => all(24).has(line) || all(null).has(line)));
});
