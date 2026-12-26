import { pen, sheet, type G, type Sheet } from "./canvas";
import type { Album, Picture } from "./data";
import { designs, fill, titleSpots, type } from "./designs";
import { blend, fbm, hash, luminance, noise, rng } from "./noise";

/** Every printed surface of an album, as a canvas: a picture when there is one, painted otherwise. */
export type Part = "front" | "back" | "inside_left" | "inside_right" | "sleeve" | "label";

export async function printPart(album: Album, part: Part, size: number, disc = 0): Promise<Sheet> {
  const canvas = sheet(size), g = pen(canvas);
  g.scale(size / 1000, size / 1000);
  g.imageSmoothingQuality = "high";
  g.textBaseline = "alphabetic";

  const picture = part === "label" ? null : part === "sleeve" ? album.discs[disc]?.sleeve : album.art[part];
  const image = picture && (await loadPicture(picture, size));
  if (image) g.drawImage(image, 0, 0, 1000, 1000);
  else await paint(g, album, part, disc);
  if (part !== "label") wear(g, album, part, !!image && picture?.source === "scan");
  return canvas;
}

/** Pictures that came along with an order, by address. */
export const given = new Map<string, OffscreenCanvas>();

export async function loadPicture(picture: Picture, size: number): Promise<HTMLImageElement | ImageBitmap | OffscreenCanvas | null> {
  const address = size > 640 ? picture.large : picture.small;
  if (given.has(address)) return given.get(address)!;
  if (typeof Image === "undefined") {
    const answer = await fetch(address);
    return answer.ok ? createImageBitmap(await answer.blob()) : null;
  }
  return new Promise((resolve) => {
    const image = new Image();
    // Decoded beforehand, so that painting it doesn't hold up the page.
    image.onload = () => image.decode().catch(() => {}).then(() => resolve(image));
    image.onerror = () => resolve(null);
    image.src = address;
  });
}

function inks(album: Album): string[] {
  const p = album.palette;
  return album.paint?.colors ?? [p.background, p.accent, p.accent, blend(p.background, p.ink, 0.35), p.ink];
}
/** The ink that reads best on a ground. */
function readable(ground: string, choices: string[]): string {
  const l = luminance(ground);
  return [...choices, "#f6efe0", "#1b1613"].reduce((best, c) =>
    Math.abs(luminance(c) - l) > Math.abs(luminance(best) - l) + 0.12 ? c : best);
}

function cover(g: G, album: Album, lettering: boolean) {
  const c = inks(album), name = album.paint?.design ?? "marble", seed = hash(album.title);
  g.save();
  designs[name](g, c, rng(seed), seed % 997);
  g.restore();
  if (!lettering) return;
  const spot = titleSpots[name], font = album.paint?.font ?? "Serif";
  const caps = ["Anton", "Barlow", "Syne", "Rubik"].includes(font);
  const x = spot.align === "center" ? 500 : 56, width = spot.width ?? 888;
  if (name === "marble") {
    // A label, since nothing reads on marbling.
    g.fillStyle = c[4]; g.fillRect(130, 350, 740, 290);
    g.strokeStyle = c[0]; g.lineWidth = 5; g.strokeRect(148, 368, 704, 254);
    g.fillStyle = readable(c[4], c.slice(0, 4));
    type(g, album.title, font, spot.size, x, spot.y, 640, spot.align);
    type(g, album.artist, "Barlow", 46, x, spot.artistY, 600, spot.align);
    return;
  }
  g.fillStyle = c[spot.color];
  type(g, caps ? album.title.toUpperCase() : album.title, font, spot.size, x, spot.y, width, spot.align);
  g.fillStyle = c[spot.artistColor ?? spot.color];
  type(g, album.artist, "Barlow", 46, x, spot.artistY, width, spot.align);
}

const length = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "");

