// Run with: node --test tests/js/clerk.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { judge } from "../../chronology/static/crate/clerk.js";

const record = { release_group: "new", title: "OK Computer", artist: "Radiohead", year: 1997, released: "1997-05-21", kinds: ["album"] };
const hung = (release_group, title, year = 1997, artist = "Someone") => ({ release_group, title, year, artist });
const wall = (...albums) => ({ stacks: albums.length ? [{ year: 1997, albums }] : [] });
const today = new Date(2026, 11, 26);

/** Everything the clerk could say, by trying many random numbers. */
function everything(record, wall) {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return new Set(Array.from({ length: 1500 }, () => judge(record, wall, { today, random }).remark));
}

test("mentions the record it would cover", () => {
  assert.ok([...everything(record, wall(hung("a", "Homogenic")))].some((line) => line.includes("Homogenic")));
});

test("does not hang the record that is already in front", () => {
  assert.equal(judge(record, wall(hung("new", "OK Computer"))).yes, null);
});

test("welcomes back a record from further behind", () => {
  const lines = everything(record, wall(hung("a", "Homogenic"), hung("new", "OK Computer")));
  assert.ok([...lines].some((line) => line.includes("You took OK Computer down for Homogenic")));
});

test("does not call a record new when only its year is known", () => {
  const lines = everything({ ...record, year: 2026, released: "2026-01-01" }, wall());
  assert.ok(![...lines].some((line) => line.includes("five minutes")));
});

test("always has a complete sentence, also when everything was said before", () => {
  const all = [...everything(record, wall())];
  for (const line of all) assert.doesNotMatch(line, /undefined|null|NaN/);
  assert.ok(judge(record, wall(), { recent: all, today }).remark);
});
