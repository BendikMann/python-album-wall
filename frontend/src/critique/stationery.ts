import marker from "@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff2";
import reenie from "@fontsource/reenie-beanie/files/reenie-beanie-latin-400-normal.woff2";
import shadows from "@fontsource/shadows-into-light/files/shadows-into-light-latin-400-normal.woff2";
import elite from "@fontsource/special-elite/files/special-elite-latin-400-normal.woff2";
import { pen as brush, type G } from "../canvas";
import { blend, rng } from "../noise";
import type { Kind, Look, Paper, Stroke } from "./api";

/** What everything is written on and with. critique/stationery.py on the server has the same names. */

export interface Sheet { name: string; /** In sleeves: 1 is as wide as an album. */ width: number; height: number; color: string; /** Where writing begins and ends, in parts of the width. */ top: number; side: number }

export const notes: Record<string, Sheet> = {
  yellow: { name: "Yellow", width: 0.27, height: 0.27, color: "#f7dc5f", top: 0.11, side: 0.08 },
  pink: { name: "Pink", width: 0.27, height: 0.27, color: "#f59ab5", top: 0.11, side: 0.08 },
  blue: { name: "Blue", width: 0.27, height: 0.27, color: "#8fcbe6", top: 0.11, side: 0.08 },
  green: { name: "Green", width: 0.27, height: 0.27, color: "#b5dc7a", top: 0.11, side: 0.08 },
  card: { name: "Index card", width: 0.38, height: 0.24, color: "#f6f1e4", top: 0.13, side: 0.06 },
  receipt: { name: "Receipt", width: 0.2, height: 0.36, color: "#f4f3ee", top: 0.24, side: 0.08 },
  napkin: { name: "Bar napkin", width: 0.29, height: 0.29, color: "#efe9df", top: 0.13, side: 0.12 },
};
export const pages: Record<string, { name: string; color: string }> = {
  typing: { name: "Typing paper", color: "#f3ecdb" }, legal: { name: "Legal pad", color: "#f6e88f" }, newsprint: { name: "Newsprint", color: "#d9d3c5" },
  cream: { name: "Cream", color: "#f4ead2" }, airmail: { name: "Airmail", color: "#dfe9ee" }, hotel: { name: "Hotel paper", color: "#efe3d3" }, graph: { name: "Graph paper", color: "#eef0ea" },
};
export const papersFor: Record<Kind, string[]> = { note: Object.keys(notes), review: ["typing", "legal", "newsprint"], letter: ["cream", "airmail", "hotel", "graph"] };
export const pens: Record<string, { name: string; color: string }> = {
  ballpoint: { name: "Blue ballpoint", color: "#1c3f94" }, felt: { name: "Black felt tip", color: "#1d1a18" }, red: { name: "Red pencil", color: "#b3261e" },
  green: { name: "Green ink", color: "#1b5e3b" }, violet: { name: "Violet ink", color: "#5b2a86" }, gold: { name: "Brown ink", color: "#7a4a12" },
};
/** `size` makes up for how large each one looks. */
export const hands: Record<string, { name: string; font: string; size: number; line: number }> = {
  neat: { name: "Neat", font: "Caveat", size: 1, line: 1.02 },
  rushed: { name: "Rushed", font: "Reenie", size: 1.12, line: 0.86 },
  careful: { name: "Careful", font: "Shadows", size: 0.86, line: 1.3 },
  loud: { name: "Loud", font: "Marker", size: 0.72, line: 1.22 },
  typed: { name: "Typed", font: "Elite", size: 0.7, line: 1.32 },
};
export const lengths: Record<Kind, number> = { note: 200, review: 6000, letter: 2000 };

let ready: Promise<unknown> | undefined;
/** The handwritings that the wall doesn't have already. */
export const loadHands = () => (ready ??= Promise.allSettled(Object.entries({ Marker: marker, Reenie: reenie, Shadows: shadows, Elite: elite })
  .map(async ([name, url]) => { document.fonts.add(await new FontFace(name, `url(${url})`).load()); })));

export const fontOf = (hand: string) => `"${(hands[hand] ?? hands.neat).font}", "Caveat", cursive`;
export const inkOf = (pen: string) => (pens[pen] ?? pens.felt).color;
export const sheetOf = (paper: string) => notes[paper] ?? notes.yellow;

// ---- Writing that fits ----------------------------------------------------------------------

