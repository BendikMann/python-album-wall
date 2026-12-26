import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { face } from "./canvas";
import { room } from "./light";
import { bend, gas, glow, tube } from "./neon";
import type { Area, Pool } from "./glow";
import { rng } from "./noise";
import { beams, jukebox, lamp, plant, rug, shell, sideboard, speaker, type Space } from "./scenery";
import { bricks, Kit, painted, planks, sheet, standard, stretch, tiles, wood, type Steps } from "./surfaces";
import { asTexture } from "./sleeve";
export { disposeRoom, texturesIn } from "./surfaces";

/** Where the stacks stand. Heights are the tops of the ledges. */
export interface Layout {
  columns: number;
  pitch: number;
  ledges: number[];
  left: number;
  right: number;
  places: { year: number; x: number; y: number }[];
  /** The room around the wall. */
  space: Space;
}

export interface RoomStyle {
  id: string;
  name: string;
  landscapeRows: number;
  portraitRows: number;
  /** Ledges that are there even before there are records for them. */
  leastRows: number;
  leastColumns: number;
  /** From one ledge to the next, how much is seen beyond the outer ones, and how far up the view is moved. */
  pitchY: number;
  margin: number;
  drift: number;
  /** The room beyond the records: before the first and after the last stack, under the lowest and over the highest ledge. */
  around: { before: number; after: number; below: number; above: number };
  /** Reflections: [color, power, x, y, z, width, height] */
  panels: [string, number, number, number, number, number, number][];
  ambient: string;
  key: { color: string; power: number; from: [number, number, number] };
  exposure: number;
  /** The color of the fire or the lamps in the room. */
  spot: [number, number, number];
  dust: string;
  /** Builds the room in steps, so that it can be done bit by bit while the wall is in use. */
  build(layout: Layout, renderer: THREE.WebGLRenderer): Steps<THREE.Group>;
}

interface Label { text: string; font: string; x: number; y: number; z: number; height: number; color: string; turn?: number }

/** Letters on a wall or a shelf. All of them are painted on one sheet, so they are drawn in one go. */
function* labels(items: Label[], wornAway = 0): Steps<THREE.Object3D> {
  if (!items.length) return new THREE.Group(); // a new wall has no years yet
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!, pad = 8, W = 2048;
  const spots = items.map((l) => {
    const size = Math.min(150, Math.max(64, l.height * 420));
    g.font = `${size}px ${face(l.font)}`;
    return { size, w: Math.ceil(g.measureText(l.text).width) + pad * 2, h: Math.ceil(size * 1.1) + pad, x: 0, y: 0 };
  });
  let x = 0, y = 0, line = 0;
  for (const s of spots) {
    if (x + s.w > W) { x = 0; y += line; line = 0; }
    s.x = x; s.y = y; x += s.w; line = Math.max(line, s.h);
  }
  canvas.width = W; canvas.height = Math.max(4, y + line);
  g.textBaseline = "middle";
  spots.forEach((s, i) => {
    g.font = `${s.size}px ${face(items[i].font)}`;
    g.fillStyle = items[i].color;
    g.fillText(items[i].text, s.x + pad, s.y + s.h / 2);
  });
  if (wornAway) {
    g.globalCompositeOperation = "destination-out";
    const random = rng(7);
    for (let i = 0; i < W * canvas.height * 0.0024 * wornAway; i++) {
      g.globalAlpha = random() * 0.7;
      g.fillRect(random() * W, random() * canvas.height, 3 + random() * 26, 1 + random() * 2.4);
      if (i % 200 === 199) yield;
    }
  }
  const material = standard({ map: asTexture(canvas), transparent: true, depthWrite: false, roughness: 0.8 }), kit = new Kit();
  spots.forEach((s, i) => {
    const l = items[i], k = l.height / s.size, sheet = new THREE.PlaneGeometry(s.w * k, s.h * k), uv = sheet.getAttribute("uv");
    for (let v = 0; v < 4; v++) uv.setXY(v, (s.x + uv.getX(v) * s.w) / W, 1 - (s.y + (1 - uv.getY(v)) * s.h) / canvas.height);
    kit.add(material, sheet, { at: [l.x, l.y, l.z], turn: [0, 0, l.turn ?? 0] });
  });
  const mesh = (yield* kit.done(false)).children[0] as THREE.Mesh;
  mesh.renderOrder = 1;
  return mesh;
}

