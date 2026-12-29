import type * as THREE from "three";
import { face, pen, type G } from "../canvas";
import { asTexture, uploadSlowly } from "../sleeve";
import type { Steps } from "../surfaces";
import type { Critic } from "./api";
import { breath } from "./stuck";

/**
 * What the reviewers look like. All of it is PLACEHOLDER ART until the real pictures are commissioned: see
 * documentation/art_to_commission.md. A picture in portraits/, named after its critic, takes the place of the drawing here.
 */
const portraits = import.meta.glob<string>("./portraits/*.webp", { eager: true, query: "?url", import: "default" });
export const portraitOf = (key: string): string | undefined => portraits[`./portraits/${key}.webp`];

/** One figure in the picture they share, in pixels. It is twice as high as it is wide. */
export const CELL = { w: 408, h: 816 };

/** All of them side by side, so that they share one material. */
export function* paintCast(critics: Critic[]): Steps<THREE.Texture> {
  const canvas = document.createElement("canvas"), g = pen(canvas);
  canvas.width = CELL.w * critics.length; canvas.height = CELL.h;
  for (const [i, { key, name }] of critics.entries()) {
    const address = portraitOf(key);
    let picture: HTMLImageElement | null = null;
    if (address) yield async () => { const image = new Image(); image.src = address; await image.decode().then(() => { picture = image; }, () => {}); };
    g.save();
    g.beginPath(); g.rect(i * CELL.w, 0, CELL.w, CELL.h); g.clip();
    g.translate(i * CELL.w, 0);
    if (picture) g.drawImage(picture, 0, 0, CELL.w, CELL.h); else placeholder(g, key);
    plate(g, name);
    g.restore();
    yield;
  }
  const map = asTexture(canvas);
  map.userData.shared = true; // it stands in every setting
  yield () => uploadSlowly(map, breath, 128);
  return map;
}

// ---- Placeholder art ------------------------------------------------------------------------

type Part = [color: string, path: Path2D];
const shape = (d: string) => new Path2D(d);
const round = (x: number, y: number, rx: number, ry = rx) => { const p = new Path2D(); p.ellipse(x, y, rx, ry, 0, 0, 7); return p; };
const box = (x: number, y: number, w: number, h: number, r = 3) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };
const PAPER = "#e2d3ba", DARK = "#2b2622"; // no faces or skin on purpose, because those are for the artist to decide

/** Head and body are the same for all. What they carry tells them apart. The space is 200 wide and 400 high. */
const props: Record<string, { coat: string; behind?: Part[]; front: Part[] }> = {
  // A flat cap, and a test sheet on a clipboard
  gordon: { coat: "#56657a", front: [["#3d4754", shape("M58 74 Q62 40 104 42 Q142 44 143 72 L160 80 Q150 86 58 78 Z")], ["#7a5230", box(112, 186, 56, 74)], ["#f4f3ee", box(118, 196, 44, 58)], ["#8d8d8d", box(130, 181, 20, 10)], ["#9a9a96", shape("M124 208h32v3h-32zM124 218h32v3h-32zM124 228h32v3h-32zM124 238h20v3h-20z")]] },
  // Big hair, headphones and a record
  roz: { coat: "#c65a80", behind: [["#5a3040", round(100, 86, 58, 54)]], front: [[DARK, shape("M56 92 Q56 34 100 34 Q144 34 144 92 L135 92 Q135 44 100 44 Q65 44 65 92 Z")], [DARK, box(50, 82, 18, 34, 8)], [DARK, box(132, 82, 18, 34, 8)], ["#1b1a1a", round(142, 232, 36)], ["#edae49", round(142, 232, 12)], [DARK, round(142, 232, 2.5)]] },
  // A microphone on a stand
  connie: { coat: "#4a86a4", behind: [["#6b3b2a", shape("M58 128 Q50 42 100 42 Q150 42 142 128 Z")]], front: [["#8a8f94", box(148, 176, 5, 178)], ["#8a8f94", box(132, 350, 37, 7)], ["#4d5257", box(135, 126, 31, 52, 15)], ["#a9aeb3", shape("M138 140h25v3h-25zM138 149h25v3h-25zM138 158h25v3h-25z")]] },
  // A dressing gown and a cup of tea
  abel: { coat: "#8a6a3c", front: [["#d9c07a", shape("M82 138 L100 214 L118 138 L128 142 L104 238 L104 352 L96 352 L96 238 L72 142 Z")], ["#6e4f28", box(54, 234, 92, 11)], ["#f1ece2", shape("M128 188h36q0 30 -18 30t-18 -30z")], ["#f1ece2", shape("M162 192q14 0 10 11t-14 8l2 -5q8 1 8 -5t-7 -4z")], ["#f1ece2", box(122, 219, 48, 4)]] },
  // Round glasses, a bun, and a drawer of index cards
  ottoline: { coat: "#55795a", behind: [["#8d8781", round(100, 40, 21)], ["#8d8781", round(100, 82, 45, 44)]], front: [["#7a5230", box(108, 206, 72, 42)], ["#f6f1e4", box(114, 194, 60, 16)], ["#c9564d", box(122, 190, 14, 8)], ["#8fcbe6", box(148, 190, 14, 8)], ["#c08b45", box(134, 224, 20, 7)], [DARK, shape("M82 82a14 14 0 1 0 .1 0zM82 86a10 10 0 1 1 -.1 0zM118 82a14 14 0 1 0 .1 0zM118 86a10 10 0 1 1 -.1 0zM94 94h12v3h-12z")]] },
};

