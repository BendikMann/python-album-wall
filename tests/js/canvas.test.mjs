// Run with: node --test tests/js/canvas.test.mjs
// The benchmark's emulated phone has no graphics card, so it can't show when something makes one stop. This looks for that instead.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const src = new URL("../../frontend/src/", import.meta.url), read = (name) => readFileSync(new URL(name, src), "utf8");
// With the folders inside it, such as critique/.
const sources = () => readdirSync(src, { recursive: true }).filter((n) => n.endsWith(".ts"));

test("every canvas is painted without the graphics card", () => {
  for (const name of sources()) {
    const asked = read(name).match(/getContext\(\s*["'`]2d.*/g) ?? [];
    if (name === "canvas.ts") assert.ok(asked.length === 1 && asked[0].includes("willReadFrequently: true"), "canvas.ts");
    else assert.deepEqual(asked, [], `${name} should use pen() from canvas.ts`);
  }
});

test("the shade over the whole screen has a layer of its own", () => {
  assert.match(read("ui.css"), /body::after \{[^}]*will-change: opacity/);
});

test("no picture is turned and cut in one go, because Safari on iPhones cuts out the wrong piece", () => {
  for (const name of sources())
    for (const [call] of read(name).matchAll(/createImageBitmap\([^{]*\{[^}]*imageOrientation/g))
      assert.match(call, /createImageBitmap\(\w+, \{/, name);
});

test("nothing that people wrote is made into HTML", () => {
  // These are fixed words from the code itself. Titles, names and what people wrote go in with textContent.
  const fixed = new Set(["kind", "words", "name", "width", "height"]);
  for (const name of sources())
    for (const [, html] of read(name).matchAll(/(?:\bel(?:<[^>]*>)?\(|innerHTML\s*=|insertAdjacentHTML\([^,]*,)\s*`((?:[^`\\]|\\.)*)`/g))
      for (const [, value] of html.matchAll(/\$\{([^}]*)\}/g)) assert.ok(fixed.has(value.trim()), `${name} puts \${${value}} in HTML`);
});