/** Evenly from end to end, about this far apart. */
const spread = (from: number, to: number, step: number) => { const n = Math.max(1, Math.round((to - from) / step)); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n); };
/** The wall that the records are on. */
function* backing(space: Space, material: THREE.Material) {
  const wall = yield* new Kit().add(material, sheet(space.right - space.left, space.ceiling - space.floor), { at: [middle(space), (space.ceiling + space.floor) / 2, 0] }).done(false);
  wall.name = "wall"; // pictures.mjs looks for it
  return wall;
}

const middle = (s: Space) => (s.left + s.right) / 2;

const timber = () => wood(5, "#a06f3e", "#3a2113", 0.2);
const walnutGrain = () => wood(77, "#6e4128", "#1f0f09", 0);

const cabin: RoomStyle = {
  id: "cabin", name: "Cabin", landscapeRows: 2, portraitRows: 3, leastRows: 1, leastColumns: 1, pitchY: 1.44, margin: 0.86, drift: 0,
  around: { before: 2.4, after: 2.4, below: 2.9, above: 2.2 },
  panels: [["#ff9a4a", 6, 4, -3, 5, 4, 1.6], ["#ffb066", 1.5, 5, 1, 4, 1.5, 4], ["#35506b", 1.4, -5, 2, 4, 2, 4]],
  ambient: "#1a100a", key: { color: "#ffe2c2", power: 3.1, from: [0.55, -0.16, 1] }, exposure: 1.05, spot: [7, 3.7, 1.7], dust: "#ffb070",
  *build(layout, renderer) {
    const { space, ledges } = layout, mid = middle(space), w = space.right - space.left;
    room.uMode.value = 0;
    // The fireplace is somewhere behind the viewer's right shoulder, so the newest records get most of its light.
    room.uSpot.value.set(layout.right + 0.4, space.floor + 1.4, 9);
    room.uFire.value.y = Math.max(3.4, w / 2);

    const boards = yield* planks(renderer), beam = yield* timber();
    const wall = yield* backing(space, standard({ ...boards, roughness: 0.86 }));

    // The light comes from below, so the lip of a ledge would draw a dark line across the foot of every record.
    const kit = new Kit(), shelves = new Kit(), ledge = standard({ ...beam, bumpScale: 4, roughness: 0.7 }), iron = standard({ color: "#1b1817", roughness: 0.55, metalness: 0.75 });
    // Ledges cut from thicker timber, with the years painted on their fronts.
    const from = layout.left - 0.95, to = layout.right + 0.78;
    for (const y of ledges) {
      const l = to - from, x = (from + to) / 2;
      shelves.add(ledge, stretch(new RoundedBoxGeometry(l, 0.055, 0.27, 3, 0.012), l / 2.6), { at: [x, y - 0.0275, 0.135] });
      shelves.add(ledge, stretch(new RoundedBoxGeometry(l, 0.155, 0.045, 3, 0.012), l / 2.6), { at: [x, y - 0.042, 0.285] });
      for (const b of spread(from + 0.3, to - 0.3, layout.pitch * 2)) {
        kit.box(iron, 0.05, 0.34, 0.012, { at: [b, y - 0.2, 0.012] }, 0.004);
        kit.box(iron, 0.05, 0.3, 0.012, { at: [b, y - 0.18, 0.13], turn: [0.85, 0, 0] }, 0.004);
      }
    }
    const group = new THREE.Group().add(wall, yield* shelves.done(false), yield* kit.done());
    yield;
    group.add(yield* labels(layout.places.map((p) => ({ text: String(p.year), font: "Rokkitt", x: p.x, y: p.y - 0.043, z: 0.3095, height: 0.118, color: "#f0e2c4" })), 0.5));

    yield;
    group.add(yield* shell(space,
      standard({ ...boards, color: "#8d6f58", roughness: 0.7 }, "scenery"),
      standard({ ...boards, color: "#8a7462", roughness: 0.9 }, "scenery"),
      standard({ ...boards, color: "#c9b5a0", roughness: 0.86 }, "scenery")));
    const scene = new Kit(), oak = standard({ ...beam, roughness: 0.75 }, "scenery"), dark = standard({ color: "#1c1512", roughness: 0.7 }, "scenery"), brass = standard({ color: "#a8783a", metalness: 0.9, roughness: 0.3 }, "scenery");
    yield;
    beams(scene, oak, space, 3.4, 0.42, 0.45);
    listening(scene, layout, oak, dark, brass);
    yield;
    yield* rug(scene, "cabin rug", ["#7c2f22", "#d9c49a", "#1f2c33", "#c07a34"], mid, space.floor, 4.4, 8.6, 4.6);
    yield;
    group.add(yield* scene.done(false));
    return group;
  },
};

