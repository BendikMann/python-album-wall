import * as THREE from "three";
import { rng } from "./noise";
import { gas } from "./neon";
import { Kit, painted, paintedSlowly, sheet, standard, stretch } from "./surfaces";

/** The rest of the room, seen on stepping back. One unit is a record sleeve, about 31 cm. */

export interface Space { left: number; right: number; floor: number; ceiling: number }
const DEPTH = 34;

/** Floor, ceiling and the two walls at the ends. */
export function* shell(space: Space, floor: THREE.Material, ceiling: THREE.Material, sides: THREE.Material) {
  const kit = new Kit(), { left, right, floor: low, ceiling: high } = space;
  const w = right - left, mid = (left + right) / 2, half = Math.PI / 2;
  kit.add(floor, sheet(DEPTH, w), { at: [mid, low, DEPTH / 2], turn: [-half, 0, half] });
  kit.add(ceiling, sheet(DEPTH, w), { at: [mid, high, DEPTH / 2], turn: [half, 0, half] });
  for (const [x, turn] of [[left, half], [right, -half]]) kit.add(sides, sheet(DEPTH, high - low), { at: [x, (low + high) / 2, DEPTH / 2], turn: [0, turn, 0] });
  return yield* kit.done(false);
}

/** A soft dark patch under furniture, where light can't reach. */
export function shade(kit: Kit, x: number, y: number, z: number, w: number, d: number) {
  kit.add(shadeMaterial(), new THREE.PlaneGeometry(w, d), { at: [x, y + 0.012, z], turn: [-Math.PI / 2, 0, 0] });
}
let patch: THREE.MeshBasicMaterial | undefined;
function shadeMaterial() {
  const map = painted("shade", 64, 64, (g) => {
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, "rgb(0 0 0 / .8)"); fade.addColorStop(0.55, "rgb(0 0 0 / .55)"); fade.addColorStop(1, "rgb(0 0 0 / 0)");
    g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
  });
  return (patch ??= new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
}

/** A long low cabinet, with a record player on it and more records inside. */
export function sideboard(kit: Kit, body: THREE.Material, dark: THREE.Material, metal: THREE.Material, x: number, y: number, w: number) {
  const random = rng(9), colors = ["#b5492a", "#e9dcc0", "#27406e", "#2f6f62", "#edae49", "#1c1c1c", "#8fb7a8", "#7a2f63"].map((color) => standard({ color, roughness: 0.8 }, "scenery"));
  const h = 1.75, d = 1.25;
  shade(kit, x, y, d / 2 + 0.1, w * 1.12, d * 2.4);
  kit.put({ at: [x, y, d / 2 + 0.05] }, () => {
    kit.add(body, stretch(new THREE.BoxGeometry(w, 0.09, d), w / 2.6), { at: [0, h, 0] });
    kit.add(body, stretch(new THREE.BoxGeometry(w, 0.09, d), w / 2.6), { at: [0, 0.4, 0] });
    kit.box(dark, w - 0.1, h - 0.45, 0.04, { at: [0, (h + 0.4) / 2, -d / 2 + 0.05] }, 0);
    const bays = Math.max(2, Math.round(w / 1.9));
    for (let i = 0; i <= bays; i++) kit.box(body, 0.08, h - 0.4, d - 0.02, { at: [(i / bays - 0.5) * (w - 0.08), (h + 0.4) / 2, 0] }, 0);
    for (const s of [-1, 1]) for (const f of [-0.4, 0.4]) kit.add(dark, () => new THREE.CylinderGeometry(0.05, 0.035, 0.38, 8), { at: [s * (w / 2 - 0.25), 0.19, f] });
    for (let i = 0; i < bays; i++) {
      const from = (i / bays - 0.5) * (w - 0.08) + 0.1, full = (w / bays - 0.2) * (0.55 + random() * 0.42);
      for (let s = 0; s < full; s += 0.05) kit.box(colors[Math.floor(random() * colors.length)], 0.034, 1.02 + random() * 0.03, 1, { at: [from + s, 0.97, 0.02 + random() * 0.05], turn: [0, 0, random() * 0.02] }, 0);
    }
    // The record player
    kit.put({ at: [Math.min(0.9, w / 2 - 1), h + 0.05, 0.02] }, () => {
      kit.box(body, 1.45, 0.22, 1.1, { at: [0, 0.14, 0] }, 0.03);
      kit.add(dark, () => new THREE.CylinderGeometry(0.48, 0.48, 0.05, 40), { at: [-0.14, 0.28, 0] });
      kit.add(colors[0], () => new THREE.CylinderGeometry(0.15, 0.15, 0.054, 24), { at: [-0.14, 0.281, 0] });
      kit.add(metal, () => new THREE.CylinderGeometry(0.018, 0.018, 0.75, 8), { at: [0.42, 0.36, 0.05], turn: [Math.PI / 2, 0, 0.3] });
      kit.add(metal, () => new THREE.CylinderGeometry(0.07, 0.07, 0.16, 16), { at: [0.52, 0.32, -0.3] });
    });
  });
}