export interface Fit { size: number; line: number; rows: string[] }
/** The largest writing with which a text fits on a note that is this many pixels wide. */
export function fit(g: G, text: string, look: Look, width: number): Fit {
  const sheet = sheetOf(look.paper), hand = hands[look.hand] ?? hands.neat, k = width / sheet.width;
  const wide = width * (1 - sheet.side * 2), high = sheet.height * k - width * sheet.top - width * 0.13;
  // Never smaller than this, so a very long text may run over the edge, as it does on paper.
  for (let size = width * 0.2; ; size *= 0.93) {
    const px = size * hand.size;
    g.font = `${px}px ${fontOf(look.hand)}`;
    const rows = wrap(g, text, wide), line = px * hand.line;
    if ((rows.length * line <= high && rows.every((row) => g.measureText(row).width <= wide)) || size < width * 0.045) return { size: px, line, rows };
  }
}
export function wrap(g: G, text: string, width: number): string[] {
  const rows: string[] = [];
  for (const part of text.split("\n")) {
    let row = "";
    for (let word of part.split(" ")) {
      if (row && g.measureText(`${row} ${word}`).width > width) { rows.push(row); row = ""; }
      while (!row && word.length > 1 && g.measureText(word).width > width) { // longer than a whole line
        let n = word.length - 1;
        while (n > 1 && g.measureText(word.slice(0, n)).width > width) n--;
        rows.push(word.slice(0, n)); word = word.slice(n);
      }
      row = row ? `${row} ${word}` : word;
    }
    rows.push(row);
  }
  return rows;
}

// ---- Painting -------------------------------------------------------------------------------

export function strokes(g: G, doodle: Stroke[], x: number, y: number, w: number, h: number) {
  g.save();
  g.lineCap = g.lineJoin = "round";
  for (const { pen, size, line } of doodle) {
    const at = (i: number) => [x + (line[i] / 1000) * w, y + (line[i + 1] / 1000) * h] as const;
    g.strokeStyle = inkOf(pen);
    g.lineWidth = (w * (0.6 + size)) / 110;
    g.beginPath();
    g.moveTo(...at(0));
    if (line.length === 2) g.lineTo(at(0)[0] + 0.1, at(0)[1]);
    for (let i = 2; i < line.length; i += 2) { // through the middles, so that corners become curves
      const [ax, ay] = at(i), next = i + 2 < line.length ? at(i + 2) : null;
      if (next) g.quadraticCurveTo(ax, ay, (ax + next[0]) / 2, (ay + next[1]) / 2);
      else g.lineTo(ax, ay);
    }
    g.stroke();
  }
  g.restore();
}

/** An empty note. */
export function blankNote(g: G, paper: string, w: number, h: number) {
  const { color } = sheetOf(paper), random = rng(paper.length * 31 + 7);
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  const sticky = ["yellow", "pink", "blue", "green"].includes(paper);
  const fade = g.createLinearGradient(0, 0, w * 0.1, h);
  if (sticky) { fade.addColorStop(0, "rgb(0 0 0 / .1)"); fade.addColorStop(0.14, "rgb(0 0 0 / 0)"); fade.addColorStop(0.75, "rgb(255 255 255 / .05)"); fade.addColorStop(1, "rgb(255 255 255 / .28)"); }
  else { fade.addColorStop(0, "rgb(255 255 255 / .2)"); fade.addColorStop(1, "rgb(60 40 20 / .1)"); }
  g.fillStyle = fade;
  g.fillRect(0, 0, w, h);
  if (paper === "card") {
    g.fillStyle = "#c9564d"; g.fillRect(0, h * 0.17, w, Math.max(1, w * 0.005));
    g.fillStyle = "rgb(70 120 170 / .35)";
    for (let y = h * 0.29; y < h; y += h * 0.12) g.fillRect(0, y, w, Math.max(1, w * 0.003));
  } else if (paper === "receipt") {
    g.fillStyle = "#4a4744"; g.textAlign = "center";
    g.font = `${w * 0.1}px "Elite", monospace`; g.fillText("RECORDS", w / 2, w * 0.13);
    g.font = `${w * 0.062}px "Elite", monospace`; g.fillText("NO REFUNDS ON TASTE", w / 2, w * 0.21);
    g.textAlign = "left";
    for (let x = w * 0.06; x < w * 0.94; x += w * 0.04) g.fillRect(x, w * 0.245, w * 0.02, Math.max(1, w * 0.006));
    // A torn edge, by painting teeth in the color of what is usually behind it
    g.fillStyle = "rgb(0 0 0 / .16)";
    for (let i = 0; i < 16; i++) { g.beginPath(); g.moveTo((i * w) / 16, h); g.lineTo(((i + 0.5) * w) / 16, h - w * 0.025); g.lineTo(((i + 1) * w) / 16, h); g.fill(); }
  } else if (paper === "napkin") {
    g.strokeStyle = "rgb(120 95 70 / .16)"; g.lineWidth = Math.max(1, w * 0.008);
    for (const inset of [0.035, 0.06, 0.085]) g.strokeRect(w * inset, w * inset, w * (1 - inset * 2), h - w * inset * 2);
    g.strokeStyle = "rgb(120 60 20 / .2)"; g.lineWidth = w * 0.02; // someone put a glass down
    g.beginPath(); g.arc(w * 0.76, h * 0.8, w * 0.17, 0.4, 5.9); g.stroke();
  }
  for (let i = 0; i < 90; i++) { g.fillStyle = random() < 0.5 ? "rgb(255 255 255 / .1)" : "rgb(60 30 10 / .05)"; g.fillRect(random() * w, random() * h, (random() * w) / 30 + 1, Math.max(1, w / 260)); }
  g.strokeStyle = `rgb(0 0 0 / .13)`; g.lineWidth = Math.max(1, w * 0.006);
  g.strokeRect(0, 0, w, h);
}