/** The record player on its cabinet between two loudspeakers, all against the wall and lower than the records. */
function listening(kit: Kit, { space }: Layout, body: THREE.Material, dark: THREE.Material, metal: THREE.Material) {
  const mid = middle(space), w = Math.min(6.4, space.right - space.left - 4.6);
  sideboard(kit, body, dark, metal, mid, space.floor, w);
  for (const side of [-1, 1]) speaker(kit, body, dark, metal, mid + side * (w / 2 + 1), space.floor, side * -0.12);
}

const loft: RoomStyle = {
  id: "loft", name: "Loft", landscapeRows: 2, portraitRows: 3, leastRows: 1, leastColumns: 1, pitchY: 1.44, margin: 0.86, drift: 0,
  around: { before: 2.4, after: 3, below: 2.9, above: 2.2 },
  panels: [["#fff2dc", 6, -4, 2, 4, 3, 4], ["#bcd4ea", 2, 4, 3, 4, 4, 2]],
  ambient: "#8b8f94", key: { color: "#fff1dc", power: 2.7, from: [-0.95, 0.85, 1.25] }, exposure: 0.92, spot: [1.1, 1.15, 1.2], dust: "#fff6df",
  *build(layout, renderer) {
    const { space, ledges } = layout, random = rng(8), mid = middle(space);
    room.uMode.value = 1;
    room.uSun.value.set(4.7, layout.right - 3.5, ledges[0] + 0.72);
    room.uSpot.value.set(mid, space.ceiling - 1, 7);

    const brick = yield* bricks(renderer), kit = new Kit();
    const group = new THREE.Group().add(yield* backing(space, standard({ ...brick, roughness: 0.93 })));

    // Folded steel ledges, with a paper tag clipped under every stack.
    const steel = standard({ color: "#1d1e20", roughness: 0.42, metalness: 0.6 }), card = standard({ color: "#efe3c8", roughness: 0.95 });
    const from = layout.left - 0.8, to = layout.right + 0.8;
    for (const y of ledges) {
      kit.box(steel, to - from, 0.016, 0.27, { at: [(from + to) / 2, y - 0.008, 0.135] }, 0.004);
      kit.box(steel, to - from, 0.05, 0.014, { at: [(from + to) / 2, y + 0.01, 0.268] }, 0.004);
    }
    yield;
    const years: Label[] = layout.places.map((p) => {
      const turn = (random() - 0.5) * 0.06;
      kit.put({ at: [p.x, p.y - 0.006, 0.282], turn: [0, 0, turn] }, () => {
        kit.box(card, 0.3, 0.15, 0.006, { at: [0, -0.095, 0] }, 0.002);
        kit.box(steel, 0.07, 0.045, 0.02, { at: [0, -0.022, 0.003] }, 0.004);
      });
      return { text: String(p.year), font: "Barlow", x: p.x, y: p.y - 0.106, z: 0.2868, height: 0.118, color: "#25211d", turn };
    });
    group.add(yield* kit.done(), yield* labels(years));

    const boards = yield* planks(renderer);
    yield;
    group.add(yield* shell(space,
      standard({ ...boards, color: "#d8c3a8", roughness: 0.6 }, "scenery"),
      standard({ color: "#d9d6cf", roughness: 1 }, "scenery"),
      standard({ ...brick, roughness: 0.93 }, "scenery")));
    const scene = new Kit(), oak = standard({ ...(yield* timber()), color: "#ffe9cf", roughness: 0.7 }, "scenery"), black = standard({ color: "#1f2022", roughness: 0.5, metalness: 0.4 }, "scenery");
    yield;
    beams(scene, black, space, 4.6, 0.3, 0.44);
    listening(scene, layout, oak, standard({ color: "#2a2724", roughness: 0.7 }, "scenery"), standard({ color: "#b9bcc0", metalness: 0.9, roughness: 0.3 }, "scenery"));
    yield;
    yield* rug(scene, "loft rug", ["#e6dcc6", "#3a4a52", "#c96a3b", "#8a9a7a"], mid, space.floor, 4.4, 7.8, 4.4);
    plant(scene, standard({ color: "#c7683f", roughness: 0.9 }, "scenery"), standard({ color: "#3f6b43", roughness: 0.6, side: THREE.DoubleSide }, "scenery"), space.right - 0.95, space.floor, 1.1, 3.7);
    yield;
    group.add(yield* scene.done(false));
    return group;
  },
};