/** A potted plant with broad leaves. */
export function plant(kit: Kit, pot: THREE.Material, leaf: THREE.Material, x: number, y: number, z: number, height: number) {
  const random = rng(12);
  shade(kit, x, y, z, 2.6, 2.6);
  kit.put({ at: [x, y, z] }, () => {
    kit.add(pot, () => new THREE.CylinderGeometry(0.62, 0.46, 1.05, 28), { at: [0, 0.53, 0] });
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, up = 0.35 + (i / 26) * 0.65, out = 0.5 + random() * 0.9, blade = new THREE.PlaneGeometry(0.62, 1.5, 4, 6), p = blade.getAttribute("position");
      for (let k = 0; k < p.count; k++) { // A pointed leaf that bends down under its own weight
        const v = p.getY(k) / 1.5 + 0.5, u = p.getX(k);
        p.setXYZ(k, u * Math.sin(Math.min(1, v * 1.25 + 0.08) * Math.PI) ** 0.7, v * 1.3 * Math.cos(v * 0.9), v * v * 0.95 + Math.abs(u) * 0.25);
      }
      blade.computeVertexNormals();
      kit.add(leaf, blade, { at: [Math.sin(a) * out * 0.4, 0.9 + up * (height - 2), Math.cos(a) * out * 0.4], turn: [0.35 + random() * 0.4, a, 0] });
      kit.add(leaf, () => new THREE.CylinderGeometry(0.02, 0.03, up * (height - 2), 5), { at: [Math.sin(a) * out * 0.2, 0.9 + (up * (height - 2)) / 2, Math.cos(a) * out * 0.2], turn: [Math.cos(a) * 0.12, 0, -Math.sin(a) * 0.12] });
    }
  });
}

/** A woven rug, lying in front of the wall. */
export function* rug(kit: Kit, name: string, colors: string[], x: number, y: number, z: number, w: number, d: number) {
  const map = yield* paintedSlowly(name, 1024, 640, function* (g, random) {
    const [ground, a, b, c] = colors;
    g.fillStyle = ground; g.fillRect(0, 0, 1024, 640);
    for (const [inset, color, width] of [[22, a, 20], [52, b, 8], [74, c, 14]] as const) { g.strokeStyle = color; g.lineWidth = width; g.strokeRect(inset, inset, 1024 - inset * 2, 640 - inset * 2); }
    yield;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const cx = 192 + i * 160, cy = 180 + j * 140;
      for (const [r, color] of [[66, a], [48, ground], [36, b], [18, c]] as const) { g.fillStyle = color; g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.fill(); }
    }
    for (let y0 = 0; y0 < 640; y0 += 3) { g.fillStyle = `rgb(20 8 0 / ${0.05 + random() * 0.16})`; g.fillRect(0, y0, 1024, 1.4); if (y0 % 60 === 0) yield; }
  });
  kit.add(standard({ map, roughness: 1 }, "scenery"), new THREE.PlaneGeometry(w, d), { at: [x, y + 0.02, z], turn: [-Math.PI / 2, 0, 0] });
}

/** Squared beams across the ceiling, running toward the viewer. */
export function beams(kit: Kit, material: THREE.Material, space: Space, step: number, w: number, h: number) {
  const n = Math.max(2, Math.round((space.right - space.left) / step));
  for (let i = 0; i <= n; i++)
    kit.add(material, stretch(new THREE.BoxGeometry(DEPTH, h, w), DEPTH / 2.6), { at: [space.left + ((space.right - space.left) * i) / n, space.ceiling - h / 2, DEPTH / 2], turn: [0, Math.PI / 2, 0] });
}