function trackList(g: G, album: Album, x: number, y: number, width: number, bottom: number, ink: string, only?: number) {
  const discs = only === undefined ? album.discs : album.discs.slice(only, only + 1);
  const sides = discs.flatMap((d) => d.sides).filter((s) => s.tracks.length);
  const columns = sides.length > 1 ? 2 : 1, gap = 50, cw = (width - gap * (columns - 1)) / columns;
  const perColumn = [0, 0].map((_, k) => sides.reduce((n, s, i) => n + (i % columns === k ? s.tracks.length + 1.9 : 0), 0));
  const line = Math.min(47, (bottom - y) / Math.max(...perColumn, 1)), size = line * 0.72;
  const at = [y, y];
  g.fillStyle = ink;
  sides.forEach((side, i) => {
    const k = i % columns, left = x + k * (cw + gap);
    type(g, `Side ${side.name}`, "Rokkitt", size * 1.12, left, at[k], cw);
    g.fillRect(left, at[k] + line * 0.28, cw, 2.5);
    at[k] += line * 1.25;
    for (const track of side.tracks) {
      type(g, track.title, "Barlow", size, left, at[k], cw - size * 2.6);
      type(g, length(track.seconds), "Barlow", size, left + cw, at[k], size * 2.4, "right");
      at[k] += line;
    }
    at[k] += line * 0.65;
  });
}

async function paint(g: G, album: Album, part: Part, disc: number) {
  const c = inks(album), seed = hash(album.title + part), random = rng(seed);
  const font = album.paint?.font ?? "Serif";
  if (part === "front") return cover(g, album, true);

  if (part === "back") {
    const ground = luminance(c[0]) > 0.8 || luminance(c[0]) < 0.12 ? c[0] : blend(c[0], c[3], 0.16);
    fill(g, ground);
    const ink = readable(ground, [c[4], c[3]]);
    g.save(); g.beginPath(); g.rect(0, 0, 1000, 300); g.clip(); g.translate(0, -300);
    await artwork(g, album); g.restore();
    g.fillStyle = ink;
    type(g, album.title, font, 74, 60, 408, 880);
    type(g, album.artist, "Barlow", 40, 60, 460, 880);
    trackList(g, album, 60, 548, 880, 880, ink);
    g.fillStyle = "#f4efe4"; g.fillRect(760, 896, 180, 74);
    g.fillStyle = "#17130f";
    for (let x = 774; x < 926; ) { const w = 2 + Math.floor(random() * 3) * 2; g.fillRect(x, 905, w, 50); x += w + 2 + random() * 5; }
    g.fillStyle = ink;
    type(g, `AW ${1000 + (seed % 9000)}   Stereo   33⅓ rpm   ${album.year}`, "Barlow", 26, 60, 950, 660);
    return;
  }
  if (part === "inside_left" || part === "inside_right") {
    // One picture runs across both halves, cropped close.
    g.save();
    g.translate(part === "inside_left" ? 0 : -1000, -640); g.scale(2, 2);
    await artwork(g, album);
    g.restore();
    if (part === "inside_right") {
      const paper = luminance(c[4]) > 0.5 ? c[4] : "#f4ead6";
      g.fillStyle = paper; g.fillRect(200, 110, 700, 780);
      const ink = readable(paper, [c[3], c[0]]);
      g.fillStyle = ink;
      type(g, album.title, font, 76, 250, 216, 600);
      type(g, album.artist, "Barlow", 38, 250, 268, 600);
      trackList(g, album, 250, 350, 600, 870, ink);
    }
    return;
  }
  if (part === "sleeve") {
    const paper = blend(c[(disc % 2) + 1], "#f3ead8", 0.12), ink = readable(paper, [c[4], c[0], c[3]]);
    fill(g, paper);
    g.save(); g.globalAlpha = 0.2; g.strokeStyle = ink; g.lineWidth = 7;
    for (let r = 60; r < 1300; r += 34) { g.beginPath(); g.arc(1000, 0, r, 0, Math.PI * 2); g.stroke(); }
    g.restore();
    g.fillStyle = paper; g.fillRect(50, 560, 900, 390);
    g.fillStyle = ink;
    type(g, album.title, font, 100, 60, 170, 700);
    type(g, album.artist, "Barlow", 46, 60, 232, 700);
    trackList(g, album, 80, 630, 840, 930, ink, disc);
    return;
  }
  // The disc's paper label, printed on a square and cut round by the geometry.
  const ground = c[2]; fill(g, ground);
  g.fillStyle = blend(ground, c[4], 0.85); g.fillRect(0, 0, 1000, 420);
  g.fillStyle = readable(ground, [c[4], c[0]]);
  const side = album.discs[disc]?.sides[0]?.name ?? "A";
  type(g, album.title, font, 100, 500, 690, 760, "center");
  type(g, album.artist, "Barlow", 62, 500, 780, 640, "center");
  type(g, `Side ${side}`, "Barlow", 56, 500, 870, 400, "center");
  g.fillStyle = readable(blend(ground, c[4], 0.85), [c[0], c[3]]);
  type(g, "Album Wall", "Rokkitt", 110, 500, 290, 620, "center");
}

