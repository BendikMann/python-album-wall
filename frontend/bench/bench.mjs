/*
 * Measures how smoothly the wall runs on a mid-priced phone, in an emulated browser. See "Smoothness" in ../README.md.
 *
 *   npm run bench                 everything, twelve to eighteen minutes
 *   npm run bench -- cabin        one room
 *   npm run bench -- --browser=msedge --card     with an installed Edge, painting on this computer's graphics card
 *   npm run bench -- --first      only the first seconds after loading
 *   npm run bench -- cabin --why  also says what the page was busy with
 *   npm run bench -- --json=results.json         also writes every number to a file
 *
 * It ends with an error when an operation misses the goal.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const PHONE = {
  name: "Samsung Galaxy A54",
  screen: { width: 412, height: 785 }, // what is left of its 1080 x 2340 pixels between Chrome's bars
  ratio: 2.625,
  // Lighthouse's own measure of a processor. Mid-priced phones are at 125 to 800.
  processor: 400,
  // Its Mali-G68 MP5 does at most 304 billion operations a second (5 cores x 64 x 950 MHz). Games get about half.
  graphics: 150,
  upload: 1.0, // GB of pictures a second
};
PHONE.view = { viewport: PHONE.screen, deviceScaleFactor: PHONE.ratio, isMobile: true, hasTouch: true };
const GOAL = { fps: 57, slowest: 34, paint: 16.7, memory: 384 };
// The crate is part of the page. Without a graphics card the browser paints that on the processor as well, unlike a phone.
const PAGE = { fps: 50, slowest: 51 };

// In the first 15 seconds a whole wall arrives, and the other rooms are built. These are the pauses that are left on this
// emulated phone, where an idle wall has up to two late frames in that time. Someone who only looks gets 30 frames a second,
// so that number says nothing here.
const START = { late: 9, slowest: 67 }; // one frame in a hundred

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const words = process.argv.slice(2), flag = (name) => words.find((w) => w.startsWith(`--${name}`))?.split("=")[1] ?? (words.includes(`--${name}`) ? "yes" : undefined);
const rooms = words.filter((w) => !w.startsWith("--")), dist = flag("dist") ?? here("../dist");
if (!rooms.length) rooms.push("cabin", "loft", "bar");

const covers = new Map(), kinds = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const crate = here("../../chronology/static/crate/"), records = Array.from({ length: 24 }, (_, i) => ({
  release: `r${i}`, release_group: `g${i}`, title: `Record ${i}`, artist: "Someone", year: 1970 + i, front: `/covers/${i % 8}-small.jpg?crate${i}`, front_scan: `/covers/${(i + 1) % 8}-small.jpg?crate${i}`,
  palette: { background: ["#2f3e46", "#5b2e24", "#c9a66b"][i % 3], ink: "#f4ead6", accent: "#d9a05b" },
}));
/** The two pages that people see first: someone's wall, and the home page with its note. */
let long = "{}";
const pages = { "/wall": '<main id="wall" data-src="/wall.json"><p id="notice"></p></main>', "/home": '<main id="wall"><p id="notice"></p><section id="welcome" style="position: absolute; right: 0; width: 100px">Welcome</section></main>' };
const pageOf = (main) => readFileSync(join(dist, "index.html"), "utf8").replace(/<main[^]*<\/main>/, main);
/** What people think of the long wall: notes on most records, pages in some, mail and rubbish. */
const critique = () => {
  const albums = JSON.parse(long).stacks.flatMap((s) => s.albums), pick = (list, n) => list[n % list.length];
  let id = 0;
  const paper = (kind, more) => ({ id: ++id, kind, album: null, on: null, by: pick([{ name: "junebug", is_you: false, house: null }, { name: "Professor Hiss", is_you: false, house: "Runout Quarterly" }], id), title: "",
    text: "I had this one before it was reissued, and it was better then.", look: { paper: pick(kind === "note" ? ["yellow", "pink", "blue", "card", "receipt"] : kind === "letter" ? ["cream", "graph", "airmail", "hotel"] : ["typing", "legal", "newsprint"], id), pen: pick(["felt", "ballpoint", "red"], id), hand: pick(["neat", "rushed", "loud", "typed"], id) },
    doodle: id % 4 ? [] : [{ pen: "red", size: 8, line: Array.from({ length: 80 }, (_, i) => Math.round(i % 2 ? 180 + 120 * Math.sin(i / 5) : i * 12)) }],
    spot: { x: pick([-0.28, 0.3, 0.05], id), y: pick([-0.3, 0.27, 0.1], id), turn: pick([-0.12, 0.05, 0.16], id) }, written_at: "2026-12-26T05:00:00Z", opened: false, pinned: false, yours_to_move: true, ...more });
  const papers = albums.flatMap((a) => [...Array.from({ length: a.id % 3 ? a.id % 3 - 1 : 3 }, () => paper("note", { album: a.id })), ...(a.id % 3 ? [] : [paper("review", { album: a.id, title: "Loud, and proud of it", text: "Side one is an argument. Side two is the apology. ".repeat(20) })])]);
  papers.push(...[1, 2, 3].map(() => paper("letter", { pinned: true, opened: true })));
  const critics = [["gordon", "Gordon Pell"], ["roz", "Roz Tempest"], ["connie", "Connie Vane"], ["abel", "Mr. Abel"], ["ottoline", "Ottoline Reeve"]].map(([key, name]) => ({ key, name, job: "critic" }));
  return { username: "Sample", can_write: true, critics, papers, mail: { letters: [1, 2, 3, 4].map(() => paper("letter")), count: 4 }, bin: [1, 2, 3].map(() => paper("note", { album: albums[0].id })), elsewhere: {} };
};
const server = createServer((ask, answer) => {
  const path = ask.url.split("?")[0], file = join(dist, path === "/" ? "index.html" : path);
  if (path === "/api/records/") return answer.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ records, undo_minutes: 10, finished: true, total: 24 }));
  if (path === "/wall.json") return answer.writeHead(200, { "Content-Type": "application/json" }).end(long);
  if (path.endsWith("/critique/")) return answer.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(critique()));
  if (path.startsWith("/api/papers/")) return answer.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  if (pages[path]) return answer.writeHead(200, { "Content-Type": "text/html" }).end(pageOf(pages[path]));
  const face = path.match(/^\/cast\/(\w+\.webp)$/)?.[1];
  const body = face ? readFileSync(join(crate, "../cast", face)) : path.startsWith("/crate/") && existsSync(join(crate, path.slice(7))) ? readFileSync(join(crate, path.slice(7))) : path.startsWith("/covers/") ? covers.get(path.slice(8)) : existsSync(file) ? readFileSync(file) : null;
  answer.writeHead(body ? 200 : 404, { "Content-Type": kinds[extname(file)] ?? "application/octet-stream" }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}/`;

const software = !flag("card");
const own = ["/opt/pw-browsers/chromium"].find(existsSync), channel = flag("browser") ?? (own ? undefined : process.platform === "win32" ? "msedge" : "chrome");
const browser = await chromium.launch({
  ...(channel ? { channel } : { executablePath: own }),
  args: software ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--ignore-gpu-blocklist"],
});
const phone = await browser.newContext(PHONE.view);

// ---- How fast this computer is, and what covers look like --------------------------------------

const desk = await phone.newPage(), wire = await phone.newCDPSession(desk);
await desk.goto("about:blank");
/** The same sums as Lighthouse's BenchmarkIndex. */
const processor = () => desk.evaluate(() => {
  const run = (work) => { const from = performance.now(); let n = 0; while (n % 10 || performance.now() - from < 500) work(n++); return n / 10 / ((performance.now() - from) / 1000); };
  const a = [], b = [];
  for (let i = 0; i < 100000; i++) a[i] = b[i] = i;
  return (run(() => { let s = ""; for (let j = 0; j < 10000; j++) s += "a"; if (s.length === 1) throw s; })
    + run((n) => { const [from, to] = n % 2 ? [b, a] : [a, b]; for (let j = 0; j < from.length; j++) to[j] = from[j]; })) / 2;
});
await processor();
let fast, slowed;
/**
 * How many times to slow a page down now. This computer isn't equally fast all the time, so it is worked out again before
 * every round. Slowing down is itself not exact, so the result is measured and corrected once.
 */
async function pace() {
  fast = await processor();
  const first = Math.max(1, fast / PHONE.processor);
  await wire.send("Emulation.setCPUThrottlingRate", { rate: first });
  slowed = await processor();
  await wire.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  return Math.max(1, (first * slowed) / PHONE.processor);
}
const slowdown = await pace();
/**
 * Nanoseconds that the graphics here take for one dot of a surface like the wall's: about 1200 sums and 20 looks at a
 * picture. The phone does its looks beside its sums, so there the sums decide.
 */
const surface = () => desk.evaluate(() => {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1024;
  const gl = canvas.getContext("webgl2"), program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main(){ gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0, 1); }"],
    [gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; uniform sampler2D t; out vec4 c;
      void main(){ vec2 at = gl_FragCoord.xy / 700.; vec4 a = vec4(at, at.yx), b = a.yzwx;
        for (int i = 0; i < 10; i++) {
          a += texture(t, at * 1.3 + b.xy * .001); b += texture(t, at.yx * .7 + a.zw * .001);
          for (int j = 0; j < 5; j++) { a = a * .31 + b; b = b * .27 + a; a = a * b + .1; }
        } c = a + b; }`]]) {
    const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(512 * 512 * 4).map((_, i) => i % 251));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const p = new Uint8Array(4), once = (n) => { const t = performance.now(); for (let i = 0; i < n; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return performance.now() - t; };
  once(1);
  let n = 1, t = once(1);
  while (t < 60) t = once((n *= 2));
  return (Math.min(t, once(n), once(n), once(n)) * 1e6) / n / 1024 / 1024;
});
const dot = await surface(), there = 1200 / PHONE.graphics;
const pictures = await desk.evaluate(async () => {
  const out = [];
  for (let n = 0; n < 8; n++) {
    const big = document.createElement("canvas"); big.width = big.height = 1200;
    const g = big.getContext("2d"), data = g.createImageData(1200, 1200);
    for (let i = 0, k = n + 1; i < data.data.length; i += 4) {
      k = (k * 16807) % 2147483647;
      const x = (i / 4) % 1200, y = i / 4800, v = Math.sin(x / (40 + n * 9)) * Math.cos(y / 70) * 70 + (k % 23);
      data.data[i] = 120 + v; data.data[i + 1] = 90 + v * 0.6 + n * 12; data.data[i + 2] = 150 - v; data.data[i + 3] = 255;
    }
    g.putImageData(data, 0, 0);
    const small = document.createElement("canvas"); small.width = small.height = 500; small.getContext("2d").drawImage(big, 0, 0, 500, 500);
    out.push([`${n}-large.jpg`, big.toDataURL("image/jpeg", 0.85)], [`${n}-small.jpg`, small.toDataURL("image/jpeg", 0.85)]);
  }
  return out;
});
for (const [name, data] of pictures) covers.set(name, Buffer.from(data.split(",")[1], "base64"));
// The site draws the sides that nobody has scanned: a list of tracks, and inside a gatefold also the cover.
covers.set("drawing.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1200" width="1200" height="1200"><rect width="1200" height="1200" fill="#2f3e46"/>
<image href="${pictures[1][1]}" x="-500" y="-420" width="2200" height="2200"/><rect width="1200" height="1200" fill="#2f3e46" opacity=".45"/>
${Array.from({ length: 24 }, (_, i) => `<text x="${i % 2 ? 640 : 100}" y="${300 + (i >> 1) * 60}" font-size="34" font-family="Georgia, serif" fill="#f4ead6">${i + 1}. A song with some name</text>`).join("")}</svg>`);

console.log(`${PHONE.name}: processor slowed ${slowdown.toFixed(1)} times (index ${Math.round(fast)}, slowed ${Math.round(slowed)}, goal ${PHONE.processor}), `
  + `painting here takes ${(dot / there).toFixed(1)} times as long as there (${dot.toFixed(1)} and ${there.toFixed(1)} ns a dot)\n`);

// ---- Playing everything ------------------------------------------------------------------------

/** Turns the frames of one play into how smooth it looked. */
function smooth(frames, length, STEP, isPage = false) {
  const drawn = frames.filter((f) => f.drew || isPage), gaps = [];
  for (let i = 1; i < drawn.length; i++) gaps.push((drawn[i].shown - drawn[i - 1].shown) * STEP);
  const span = drawn.length > 1 ? drawn.at(-1).shown - drawn[0].shown : length;
  return {
    fps: +((60 * (drawn.length - 1)) / Math.max(span, length * 0.8)).toFixed(1), slowest: Math.round(Math.max(0, ...gaps)), missed: gaps.filter((g) => g > STEP * 1.5).length, late: gaps.filter((g) => g > GOAL.slowest).length,
    work: +frames.map((f) => f.work).sort((a, b) => a - b)[Math.floor(frames.length * 0.95)].toFixed(1), sent: Math.max(...frames.map((f) => f.uploaded)) / 1e6,
  };
}

const results = [], errors = [];
let memory = 0;
/** Opens a page on a phone. Until it is told to wait, the page has only just begun to load. */
async function open(address, where = phone, rate = 1) {
  const page = await where.newPage(), cdp = await where.newCDPSession(page);
  if (rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ path: here("phone.js") });
  await page.addInitScript({ path: here("plays.js") });
  await page.goto(site + address, { waitUntil: "commit" });
  /** With --why, says what the page was busy with during a play that missed frames. */
  const why = flag("why");
  if (why) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); }
  const watch = async (on, name) => {
    if (!why) return;
    if (on) return void (await cdp.send("Profiler.start"));
    const { profile } = await cdp.send("Profiler.stop"), nodes = new Map(profile.nodes.map((n) => [n.id, n.callFrame])), spent = new Map();
    // The longest stretch without a pause, which is what made a frame late, and then the whole play.
    let now = new Map(), long = 0, stretch = 0, worst = now;
    const add = (map, key, ms) => map.set(key, (map.get(key) ?? 0) + ms);
    profile.samples.forEach((id, i) => {
      const f = nodes.get(id), ms = (profile.timeDeltas[i + 1] ?? 0) / 1000, key = `${f.functionName || "unnamed"} ${f.url.split("/").pop()}:${f.lineNumber + 1}:${f.columnNumber}`;
      if (/^\(idle|^channel.port1|^postMessage/.test(key)) { now = new Map(); stretch = 0; return; }
      add(now, key, ms); add(spent, key, ms); stretch += ms;
      if (stretch > long) { long = stretch; worst = now; }
    });
    const top = (map, n) => [...map].filter(([k]) => !/phone.js/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${Math.round(ms)} ms ${k}`).join(", ");
    console.log(`     ${name}: longest ${Math.round(long)} ms (${top(worst, 5)}); in all ${top(spent, 5)}`);
  };
  return { page, watch, slow: (rate) => cdp.send("Emulation.setCPUThrottlingRate", { rate }) };
}