/** A tall loudspeaker, standing on the floor and turned a little toward the listener. */
export function speaker(kit: Kit, body: THREE.Material, dark: THREE.Material, metal: THREE.Material, x: number, y: number, turn: number) {
  shade(kit, x, y, 0.85, 2, 2);
  kit.put({ at: [x, y, 0.85], turn: [0, turn, 0] }, () => {
    kit.box(body, 1.1, 2.3, 0.95, { at: [0, 1.27, 0] }, 0.03);
    kit.box(dark, 0.96, 2.16, 0.03, { at: [0, 1.27, 0.48] }, 0.01);
    for (const [r, up] of [[0.36, 0.78], [0.26, 1.52], [0.1, 2.06]]) {
      kit.add(metal, () => new THREE.TorusGeometry(r, 0.022, 8, 40), { at: [0, up, 0.5] });
      const profile = [[0.001, -0.02], [r * 0.3, -0.01], [r * 0.36, -0.07], [r * 0.9, 0.0], [r, 0.03]].map(([a, b]) => new THREE.Vector2(a, b));
      kit.add(cone(), () => new THREE.LatheGeometry(profile, 32), { at: [0, up, 0.52], turn: [Math.PI / 2, 0, 0] });
    }
    for (const f of [-0.4, 0.4]) for (const d of [-0.32, 0.32]) kit.add(dark, () => new THREE.CylinderGeometry(0.05, 0.04, 0.14, 8), { at: [f, 0.07, d] });
  });
}
let paper: THREE.MeshStandardMaterial | undefined;
const cone = () => (paper ??= standard({ color: "#3a3632", roughness: 0.75, side: THREE.DoubleSide }, "scenery"));