/** Everything a note needs, whether it is finished or still being written. */
export type Written = Pick<Paper, "text" | "look" | "doodle"> & { by: Pick<Paper["by"], "name" | "house"> };

/** A finished note, `w` pixels wide. */
export function paintNote(g: G, note: Written, w: number) {
  const sheet = sheetOf(note.look.paper), h = (w * sheet.height) / sheet.width;
  blankNote(g, note.look.paper, w, h);
  const { size, line, rows } = fit(g, note.text, note.look, w);
  g.fillStyle = inkOf(note.look.pen);
  g.textBaseline = "middle";
  g.font = `${size}px ${fontOf(note.look.hand)}`;
  rows.forEach((row, i) => g.fillText(row, w * sheet.side, w * sheet.top + (i + 0.5) * line));
  strokes(g, note.doodle, 0, 0, w, h);
  sign(g, note.by.name, note.look, w, h);
}
export function sign(g: G, name: string, look: Look, w: number, h: number) {
  const hand = hands[look.hand] ?? hands.neat;
  let px = w * 0.1 * hand.size;
  g.save();
  g.fillStyle = inkOf(look.pen); g.globalAlpha = 0.8; g.textAlign = "right"; g.textBaseline = "middle";
  g.font = `${px}px ${fontOf(look.hand)}`;
  const wide = g.measureText(name).width, most = w * 0.8;
  if (wide > most) g.font = `${(px *= most / wide)}px ${fontOf(look.hand)}`;
  g.fillText(name, w * 0.94, h - w * 0.065);
  g.restore();
}
export function noteCanvas(note: Written, w: number) {
  const canvas = document.createElement("canvas"), sheet = sheetOf(note.look.paper);
  canvas.width = Math.round(w); canvas.height = Math.round((w * sheet.height) / sheet.width);
  paintNote(brush(canvas), note, canvas.width);
  return canvas;
}