const lounge: RoomStyle = {
  id: "bar", name: "Lounge", landscapeRows: 2, portraitRows: 3, leastRows: 2, leastColumns: 3, pitchY: 1.62, margin: 0.62, drift: 0.13,
  around: { before: 4.5, after: 2.9, below: 2.55, above: 2 },
  panels: [["#ffb870", 3.4, 0, 5, 3, 6, 1.2], ["#ff4f86", 7, -5, 0, 3, 0.5, 3], ["#ff8d4f", 5, 5, -1, 3, 0.7, 3], ["#2f7f86", 2, 0, -4, 4, 6, 1.4]],
  ambient: "#0b0d10", key: { color: "#e8d9d2", power: 2.4, from: [-0.15, 0.5, 1] }, exposure: 1.08, spot: [3.2, 1.7, 0.8], dust: "#ffc9a0",
  *build(layout, renderer) {
    const { space, ledges } = layout, mid = middle(space), w = space.right - space.left, lowest = ledges[ledges.length - 1];
    room.uMode.value = 2;
    const player = layout.left - 2.3, shine = space.right - 1.3, tall = Math.min(4.4, ledges[0] + 0.8 - space.floor);
    room.uSpot.value.set(mid, space.ceiling - 0.6, 6);

    // Years in glass tube above each stack. Their light on the tiles is worked out here, once, with that of the shelves,
    // the jukebox and the lamp.
    const strokes = layout.places.flatMap((p) => bend(String(p.year), p.x, p.y + 1.25, 0.21));
    const from = layout.left - 0.85, to = layout.right + 0.85, long = to - from, x = (from + to) / 2;
    const area: Area = { left: space.left, bottom: space.floor, width: w, height: space.ceiling - space.floor };
    const pools: Pool[] = [
      { x: player, y: space.floor + 3.2, wide: 2.6, high: 2.9, color: [215, 96, 62] },
      { x: shine, y: space.floor + tall + 0.7, wide: 1.5, high: 1.5, color: [205, 150, 96] },
      { x: shine, y: space.floor + tall - 1.1, wide: 1.5, high: 1.7, color: [180, 128, 80] },
    ];
    // Postcards hang between the shelves and the lamp, and need some light of their own.
    if (shine - to > 2) pools.push({ x: (to + shine) / 2, y: ledges[0] - 0.4, wide: (shine - to) / 2 + 0.9, high: 2.4, color: [190, 150, 112] });
    const { map, air } = yield* glow({ area, strokes, shelves: ledges.map((y) => ({ y, from: from + 0.05, to: to - 0.05 })), pools });
    room.uGlow.value = map;
    room.uGlowArea.value.set(area.left, area.bottom, area.width, area.height);

    yield;
    const glazed = yield* tiles(renderer);
    const group = new THREE.Group().add(yield* backing(space, standard({ ...glazed, roughness: 0.34 })));

    yield;
    const neon = new Kit(), gasLight = gas(), clip = standard({ color: "#16181a", roughness: 0.6 }), kit = new Kit();
    for (const stroke of strokes) neon.add(gasLight, () => tube(stroke, 0.0105, 0.075));
    for (const s of strokes) for (const [cx, cy] of [s[2], s[s.length - 3]]) kit.add(clip, new THREE.CylinderGeometry(0.006, 0.009, 0.07, 6), { at: [cx, cy, 0.035], turn: [Math.PI / 2, 0, 0] });
    const haze = new THREE.Mesh(new THREE.PlaneGeometry(area.width, area.height),
      new THREE.MeshBasicMaterial({ map: air, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    haze.position.set(area.left + area.width / 2, area.bottom + area.height / 2, 0.09);
    haze.renderOrder = 2;
    haze.userData.glow = map; // to be thrown away with the room
    group.add(yield* neon.done(false), haze);

    yield;
    // Walnut shelves with a brass rail, lit along their back edge.
    const grain = yield* walnutGrain(), walnut = standard({ ...grain, color: "#a88a78", bumpScale: 0.5, roughness: 0.5 }), brass = standard({ color: "#c08b45", metalness: 1, roughness: 0.22 });
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc68a").multiplyScalar(1.15), toneMapped: false });
    for (const y of ledges) {
      kit.add(walnut, stretch(new RoundedBoxGeometry(long, 0.075, 0.3, 3, 0.02), long / 2.6), { at: [x, y - 0.0375, 0.15] });
      kit.add(brass, new THREE.CylinderGeometry(0.014, 0.014, long, 16), { at: [x, y + 0.055, 0.285], turn: [0, 0, Math.PI / 2] });
      for (const post of spread(from + 0.14, to - 0.14, layout.pitch))
        kit.add(brass, new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10), { at: [post, y + 0.025, 0.285] }).add(brass, new THREE.SphereGeometry(0.02, 14, 10), { at: [post, y + 0.055, 0.285] });
      kit.add(strip, new THREE.BoxGeometry(long - 0.12, 0.012, 0.03), { at: [x, y + 0.005, 0.02] });
      kit.add(strip, new THREE.BoxGeometry(long - 0.12, 0.012, 0.03), { at: [x, y - 0.08, 0.255] });
    }
    yield;
    group.add(yield* kit.done());

    yield;
    group.add(yield* shell(space,
      standard({ map: checkers(), roughness: 0.35 }, "scenery"),
      standard({ color: "#2a1a18", roughness: 0.8 }, "scenery"),
      standard({ ...glazed, color: "#9fb0b0", roughness: 0.25 }, "scenery")));

    yield;
    // Paneling up to the hip, with nothing in front of the records.
    const scene = new Kit(), warm = standard({ ...grain, roughness: 0.4 }, "scenery"), metal = standard({ color: "#c9a876", metalness: 1, roughness: 0.25 }, "scenery");
    const high = lowest - 0.95 - space.floor, n = Math.round(w / 1.3), step = w / n;
    scene.add(warm, stretch(new THREE.BoxGeometry(w, high, 0.08), w / 2.6), { at: [mid, space.floor + high / 2, 0.04] });
    scene.add(warm, stretch(new RoundedBoxGeometry(w, 0.1, 0.2, 2, 0.02), w / 2.6), { at: [mid, space.floor + high, 0.1] });
    scene.add(metal, new THREE.CylinderGeometry(0.014, 0.014, w, 8), { at: [mid, space.floor + high - 0.09, 0.12], turn: [0, 0, Math.PI / 2] });
    for (let i = 0; i < n; i++) scene.add(warm, () => stretch(new RoundedBoxGeometry(step - 0.24, high - 0.5, 0.06, 2, 0.03), 0.15), { at: [space.left + (i + 0.5) * step, space.floor + high / 2, 0.09] });
    yield;
    scene.put({ at: [player, space.floor, 0.85], size: [0.86, 0.86, 0.86] }, () => jukebox(scene, warm, metal, 0, 0, 0));
    lamp(scene, metal, shine, space.floor, 0.75, tall);
    yield;
    yield* rug(scene, "lounge rug", ["#4a1626", "#c08b45", "#123a40", "#d98a5a"], x + 0.2, space.floor, 4.2, 8, 4.2);
    yield;
    group.add(yield* scene.done(false));
    return group;
  },
};

const checkers = () => painted("checkers", 512, 512, (g, random) => {
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const v = random() * 14;
    g.fillStyle = (i + j) % 2 ? `rgb(${26 + v} ${22 + v} ${22 + v})` : `rgb(${176 + v} ${160 + v} ${140 + v})`;
    g.fillRect(i * 64, j * 64, 62.5, 62.5);
  }
});

export const styles: RoomStyle[] = [cabin, loft, lounge];
