/*
 * What people do on the wall, played on the page. Each play has a start, which also gets the wall ready for it,
 * and lasts for a number of frames at 60 a second.
 */
(() => {
  const wall = () => window.albumWall, canvas = () => document.querySelector("canvas");
  const touch = (type, x, y) => canvas().dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true, button: 0 }));
  const middle = () => { const w = wall(); let best = 0; w.stacks.forEach((s, i) => { const d = (n) => Math.abs(w.stacks[n].x - w.scroll) + (w.stacks[n].sleeves[0].album.gatefold ? 0 : 9); if (d(i) < d(best)) best = i; }); return best; };
  /** A record nearby that has notes to throw away and a page inside. Another one each time, so that they don't run out. */
  const noted = () => { const w = wall(); return w.stacks.map((s, i) => [i, Math.abs(s.x - w.scroll)]).filter(([i]) => w.stacks[i].sleeves[0].album.id % 3 === 0).sort((a, b) => a[1] - b[1])[taken++ % 8][0]; };
  const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
  const tap = (what) => document.querySelector(what).click(), choose = (words) => [...document.querySelectorAll(".desk button")].find((b) => b.textContent.startsWith(words)).click();
  let clear, was, taken = 0;

  /** A finger that swipes three times and lets go. */
  const swipe = async () => {
    for (let n = 0; n < 3; n++) {
      touch("pointerdown", 340, 380);
      for (let i = 0; i < 14; i++) { await nextFrame(); touch("pointermove", 340 - (i + 1) * 20 * (n < 2 ? -1 : 1), 380); }
      touch("pointerup", 60, 380);
      for (let i = 0; i < 14; i++) await nextFrame();
    }
  };

  /** Forty-five years of records with covers as large as the site's own, each with an address of its own. */
  window.manyRecords = () => {
    const base = wall().contents, albums = base.stacks.flatMap((s) => s.albums), stacks = [];
    let id = 0;
    const picture = () => { const n = ++id; return { large: `/covers/${n % 8}-large.jpg?${n}`, small: `/covers/${n % 8}-small.jpg?${n}`, source: "scan" }; };
    const drawing = () => ({ large: `/covers/drawing.svg?${++id}`, small: `/covers/drawing.svg?${id}`, source: "designed" });
    for (let year = 1980; year < 2025; year++) {
      const list = Array.from({ length: 1 + ((year * 7) % 3) + (year % 3 ? 0 : 1) }, (_, k) => {
        const from = structuredClone(albums[(year * 3 + k) % albums.length]), gatefold = year % 3 === 0;
        const discs = gatefold ? [0, 1].map((d) => ({ ...structuredClone(from.discs[0]), number: d + 1, sleeve: drawing() })) : [{ ...from.discs[0], sleeve: drawing() }];
        return { ...from, id: year * 10 + k, year, gatefold, discs, art: { front: picture(), back: k % 2 ? drawing() : picture(), inside_left: gatefold ? drawing() : null, inside_right: gatefold ? drawing() : null } };
      });
      stacks.push({ id: String(year), year, albums: list });
    }
    return { ...base, stacks };
  };

  window.plays = [
    { name: "scroll", frames: 100, start: swipe },
    { name: "zoom in on a record", frames: 160, start: () => { clear = middle(); wall().take(clear); } },
    { name: "turn it over", frames: 70, start: () => wall().turnOver() },
    { name: "open the gatefold", frames: 80, start: () => wall().toggleOpen() },
    { name: "slide the record out", frames: 80, start: () => wall().toggleRecord() },
    { name: "zoom out", frames: 80, start: () => wall().putBack() },
    { name: "zoom in again", frames: 100, start: () => wall().take(clear) },
    { name: "go through the stack", frames: 130, start: () => wall().flip(1) },
    { name: "zoom out again", frames: 80, start: () => wall().putBack() },
    { name: "step back", frames: 90, start: () => { wall().steppedBack = true; } },
    { name: "step forward", frames: 90, start: () => { wall().steppedBack = false; } },
    { name: "go to the mail", frames: 100, start: () => tap("#mail") },
    { name: "go to the bin", frames: 100, start: () => tap("#bin") },
    { name: "go to a critic", frames: 100, start: () => tap("#critics") },
    { name: "meet the next one", frames: 100, start: () => [...document.querySelectorAll("#nearby button")].find((b) => b.textContent.startsWith("Meet")).click() },
    { name: "back to the records", frames: 100, start: () => tap("#nearby button:last-child") },
    { name: "change rooms", frames: 80, start: () => { was = wall().styleId; wall().setStyle({ cabin: "loft", loft: "bar", bar: "cabin" }[was]); } },
    { name: "change rooms back", frames: 80, start: () => wall().setStyle(was) },
  ];

  // The crate for adding records. It is part of the page, so nothing says what painting it would take.
  const press = (key) => document.querySelector("dialog.crate").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  window.cratePlays = [
    { name: "open the crate", frames: 100, start: async () => {
      const w = wall(), { openCrate } = await import("/crate/crate.js");
      openCrate({ wall: { data: () => w.contents, slot: (y) => w.slot(y), add: (a) => w.add(a), remove: (id) => w.remove(id) } });
    } },
    { name: "flip through the crate", frames: 110, start: async () => { document.activeElement?.blur(); for (let i = 0; i < 9; i++) { press("ArrowRight"); await window.phone.wait(9); } } },
    { name: "pull a record out", frames: 70, start: () => tap(".crate-tag button") },
    { name: "put it back in the crate", frames: 60, start: () => tap(".crate-answers button:last-child") },
    { name: "close the crate", frames: 40, start: () => tap(".crate-leave") },
  ];

  // Notes, pages and letters, once they are in someone's hand, are part of the page too.
  window.critiquePlays = [
    { name: "take one with notes", frames: 160, start: () => wall().take(noted()) },
    { name: "read a note", frames: 60, start: () => tap("#notes button") },
    { name: "throw it away", frames: 110, start: () => choose("Throw") },
    { name: "read what's inside", frames: 60, start: () => tap("#inside") },
    { name: "stop reading", frames: 40, start: () => choose("Close") },
    { name: "write a note", frames: 70, start: () => tap("#stick") },
    { name: "stop writing", frames: 40, start: () => choose("Close") },
    { name: "put it back", frames: 80, start: () => wall().putBack() },
  ];
})();