/** The cover without its lettering, or the real cover when that is all there is. */
async function artwork(g: G, album: Album) {
  const image = album.art.front && (await loadPicture(album.art.front, 1000));
  if (image) g.drawImage(image, 0, 0, 1000, 1000);
  else cover(g, album, false);
}

/** Shelf wear: a ring where the record pressed, rubbed edges, soft corners and paper grain. */
function wear(g: G, album: Album, part: Part, scanned: boolean) {
  const seed = hash(album.title + part + "wear"), random = rng(seed);
  const age = part.startsWith("inside") ? 0.25 : Math.min(1, 0.45 + (2026 - album.year) * 0.05) * (scanned ? 0.5 : 1); // scans bring wear of their own
  g.save();
  g.globalCompositeOperation = "screen";
  g.lineCap = "round";
  if (part === "front" || part === "back")
    for (let i = 0; i < 260; i++) {
      const a = random() * Math.PI * 2, rub = noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, seed);
      g.globalAlpha = Math.max(0, rub - 0.42) * 0.42 * age;
      g.strokeStyle = "#e8dcc6"; g.lineWidth = 1 + random() * 5;
      g.beginPath(); g.arc(500, 500, 462 + (random() - 0.5) * 13, a, a + 0.05 + random() * 0.22); g.stroke();
    }
  g.globalCompositeOperation = "source-over";
  for (let i = 0; i < 420 * age; i++) {
    const t = random() * 1000, edge = Math.floor(random() * 4), corner = Math.abs(t - 500) / 500;
    const d = random() ** 3 * (3 + corner ** 6 * 16), w = 3 + random() * 22;
    g.globalAlpha = 0.16 + random() * 0.4;
    g.fillStyle = random() < 0.8 ? "#eadfca" : "#b9a888";
    if (edge === 0) g.fillRect(t, 0, w, d);
    else if (edge === 1) g.fillRect(t, 1000 - d, w, d);
    else if (edge === 2) g.fillRect(0, t, d, w);
    else g.fillRect(1000 - d, t, d, w);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "multiply";
  g.fillStyle = grain(g);
  g.fillRect(0, 0, 1000, 1000);
  g.restore();
}

let paper: Sheet | undefined;
function grain(g: G) {
  if (!paper) {
    const n = 256;
    paper = sheet(n);
    const pg = pen(paper), img = pg.createImageData(n, n), random = rng(4);
    for (let i = 0; i < n * n; i++) {
      const v = 238 + random() * 17 - (1 - fbm((i % n) / 40, Math.floor(i / n) / 40, 2, 2)) * 5;
      img.data.set([v, v, v - 3, 255], i * 4);
    }
    pg.putImageData(img, 0, 0);
  }
  return g.createPattern(paper, "repeat")!;
}