/** The jukebox: walnut and chrome, with arches of light around a window full of records. */
export function jukebox(kit: Kit, body: THREE.Material, metal: THREE.Material, x: number, y: number, z: number) {
  const W = 1.38, up = 3.2; // half its width, and where the arch begins
  const arch = (r: number, foot: number) => {
    const points = [new THREE.Vector3(-r, foot, 0)];
    for (let i = 0; i <= 24; i++) { const a = Math.PI - (i / 24) * Math.PI; points.push(new THREE.Vector3(Math.cos(a) * r, up + Math.sin(a) * r, 0)); }
    points.push(new THREE.Vector3(r, foot, 0));
    return new THREE.CatmullRomCurve3(points, false, "centripetal");
  };
  const outline = (r: number, foot: number) => new THREE.Shape([new THREE.Vector2(-r, foot), ...Array.from({ length: 33 }, (_, i) => { const a = Math.PI - (i / 32) * Math.PI; return new THREE.Vector2(Math.cos(a) * r, up + Math.sin(a) * r); }), new THREE.Vector2(r, foot)]);
  const picture = (name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, random: () => number) => void) =>
    new THREE.MeshBasicMaterial({ map: painted(name, w, h, paint), toneMapped: false });
  shade(kit, x, y, z, 4.4, 3);
  kit.put({ at: [x, y, z] }, () => {
    kit.add(body, () => new THREE.ExtrudeGeometry(outline(W, 0.1), { depth: 1.35, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 32 }), { at: [0, 0, -0.75], size: [0.96, 0.98, 1] });
    for (const [r, thick, edge, core, foot] of [[1.26, 0.085, "#ff6a12", "#ffe2a0", 0.55], [1.07, 0.06, "#ff2a6a", "#ffc4cc", 1.9], [0.93, 0.045, "#1fb8a0", "#d8fff2", 1.9]] as const)
      kit.add(gas(edge, core), () => new THREE.TubeGeometry(arch(r, foot), 72, thick, 10), { at: [0, 0, 0.7] });
    for (const r of [1.37, 1.16, 0.995, 0.86]) kit.add(metal, () => new THREE.TubeGeometry(arch(r, r > 1.2 ? 0.4 : 1.9), 64, 0.022, 7), { at: [0, 0, 0.72] });

    // The window, with a record playing and more of them waiting behind it
    const glass = picture("jukebox window", 512, 640, (g, random) => {
      const fade = g.createLinearGradient(0, 0, 0, 640);
      fade.addColorStop(0, "#c8772e"); fade.addColorStop(0.55, "#7a2f1c"); fade.addColorStop(1, "#2a0f0c");
      g.fillStyle = fade; g.fillRect(0, 0, 512, 640);
      for (let i = 0; i < 34; i++) { g.fillStyle = ["#1b1210", "#e9dcc0", "#b5492a", "#27406e"][Math.floor(random() * 4)]; g.fillRect(40 + i * 13, 215 + random() * 12, 7, 170); }
      g.fillStyle = "#120c0a"; g.beginPath(); g.ellipse(256, 480, 190, 62, 0, 0, 7); g.fill();
      g.strokeStyle = "rgb(255 220 180 / .25)"; for (let r = 70; r < 185; r += 14) { g.beginPath(); g.ellipse(256, 480, r, r * 0.32, 0, 0, 7); g.stroke(); }
      g.fillStyle = "#d8a23a"; g.beginPath(); g.ellipse(256, 480, 56, 18, 0, 0, 7); g.fill();
      g.strokeStyle = "#e8e2d8"; g.lineWidth = 9; g.beginPath(); g.moveTo(440, 380); g.lineTo(350, 470); g.stroke();
    });
    const pane = new THREE.ShapeGeometry(outline(0.85, 1.95), 24), at = pane.getAttribute("position"), uv = pane.getAttribute("uv");
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / 1.7 + 0.5, (at.getY(i) - 1.95) / 2.1);
    kit.add(glass, pane, { at: [0, 0, 0.665] });

    // Title strips and keys
    const strips = picture("jukebox titles", 512, 160, (g, random) => {
      g.fillStyle = "#6e1f18"; g.fillRect(0, 0, 512, 160);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        g.fillStyle = "#f6e7c4"; g.fillRect(8 + i * 101, 8 + j * 37, 93, 31);
        g.fillStyle = "#b5492a"; g.fillRect(8 + i * 101, 22 + j * 37, 93, 3);
        g.fillStyle = "#3a2a20"; g.fillRect(16 + i * 101, 13 + j * 37, 40 + random() * 34, 4); g.fillRect(16 + i * 101, 30 + j * 37, 30 + random() * 44, 4);
      }
    });
    kit.add(strips, new THREE.PlaneGeometry(1.72, 0.5), { at: [0, 1.72, 0.78], turn: [-0.35, 0, 0] });
    kit.box(metal, 1.9, 0.06, 0.12, { at: [0, 1.44, 0.8] }, 0.02);
    for (let i = 0; i < 12; i++) kit.box(metal, 0.09, 0.09, 0.06, { at: [-0.77 + i * 0.14, 1.36, 0.82] }, 0.02);

    // The grille, lit from behind
    const cloth = picture("jukebox grille", 64, 128, (g) => {
      const fade = g.createRadialGradient(32, 70, 0, 32, 70, 80);
      fade.addColorStop(0, "#ffb04a"); fade.addColorStop(0.5, "#c4451a"); fade.addColorStop(1, "#3a0f0a");
      g.fillStyle = fade; g.fillRect(0, 0, 64, 128);
    });
    kit.add(cloth, new THREE.PlaneGeometry(1.8, 0.95), { at: [0, 0.82, 0.66] });
    for (let i = -6; i <= 6; i++) kit.box(metal, 0.035, 0.96, 0.05, { at: [i * 0.145, 0.82, 0.7] }, 0.01);
    for (const h of [0.34, 1.3]) kit.box(metal, 1.95, 0.05, 0.08, { at: [0, h, 0.71] }, 0.015);
    kit.box(metal, 2.7, 0.14, 1.4, { at: [0, 0.07, -0.02] }, 0.03);
  });
}

/** A standing lamp with a cloth shade. Its light on the wall is painted with the rest. */
export function lamp(kit: Kit, metal: THREE.Material, x: number, y: number, z: number, height: number) {
  shade(kit, x, y, z, 1.6, 1.6);
  const cloth = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, map: painted("lampshade", 32, 128, (g) => {
    const fade = g.createLinearGradient(0, 0, 0, 128);
    fade.addColorStop(0, "#b8703a"); fade.addColorStop(0.6, "#ffcf8e"); fade.addColorStop(1, "#f2a85c");
    g.fillStyle = fade; g.fillRect(0, 0, 32, 128);
  }) });
  kit.put({ at: [x, y, z] }, () => {
    kit.add(metal, () => new THREE.CylinderGeometry(0.42, 0.46, 0.08, 32), { at: [0, 0.04, 0] });
    kit.add(metal, () => new THREE.CylinderGeometry(0.03, 0.03, height, 10), { at: [0, height / 2, 0] });
    kit.add(cloth, () => new THREE.CylinderGeometry(0.36, 0.62, 0.85, 40, 1, true), { at: [0, height, 0] });
  });
}