function placeholder(g: G, key: string) {
  const { coat, behind = [], front } = props[key] ?? { coat: "#77706a", front: [] };
  const parts: Part[] = [
    ...behind,
    [DARK, box(66, 330, 28, 44)], [DARK, box(106, 330, 28, 44)],
    [coat, shape("M100 134 Q150 134 156 176 L160 262 Q160 274 148 274 L146 352 L54 352 L52 274 Q40 274 40 262 L44 176 Q50 134 100 134 Z")],
    [PAPER, box(88, 116, 24, 30, 8)], [PAPER, round(100, 90, 35, 40)],
    ...(key === "ottoline" ? [["#8d8781", shape("M62 84 Q66 44 100 46 Q134 44 138 84 Q118 62 100 62 Q82 62 62 84 Z")] as Part] : []),
    ...front,
  ];
  g.save();
  g.scale(CELL.w / 200, CELL.h / 400);
  // The white edge that a figure cut from paper has
  g.lineJoin = "round"; g.lineWidth = 11; g.strokeStyle = g.fillStyle = "#f7f1e3";
  for (const [, path] of parts) { g.stroke(path); g.fill(path); }
  for (const [color, path] of parts) { g.fillStyle = color; g.fill(path); }

  // Tape across the knees, so that nobody takes this for the real thing
  g.save();
  g.translate(100, 298); g.rotate(-0.09);
  g.fillStyle = "#f2c230"; g.fillRect(-94, -21, 188, 42);
  g.fillStyle = "#191714";
  for (const y of [-21, 15]) for (let x = -94; x < 94; x += 14) { g.beginPath(); g.moveTo(x, y + 6); g.lineTo(x + 6, y); g.lineTo(Math.min(94, x + 13), y); g.lineTo(Math.min(94, x + 7), y + 6); g.fill(); }
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `25px ${face("Anton")}`; g.fillText("PLACEHOLDER ART", 0, 1.5, 178);
  g.restore();
  g.restore();
}

/** Who it is, on a card at their feet. The real pictures get it too. */
function plate(g: G, name: string) {
  g.save();
  g.scale(CELL.w / 200, CELL.h / 400);
  g.fillStyle = "#f7f1e3"; g.fillRect(22, 366, 156, 34);
  g.fillStyle = DARK; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `22px ${face("Rokkitt")}`; g.fillText(name, 100, 384, 146);
  g.restore();
}