function report(room, rows) {
  for (const row of rows.filter((r) => r.start)) { row.ok = row.late <= START.late && row.slowest <= START.slowest; row.paint = row.paintMost = NaN; row.send = +(row.sent / PHONE.upload).toFixed(1); }
  for (const row of rows) { row.ok ??= row.fps >= GOAL.fps && row.slowest <= GOAL.slowest; row.paint ??= NaN; row.paintMost ??= NaN; row.send ??= +(row.sent / PHONE.upload).toFixed(1); }
  results.push(...rows);
  console.log(`${room}${" ".repeat(27 - room.length)}  fps  slowest  missed  late   work  paint   most   send`);
  for (const r of rows) console.log(`${r.ok ? " ok " : "MISS"} ${r.name.padEnd(24)}${String(r.fps).padStart(5)}${String(r.slowest).padStart(6)} ms${String(r.missed).padStart(8)}${String(r.late).padStart(6)}${String(r.work).padStart(7)}${[r.paint, r.paintMost].map((n) => (Number.isNaN(n) ? "-" : String(n)).padStart(7)).join("")}${String(r.send).padStart(7)}`);
}

for (const room of rooms) {
  let { page, slow, watch } = await open(`#${room}`);
  const rows = [];
  await page.waitForFunction(() => document.body.classList.contains("hung"), null, { timeout: 90000, polling: 200 });
  long = await page.evaluate(() => JSON.stringify({ ...manyRecords(), pinned_letters: 3 }));
  const play = (n) => page.evaluate(async (n) => {
    const { name, frames, start } = [...plays, ...cratePlays, ...critiquePlays][n];
    phone.frames.length = 0;
    start();
    await phone.wait(frames);
    return { name, length: frames, frames: phone.frames.slice(), STEP: phone.STEP };
  }, n);
  const of = (tries, what) => tries.map((t) => t[what]).sort((a, b) => a - b)[tries.length >> 1];
  const middle = (tries) => ({ ...tries[0], ...Object.fromEntries(["fps", "slowest", "missed", "late", "work", "sent"].map((what) => [what, of(tries, what)])) });
  const late = (tries) => { const m = middle(tries); return m.fps < GOAL.fps || m.slowest > GOAL.slowest; }, slowStart = (tries) => { const m = middle(tries); return m.late > START.late || m.slowest > START.slowest; };

  // Someone follows a link: a page that this browser has never seen, from the first picture of the wall on.
  for (const [name, address] of room === rooms[0] ? [["first 15 s on a wall", "wall"], ["first 15 s at home", "home"]] : [["first 15 s on a wall", "wall"]]) {
    const visits = [], looks = [];
    for (let round = 0; round < 3 || (round < 7 && (round % 2 || slowStart(visits) || (looks.length && late(looks)))); round++) {
      const stranger = await browser.newContext(PHONE.view), { page, watch } = await open(`${address}#${room}`, stranger, await pace());
      await page.waitForFunction(() => window.albumWall && phone.frames.some((f) => f.drew), null, { timeout: 90000, polling: 50 });
      await watch(true);
      const { frames, STEP } = await page.evaluate(async () => { const from = phone.frames.findIndex((f) => f.drew); await phone.wait(900); return { frames: phone.frames.slice(from), STEP: phone.STEP }; });
      await watch(false, name);
      visits.push({ room, name, start: true, ...smooth(frames, 900, STEP) });
      if (address === "wall") {
        // Another room is shown for the first time.
        const next = { cabin: "loft", loft: "bar", bar: "cabin" }[room];
        await page.waitForFunction(() => !albumWall.busy && albumWall.rooms.size === 3, null, { timeout: 90000, polling: 200 }).catch(() => errors.push(`${room}: the other rooms were not ready in time`));
        await watch(true);
        const look = await page.evaluate(async (next) => { await phone.wait(60); phone.frames.length = 0; albumWall.setStyle(next); await phone.wait(80); return phone.frames.slice(); }, next);
        await watch(false, `first look at the ${next}`);
        looks.push({ room, name: `first look at the ${next}`, ...smooth(look, 80, STEP) });
      }
      await stranger.close();
    }
    rows.push(middle(visits));
    if (looks.length) rows.push(middle(looks));
  }

  if (flag("first")) { report(room, rows); await page.close(); continue; }

  // A long wall arrives, and someone walks along it while its covers are still coming in.
  await watch(true);
  const arrive = () => page.evaluate(async () => {
    albumWall.show(manyRecords(), albumWall.styleId);
    await phone.wait(40);
    phone.frames.length = 0;
    plays[0].start();
    await phone.wait(170);
    return { name: "scroll while covers load", length: 170, frames: phone.frames.slice(), STEP: phone.STEP };
  });
  const arrivals = [];
  for (let round = 0; round < 3 || (round < 7 && (round % 2 || late(arrivals))); round++) {
    await slow(await pace());
    const { name, length, frames, STEP } = await arrive();
    arrivals.push({ room, name, ...smooth(frames, length, STEP) });
  }
  rows.push(middle(arrivals));
  await watch(false, "scroll while covers load");
  await slow(1);
  await page.waitForFunction(() => !albumWall.hanging && (!albumWall.rooms || albumWall.rooms.size === 3), null, { timeout: 60000, polling: 200 }).catch(() => errors.push(`${room}: the other rooms were not ready in time`));
  await page.waitForTimeout(500);
  // From here on it is someone's own wall, with everything that people stuck on it and left there.
  await page.close();
  ({ page, slow, watch } = await open(`wall#${room}`));
  await page.waitForFunction(() => document.body.classList.contains("hung") && !document.getElementById("mail").hidden, null, { timeout: 90000, polling: 200 });
  await page.waitForTimeout(4000); // the papers come after the records, and may make the rooms longer
  await page.waitForFunction(() => !albumWall.hanging && !albumWall.busy && albumWall.rooms.size === 3, null, { timeout: 90000, polling: 200 });
  await page.waitForTimeout(1000);
  // Every play runs three times, because now and then this computer is busy with something else, and up to seven times
  // when something seems to miss the goal. The middle result counts, so a frame that is always late still shows.
  const [first, count] = await page.evaluate(() => [plays.length, plays.length + cratePlays.length + critiquePlays.length]), rounds = [];
  for (let round = 0; round < 3 || (round < 7 && (round % 2 || rounds.some(late))); round++) {
    await slow(await pace());
    for (let n = 0; n < count; n++) {
      await watch(true);
      const { name, length, frames, STEP } = await play(n);
      await watch(false, name);
      (rounds[n] ??= []).push({ room, name, ...smooth(frames, length, STEP, n >= first) });
    }
  }
  for (const tries of rounds) rows.push(middle(tries));
  await slow(1);

  // Painting: the same plays, stepped by hand, with every eighth frame really drawn.
  const paint = () => page.evaluate(async (every) => {
    const w = albumWall, out = {};
    phone.hold(true); phone.setPaint(true);
    w.advance(1 / 60, true); phone.sync();
    for (const { name, frames, start } of plays) {
      if (name === "scroll") w.scrollGoal = w.range[0] + 4; else start();
      const times = [];
      for (let i = 0; i < frames; i++) {
        const sample = i % every === every - 1 && i < 90;
        if (sample) { phone.sync(); phone.uploadTime = 0; }
        const t = performance.now();
        w.advance(1 / 60, sample);
        if (sample) { phone.sync(); times.push(performance.now() - t - phone.uploadTime); }
        if (i % 20 === 19) await new Promise((r) => setTimeout(r, 1));
      }
      await w.current()?.finished();
      times.sort((a, b) => a - b);
      out[name] = [times[Math.floor(times.length / 2)], times.at(-2) ?? times.at(-1)];
    }
    return { out, memory: phone.peak / 1e6, now: phone.bytes / 1e6, ratio: w.renderer.getPixelRatio() };
  }, software ? 12 : 4);
  // Three times, and the quickest counts, as for the test surface: the same frames are painted each time, so a slower one was
  // disturbed by something else. The surface is painted before and after each, because this computer's speed changes.
  const passes = [];
  let painted, test = await surface();
  for (let n = 0; n < 3; n++) {
    painted = await paint();
    const next = await surface(), factor = (2 * there) / (test + next);
    passes.push(Object.fromEntries(Object.entries(painted.out).map(([name, times]) => [name, times.map((t) => t * factor)])));
    test = next;
  }
  const taken = (name) => [0, 1].map((k) => Math.min(...passes.map((p) => p[name][k])));
  memory = Math.max(memory, painted.memory);
  for (const row of rows.filter((r) => !r.start)) {
    // Covers that come in are painted like any others. What painting the crate takes isn't known.
    const like = row.name.startsWith("scroll") ? "scroll" : row.name.startsWith("first look") ? "change rooms" : row.name;
    const [usual, most] = painted.out[like] ? taken(like) : [NaN, NaN];
    row.paint = +usual.toFixed(1); row.paintMost = +most.toFixed(1); row.send = +(row.sent / PHONE.upload).toFixed(1);
    const goal = Number.isNaN(row.paint) ? PAGE : GOAL;
    row.ok = row.fps >= goal.fps && row.slowest <= goal.slowest && !(row.paintMost > GOAL.paint);
  }
  report(room, rows);
  console.log(`     graphics memory ${Math.round(painted.now)} MB, at most ${Math.round(painted.memory)} MB, drawn at ${painted.ratio} pixels a point\n`);
  await page.close();
}
await desk.close();
await browser.close();
server.close();

if (flag("json")) writeFileSync(flag("json"), JSON.stringify({ phone: PHONE, goal: GOAL, slowdown, memory, results }, null, 1));
const missed = results.filter((r) => !r.ok);
for (const e of new Set(errors)) console.log(`error: ${e}`);
if (memory > GOAL.memory) console.log(`MISS  graphics memory: ${Math.round(memory)} MB, and the goal is ${GOAL.memory}`);
console.log(missed.length ? `${missed.length} of ${results.length} operations miss the goal.` : `All ${results.length} operations reach the goal.`);
process.exitCode = missed.length || errors.length || memory > GOAL.memory ? 1 : 0;
