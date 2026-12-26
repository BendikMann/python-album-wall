/**
 * The crate as you see it standing over it, and the records that only make it look full.
 *
 * Lengths are in sleeves: 1 is the side of a record. The origin is the middle of the crate's floor, y goes up
 * and z comes towards you. crate.css draws the crate itself with the same numbers.
 */
export const VIEW = { pitch: 48, distance: 5 };
export const CRATE = { depth: 1.25, height: 0.5 };
export const LEAN = 22; // degrees that the records lean back
/** How much room one takes. Made-up ones are packed tighter than those you can flip through. */
export const TIGHT = 0.01, LOOSE = 0.016;
/** Where the last record stands, leaning on the back of the crate. */
export const BACK = -CRATE.depth / 2 + CRATE.height * Math.tan((LEAN * Math.PI) / 180) + 0.01;
/** Where flipped records stand. They lean the other way, over the front of the crate, so you look along them. */
export const FLIPPED = { z: 0.13, lean: -38 };
const ROOM = 0.66;
/** How many made-up records still fit next to the real ones. */
export const spaceFor = (real) => Math.floor((ROOM - real * LOOSE) / TIGHT);

const radians = Math.PI / 180, sin = Math.sin(VIEW.pitch * radians), cos = Math.cos(VIEW.pitch * radians);

/** Where a point ends up on the screen, measured from the origin, with y going down like on a page. */
function project(x, y, z) {
  const down = -y * cos + z * sin, near = y * sin + z * cos;
  const scale = VIEW.distance / (VIEW.distance - near);
  return [x * scale, down * scale];
}

/** The CSS transform of a sleeve that stands at z and leans back by some degrees. */
export const stand = (z, lean, lift = 0) =>
  `rotateX(-${VIEW.pitch}deg) translateZ(calc(var(--size) * ${z.toFixed(4)})) rotateX(${lean.toFixed(2)}deg) translateY(calc(var(--size) * ${(-lift).toFixed(4)}))`;

// Old cardboard. The covers have no words, so that nobody takes them for records that can be found.
const COVERS = ["#b99a6b", "#c9b28a", "#8a3b24", "#2f3e46", "#5b2e24", "#3f4a34", "#27394f", "#d8c7a3", "#a87f4d", "#4a2f3f", "#8a9a83", "#1f4643", "#c98a4b", "#e2d6bd", "#3a322b", "#96502f"];
const chance = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * Everything at the back of the crate, of which you only see the edges: the made-up records, and the real ones
 * that are too far back to be worth an element. One flat drawing, which only changes when they do.
 */
export class Pack {
  #drawn = "";

  constructor(canvas) { this.canvas = canvas; }

  /** @param colors of the real records, from the back */
  show(fillers, colors) {
    const size = this.canvas.offsetWidth / 1.6;
    const wanted = [size, fillers, ...colors].join();
    if (!size || wanted === this.#drawn) return;
    this.#drawn = wanted;
    const ratio = Math.min(2, devicePixelRatio || 1), g = this.canvas.getContext("2d");
    const width = Math.round(this.canvas.offsetWidth * ratio), height = Math.round(this.canvas.offsetHeight * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    // The origin is at the same place as in crate.css.
    g.setTransform(size * ratio, 0, 0, size * ratio, width / 2, height * 0.8);
    const count = fillers + colors.length;
    for (let i = 0; i < count; i++) {
      const z = BACK + Math.min(i, fillers) * TIGHT + Math.max(0, i - fillers) * LOOSE;
      this.#sleeve(g, i, z, i === count - 1, colors[i - fillers]);
    }
  }

  #sleeve(g, i, z, isFirst, color) {
    const lean = (LEAN + (chance(i, 1) - 0.5) * 1.4) * radians;
    const high = 0.985 + chance(i, 2) * 0.03, side = (chance(i, 3) - 0.5) * 0.04;
    const at = (x, up) => project(x + side, up * Math.cos(lean), z - up * Math.sin(lean));
    const shape = (low, top) => {
      g.beginPath();
      g.moveTo(...at(-0.5, low));
      g.lineTo(...at(-0.5, top));
      g.lineTo(...at(0.5, top));
      g.lineTo(...at(0.5, low));
      g.closePath();
    };
    shape(isFirst ? 0 : high - 0.12, high);
    g.fillStyle = color ?? (isFirst ? "#b99a6b" : COVERS[Math.floor(chance(i, 4) * COVERS.length)]);
    g.fill();
    // Further back there is less light.
    g.fillStyle = `rgb(13 7 4 / ${(0.42 - 0.3 * ((z - BACK) / ROOM)).toFixed(3)})`;
    g.fill();
    shape(high - 0.007, high);
    g.fillStyle = "rgb(255 236 200 / .38)";
    g.fill();
    if (!isFirst || color) return;
    // A plain paper sleeve, with the hole that shows the label.
    for (const [radius, paint] of [[0.17, "#1d1511"], [0.155, "#7c2d1c"], [0.02, "#1d1511"]]) {
      g.beginPath();
      for (let turn = 0; turn < 40; turn++) {
        const angle = (turn / 20) * Math.PI;
        g.lineTo(...at(Math.cos(angle) * radius, 0.5 + Math.sin(angle) * radius));
      }
      g.fillStyle = paint;
      g.fill();
    }
  }
}