/** The lines and letterheads of a page. The same page in the reader is styled in critique.css. */
export function blankPage(g: G, paper: string, w: number, h: number) {
  g.fillStyle = (pages[paper] ?? pages.cream).color; g.fillRect(0, 0, w, h);
  if (paper === "legal") {
    g.fillStyle = "rgb(60 110 170 / .35)"; for (let y = h * 0.12; y < h; y += w * 0.055) g.fillRect(0, y, w, 1.5);
    g.fillStyle = "rgb(190 60 60 / .6)"; g.fillRect(w * 0.1, 0, 2, h);
  } else if (paper === "graph") {
    g.fillStyle = "rgb(70 130 120 / .22)";
    for (let x = 0; x < w; x += w * 0.035) g.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += w * 0.035) g.fillRect(0, y, w, 1);
  } else if (paper === "airmail") {
    const d = w * 0.05;
    for (let i = -1; i * d < w + h; i++) { g.fillStyle = ["#b3392f", "#f1ece2", "#2f5d95", "#f1ece2"][(i + 4) % 4]; for (const y of [0, h - w * 0.022]) { g.beginPath(); g.moveTo(i * d, y + w * 0.022); g.lineTo(i * d + d, y + w * 0.022); g.lineTo(i * d + d * 1.4, y); g.lineTo(i * d + d * 0.4, y); g.fill(); } }
  } else if (paper === "hotel") {
    g.fillStyle = "#7b2d26"; g.textAlign = "center"; g.font = `${w * 0.05}px "Limelight", serif`; g.fillText("Hotel Runout Groove", w / 2, w * 0.09); g.textAlign = "left";
    g.fillRect(w * 0.3, w * 0.115, w * 0.4, 1.5);
  } else if (paper === "newsprint") {
    g.fillStyle = "rgb(30 25 20 / .06)"; for (let i = 0; i < 6; i++) g.fillRect(((i * 37) % 90) * w * 0.01, ((i * 53) % 95) * h * 0.01, w * 0.3, h * 0.02);
  }
  const fade = g.createLinearGradient(0, 0, w, h);
  fade.addColorStop(0, "rgb(255 255 255 / .15)"); fade.addColorStop(1, "rgb(60 35 10 / .13)");
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
}
/** A letter or review as far as it fits on one page, for the wall. */
export function paintPage(g: G, page: Pick<Paper, "text" | "title" | "look" | "doodle" | "by">, w: number, h: number) {
  blankPage(g, page.look.paper, w, h);
  const hand = hands[page.look.hand] ?? hands.neat, side = w * 0.12;
  let y = w * 0.17;
  g.fillStyle = inkOf(page.look.pen); g.textBaseline = "alphabetic";
  if (page.title) { g.font = `${w * 0.07}px "Serif", serif`; for (const row of wrap(g, page.title, w - side * 2).slice(0, 3)) { g.fillText(row, side, y); y += w * 0.08; } y += w * 0.02; }
  const foot = page.doodle.length ? h - w * 0.42 : h - w * 0.14;
  const text = page.text.slice(0, 2500), least = w * 0.034; // more than that never fits
  let px = w * 0.075 * hand.size, rows: string[];
  for (;;) {
    g.font = `${px}px ${fontOf(page.look.hand)}`;
    rows = wrap(g, text, w - side * 2);
    const high = rows.length * px * hand.line;
    if (y + high < foot || px <= least) break;
    px = Math.max(least, px * Math.min(0.93, Math.sqrt((foot - y) / high))); // smaller letters also need fewer rows
  }
  const room = Math.floor((foot - y) / (px * hand.line));
  if (rows.length > room) rows = [...rows.slice(0, room - 1), "…"];
  for (const row of rows) { g.fillText(row, side, y); y += px * hand.line; }
  if (page.doodle.length) strokes(g, page.doodle, side, h - w * 0.4, w - side * 2, (w - side * 2) * 0.36);
  sign(g, page.by.name, page.look, w, h);
}

/** A paper that someone crushed. The same number always gives the same ball. */
export function paintBall(g: G, color: string, seed: number, size: number) {
  const random = rng(seed * 7919 + 13), n = 15, c = size / 2;
  const rim = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, r = c * (0.76 + random() * 0.2); return [c + Math.cos(a) * r, c + Math.sin(a) * r] as const; });
  const inner = Array.from({ length: 9 }, () => { const a = random() * Math.PI * 2, r = c * Math.sqrt(random()) * 0.55; return [c + Math.cos(a) * r, c + Math.sin(a) * r] as const; });
  g.beginPath(); rim.forEach(([x, y]) => g.lineTo(x, y)); g.closePath();
  g.fillStyle = color; g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 34; i++) { // creases: small planes that catch the light differently
    const [a, b] = [rim[Math.floor(random() * n)], inner[Math.floor(random() * 9)]], d = inner[Math.floor(random() * 9)];
    const high = (a[1] + b[1] + d[1]) / 3 < c;
    g.fillStyle = random() < (high ? 0.7 : 0.3) ? `rgb(255 255 255 / ${0.06 + random() * 0.16})` : `rgb(40 20 5 / ${0.05 + random() * 0.17})`;
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...d); g.fill();
  }
  const shade = g.createRadialGradient(c * 0.75, c * 0.65, 0, c, c, c);
  shade.addColorStop(0, "rgb(255 255 255 / .22)"); shade.addColorStop(0.55, "rgb(0 0 0 / 0)"); shade.addColorStop(1, "rgb(25 10 0 / .42)");
  g.fillStyle = shade; g.fillRect(0, 0, size, size);
  g.restore();
}
export const colorOf = (paper: Pick<Paper, "kind" | "look">) => (paper.kind === "note" ? sheetOf(paper.look.paper).color : (pages[paper.look.paper] ?? pages.cream).color);
/** Folds that stay in a paper after it was flattened again. */
export function creases(g: G, seed: number, w: number, h: number) {
  const random = rng(seed * 31 + 5);
  for (let i = 0; i < 26; i++) {
    const x = random() * w, y = random() * h, a = random() * 7, l = w * (0.12 + random() * 0.35);
    for (const [shift, color] of [[0, "rgb(40 20 0 / .16)"], [w * 0.005, "rgb(255 255 255 / .3)"]] as const) { g.strokeStyle = color; g.lineWidth = Math.max(1, w * 0.005); g.beginPath(); g.moveTo(x + shift, y + shift); g.lineTo(x + Math.cos(a) * l + shift, y + Math.sin(a) * l + shift); g.stroke(); }
  }
}
export const lighter = (color: string) => blend(color, "#ffffff", 0.3);
