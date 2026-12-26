import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { face } from "./fonts";
import { lit, room } from "./light";
import { blend, clamp, fbm, noise, parseColor, rng } from "./noise";
import { asTexture } from "./sleeve";

/** Where the stacks stand. Heights are the tops of the ledges. */
export interface Layout {
  columns: number;
  pitch: number;
  ledges: number[];
  left: number;
  right: number;
  places: { year: number; x: number; y: number }[];
}

export interface RoomStyle {
  id: string;
  name: string;
  landscapeRows: number;
  portraitRows: number;
  sign: { font: string; color: string };
  /** Reflections: [color, power, x, y, z, width, height] */
  panels: [string, number, number, number, number, number, number][];
  ambient: string;
  key: { color: string; power: number; from: [number, number, number] };
  exposure: number;
  dust: string;
  build(layout: Layout): THREE.Group;
}

const standard = (o: THREE.MeshStandardMaterialParameters) => lit(new THREE.MeshStandardMaterial(o));

/** Paints a color map and a height map together, pixel by pixel. */
function surface(w: number, h: number, at: (x: number, y: number) => [r: number, g: number, b: number, height: number]) {
  const make = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const color = make(), bump = make();
  const cg = color.getContext("2d")!, bg = bump.getContext("2d")!;
  const ci = cg.createImageData(w, h), bi = bg.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, z] = at(x, y), i = (y * w + x) * 4;
      ci.data[i] = r; ci.data[i + 1] = g; ci.data[i + 2] = b;
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = z * 255;
      ci.data[i + 3] = bi.data[i + 3] = 255;
    }
  cg.putImageData(ci, 0, 0);
  bg.putImageData(bi, 0, 0);
  const map = asTexture(color), bumpMap = new THREE.CanvasTexture(bump);
  for (const t of [map, bumpMap]) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  return { map, bumpMap };
}

function wood(seed: number, light: string, dark: string, grey: number) {
  const a = parseColor(light), b = parseColor(dark), random = rng(seed);
  const knots = Array.from({ length: 1 + Math.floor(random() * 3) }, () => [random() * 9, 0.2 + random() * 0.6, 0.5 + random()]);
  return surface(1024, 160, (px, py) => {
    const x = (px / 1024) * 9, y = py / 160;
    let bend = (fbm(x * 0.45, y * 1.3, seed, 3) - 0.5) * 1.5, dark2 = 0;
    for (const [kx, ky, s] of knots) {
      const dx = x - kx, dy = (y - ky) * 1.15, d = (dx * dx) / (0.1 * s) + (dy * dy) / (0.012 * s);
      bend += Math.sign(dy) * Math.exp(-d * 0.3) * 0.34;
      dark2 += Math.exp(-d * 1.4);
    }
    const ring = 0.5 + 0.5 * Math.sin((y + bend) * 27), fine = noise(x * 5, y * 95 + bend * 8, seed + 3);
    const stain = fbm(x * 0.7, y * 2, seed + 8, 3), crack = noise(x * 0.8, y * 42 + bend * 5, seed + 5) > 0.9 ? 1 : 0;
    let t = clamp(0.12 + ring * 0.17 + fine * 0.34 + (stain - 0.5) * 0.85 + dark2 * 0.75 + crack * 0.4, 0, 1);
    const silver = grey * clamp(stain * 1.7 - 0.35, 0, 1);
    const c = [0, 1, 2].map((k) => { const v = a[k] + (b[k] - a[k]) * t; return v + (138 - k * 9 - v) * silver * (1 - t * 0.6); });
    t = 1 - t;
    return [c[0], c[1], c[2], clamp(0.25 + t * 0.65 - crack * 0.4, 0, 1)];
  });
}

/** Many copies of one shape, each a little different. */
function scatter(shape: THREE.BufferGeometry, materials: THREE.Material[], items: { p: [number, number, number]; r?: [number, number, number]; s?: [number, number, number]; tint: string }[]) {
  const group = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  materials.forEach((material, k) => {
    const mine = items.filter((_, i) => i % materials.length === k);
    const mesh = new THREE.InstancedMesh(shape, material, mine.length);
    mine.forEach((it, i) => {
      q.setFromEuler(e.set(...(it.r ?? [0, 0, 0])));
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(...it.p), q, new THREE.Vector3(...(it.s ?? [1, 1, 1]))));
      mesh.setColorAt(i, new THREE.Color(it.tint));
    });
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  });
  return group;
}

function mesh(shape: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(shape, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

/** Lettering cut out of a transparent sheet. */
export function lettering(lines: { text: string; font: string; size: number }[], color: string, height: number, wornAway = 0, glow?: string) {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!, pad = 46;
  const total = lines.reduce((n, l) => n + l.size * 1.05, 0);
  let width = 0;
  for (const l of lines) { g.font = `${l.size}px ${face(l.font)}`; width = Math.max(width, g.measureText(l.text).width); }
  canvas.width = Math.ceil(width + pad * 2);
  canvas.height = Math.ceil(total + pad * 2);
  g.textAlign = "center"; g.textBaseline = "middle";
  let y = pad;
  for (const l of lines) {
    g.font = `${l.size}px ${face(l.font)}`;
    y += l.size * 0.525;
    if (glow) {
      g.strokeStyle = glow; g.lineJoin = "round"; g.shadowColor = glow; g.shadowBlur = 34;
      g.lineWidth = 9; g.strokeText(l.text, canvas.width / 2, y); g.shadowBlur = 12;
      g.strokeStyle = color; g.lineWidth = 4; g.strokeText(l.text, canvas.width / 2, y);
    } else { g.fillStyle = color; g.fillText(l.text, canvas.width / 2, y); }
    y += l.size * 0.525;
  }
  if (wornAway) {
    g.globalCompositeOperation = "destination-out";
    const random = rng(7);
    for (let i = 0; i < canvas.width * canvas.height * 0.0024 * wornAway; i++) {
      g.globalAlpha = random() * 0.7;
      g.fillRect(random() * canvas.width, random() * canvas.height, 3 + random() * 26, 1 + random() * 2.4);
    }
  }
  const map = asTexture(canvas), scale = height / total;
  return { map, w: canvas.width * scale, h: canvas.height * scale };
}

function printed(l: ReturnType<typeof lettering>, x: number, y: number, z: number, glowing = false) {
  const material = glowing
    ? new THREE.MeshBasicMaterial({ map: l.map, transparent: true, depthWrite: false, toneMapped: false })
    : standard({ map: l.map, transparent: true, depthWrite: false, roughness: 0.9 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), material);
  m.position.set(x, y, z);
  m.receiveShadow = !glowing;
  return m;
}

const REACH = 9, TALL = 7; // how far each wall runs past the stacks

/** Lamps on brass arms, one over every second column. */
function gooseneck(x: number, y: number, metal: THREE.Material, bulb: THREE.Material) {
  const group = new THREE.Group();
  const arm = new THREE.CatmullRomCurve3([[0, 0.02, 0], [0, 0.12, 0.12], [0, 0.17, 0.3], [0, 0.11, 0.45], [0, 0.02, 0.49]].map((p) => new THREE.Vector3(...p)));
  group.add(mesh(new THREE.TubeGeometry(arm, 28, 0.013, 10), metal));
  group.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 28).rotateX(Math.PI / 2), metal, 0, 0.02, 0.012));
  const profile = [[0.024, 0.06], [0.034, 0.04], [0.05, 0.02], [0.13, -0.045], [0.175, -0.09], [0.18, -0.098]].map(([r, h]) => new THREE.Vector2(r, h));
  const shade = mesh(new THREE.LatheGeometry(profile, 40), metal, 0, 0, 0.49, false);
  group.add(shade, mesh(new THREE.SphereGeometry(0.052, 20, 14), bulb, 0, -0.06, 0.49, false));
  group.position.set(x, y, 0);
  return group;
}

const every = (from: number, to: number, step: number) => Array.from({ length: Math.max(1, Math.floor((to - from) / step + 1.001)) }, (_, i) => from + i * step);

const cabin: RoomStyle = {
  id: "cabin", name: "Cabin", landscapeRows: 2, portraitRows: 3,
  sign: { font: "Rokkitt", color: "#e9dcc0" },
  panels: [["#ffc98a", 9, -3, 4, 3, 3, 1.4], ["#ffb066", 3, 5, 1, 4, 1.5, 4], ["#35506b", 1.2, -5, -1, 4, 2, 4]],
  ambient: "#1d140d", key: { color: "#ffead2", power: 3.1, from: [-0.28, 1, 1.12] }, exposure: 1.02, dust: "#ffd9a0",
  build(layout) {
    const group = new THREE.Group(), random = rng(21);
    const top = layout.ledges[0] + 1.36;
    room.uMode.value = 0;
    room.uLamp.value.set(layout.pitch * 2, layout.left + layout.pitch * 0.5, top);
    room.uNeon.value.setRGB(0, 0, 0);

    const boards = [0, 1, 2, 3, 4].map((i) => {
      const w = wood(31 + i * 7, i % 2 ? "#b08a62" : "#9a7b5b", i % 2 ? "#4b3221" : "#443326", 0.65 + (i % 3) * 0.2);
      return standard({ ...w, bumpScale: 5, roughness: 0.86 });
    });
    const items: Parameters<typeof scatter>[2] = [];
    const H = 0.31, L = 2.7;
    for (let r = 0; r * H < TALL * 2; r++)
      for (let x = layout.left - REACH - random() * L; x < layout.right + REACH; x += L) {
        const v = 0.66 + random() * 0.42;
        items.push({
          p: [x + L / 2, r * H - TALL, -0.035 + random() * 0.018], r: [(random() - 0.5) * 0.02, 0, (random() - 0.5) * 0.003],
          s: [random() < 0.5 ? 1 : -1, 1, 1].map(Math.abs) as [number, number, number],
          tint: blend("#000000", random() < 0.3 ? "#e8d8c6" : "#ffffff", Math.min(1, v)),
        });
      }
    items.sort(() => random() - 0.5);
    group.add(scatter(new RoundedBoxGeometry(L - 0.012, H - 0.011, 0.07, 2, 0.008), boards, items));

    // Ledges cut from thicker timber, with the years painted on their fronts.
    const timber = wood(5, "#a06f3e", "#3a2113", 0.2);
    const ledge = standard({ ...timber, bumpScale: 4, roughness: 0.7 });
    const iron = standard({ color: "#1b1817", roughness: 0.55, metalness: 0.75 });
    const from = layout.left - 0.95, to = layout.right + 0.78;
    for (const y of layout.ledges) {
      const w = to - from;
      const shelf = mesh(new RoundedBoxGeometry(w, 0.055, 0.27, 3, 0.012), ledge, (from + to) / 2, y - 0.0275, 0.135);
      const lip = mesh(new RoundedBoxGeometry(w, 0.155, 0.045, 3, 0.012), ledge, (from + to) / 2, y - 0.042, 0.285);
      for (const m of [shelf, lip]) stretch(m.geometry, w / 2.6);
      group.add(shelf, lip);
      for (const x of every(from + 0.3, to - 0.3, layout.pitch * 2)) {
        group.add(mesh(new RoundedBoxGeometry(0.05, 0.34, 0.012, 1, 0.004), iron, x, y - 0.2, 0.012));
        const strut = mesh(new RoundedBoxGeometry(0.05, 0.3, 0.012, 1, 0.004), iron, x, y - 0.18, 0.13);
        strut.rotation.x = 0.85;
        group.add(strut);
      }
    }
    for (const p of layout.places)
      group.add(printed(lettering([{ text: String(p.year), font: "Rokkitt", size: 150 }], "#f0e2c4", 0.118, 0.5), p.x, p.y - 0.043, 0.3095));

    const brass = standard({ color: "#a8783a", metalness: 0.92, roughness: 0.32, side: THREE.DoubleSide });
    const bulb = new THREE.MeshBasicMaterial({ color: "#fff0cf", toneMapped: false });
    for (const x of every(room.uLamp.value.y, layout.right + layout.pitch * 1.6, layout.pitch * 2)) group.add(gooseneck(x, top, brass, bulb));
    return group;
  },
};

function stretch(geometry: THREE.BufferGeometry, x: number) {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * x);
}

const loft: RoomStyle = {
  id: "loft", name: "Loft", landscapeRows: 2, portraitRows: 3,
  sign: { font: "Barlow", color: "#2a2724" },
  panels: [["#fff2dc", 6, -4, 2, 4, 3, 4], ["#bcd4ea", 2, 4, 3, 4, 4, 2]],
  ambient: "#8b8f94", key: { color: "#fff1dc", power: 2.7, from: [-0.95, 0.85, 1.25] }, exposure: 0.92, dust: "#fff6df",
  build(layout) {
    const group = new THREE.Group(), random = rng(8);
    room.uMode.value = 1;
    room.uLamp.value.set(4.7, layout.right - 3.5, layout.ledges[0] + 0.72);
    room.uNeon.value.setRGB(0, 0, 0);

    // Whitewashed brick: paint worn thin over red clay.
    const bricks = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const s = surface(256, 96, (x, y) => {
        const u = x / 42, v = y / 42, worn = clamp((fbm(u * 1.5, v * 1.5, 60 + i, 4) - [0.9, 0.8, 0.72, 0.9, 0.78, 0.66, 0.9][i]) * 9, 0, 1), rough = fbm(u * 4, v * 4, 80 + i, 3);
        const paint = 214 + rough * 32, clay = [158 + rough * 40, 92 + rough * 40, 70 + rough * 30];
        return [paint + (clay[0] - paint) * worn, paint - 4 + (clay[1] - paint) * worn, paint - 13 + (clay[2] - paint) * worn, clamp(rough * 0.8 + (1 - worn) * 0.2, 0, 1)];
      });
      return standard({ ...s, bumpScale: 5, roughness: 0.93 });
    });
    const items: Parameters<typeof scatter>[2] = [], W = 0.37, H = 0.125;
    for (let r = 0; r * H < TALL * 2; r++)
      for (let x = layout.left - REACH - (r % 2) * W * 0.5; x < layout.right + REACH; x += W)
        items.push({
          p: [x + (random() - 0.5) * 0.008, r * H - TALL, -0.045 + random() * 0.016],
          r: [(random() - 0.5) * 0.03, (random() - 0.5) * 0.02, (random() - 0.5) * 0.012],
          tint: blend("#d9d2c6", "#ffffff", random()),
        });
    items.sort(() => random() - 0.5);
    group.add(scatter(new RoundedBoxGeometry(W - 0.016, H - 0.016, 0.08, 1, 0.012), bricks, items));
    const mortar = standard({ color: "#c9c2b5", roughness: 1 });
    group.add(mesh(new THREE.PlaneGeometry(layout.right - layout.left + REACH * 2, TALL * 2), mortar, (layout.left + layout.right) / 2, 0, -0.03, false));

    // Folded steel ledges, with a paper tag clipped under every stack.
    const steel = standard({ color: "#1d1e20", roughness: 0.42, metalness: 0.6 });
    const from = layout.left - 0.8, to = layout.right + 0.8;
    for (const y of layout.ledges) {
      group.add(mesh(new RoundedBoxGeometry(to - from, 0.016, 0.27, 1, 0.004), steel, (from + to) / 2, y - 0.008, 0.135));
      group.add(mesh(new RoundedBoxGeometry(to - from, 0.05, 0.014, 1, 0.004), steel, (from + to) / 2, y + 0.01, 0.268));
    }
    const card = standard({ color: "#efe3c8", roughness: 0.95 });
    for (const p of layout.places) {
      const tag = new THREE.Group();
      tag.add(mesh(new RoundedBoxGeometry(0.3, 0.15, 0.006, 1, 0.002), card, 0, -0.095, 0));
      tag.add(printed(lettering([{ text: String(p.year), font: "Barlow", size: 160 }], "#25211d", 0.118), 0, -0.1, 0.0045));
      tag.add(mesh(new RoundedBoxGeometry(0.07, 0.045, 0.02, 1, 0.004), steel, 0, -0.022, 0.003));
      tag.position.set(p.x, p.y - 0.006, 0.282);
      tag.rotation.z = (random() - 0.5) * 0.06;
      group.add(tag);
    }
    return group;
  },
};

const bar: RoomStyle = {
  id: "bar", name: "Late bar", landscapeRows: 1, portraitRows: 2,
  sign: { font: "Limelight", color: "#f1d9a4" },
  panels: [["#ffd19a", 14, -2, 5, 3, 1.2, 1.2], ["#ffd19a", 14, 3, 5, 3, 1.2, 1.2], ["#ff4f86", 7, -5, 0, 3, 0.5, 3], ["#ff8d4f", 5, 5, -1, 3, 0.7, 3], ["#2f7f86", 2, 0, -4, 4, 6, 1.4]],
  ambient: "#0b0d10", key: { color: "#ffdcb4", power: 2.9, from: [-0.2, 1.1, 1] }, exposure: 1.05, dust: "#ffc9a0",
  build(layout) {
    const group = new THREE.Group(), random = rng(5);
    const top = layout.ledges[0] + 1.62, signs = layout.ledges.map((y) => y + 1.2);
    room.uMode.value = 2;
    room.uLamp.value.set(layout.pitch, layout.left, top);
    room.uNeon.value.set("#ff2f62");
    room.uSigns.value.set(layout.pitch, layout.left, layout.columns - 1, 0);
    room.uSignRows.value.set(signs[0] ?? -99, signs[1] ?? -99, signs[2] ?? -99, signs[3] ?? -99);

    // Hand-cut glazed tiles, none of them quite flat.
    const glaze = [0, 1, 2].map((i) => {
      const s = surface(96, 96, (x, y) => {
        const n = fbm(x / 26, y / 26, 90 + i, 3), e = Math.min(x, y, 95 - x, 95 - y) / 14, v = 170 + n * 85, k = e < 1 ? 0.6 + e * 0.4 : 1;
        return [v * k, v * k, v * k, clamp(n * 0.7 + Math.min(e, 1) * 0.3, 0, 1)];
      });
      return lit(new THREE.MeshPhysicalMaterial({ ...s, bumpScale: 2.2, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12 }));
    });
    const items: Parameters<typeof scatter>[2] = [], S = 0.2, tints = ["#1d7472", "#23857a", "#1a6270", "#2f9484", "#1b6d68", "#3a8a92"];
    for (let r = 0; r * S < TALL * 2; r++)
      for (let x = layout.left - REACH; x < layout.right + REACH; x += S)
        items.push({
          p: [x, r * S - TALL, -0.02], r: [(random() - 0.5) * 0.055, (random() - 0.5) * 0.055, (random() - 0.5) * 0.012],
          tint: blend(tints[Math.floor(random() * tints.length)], "#0a3b40", random() * 0.6),
        });
    group.add(scatter(new RoundedBoxGeometry(S - 0.009, S - 0.009, 0.03, 1, 0.006), glaze, items));
    group.add(mesh(new THREE.PlaneGeometry(layout.right - layout.left + REACH * 2, TALL * 2), standard({ color: "#0a1414", roughness: 1 }), (layout.left + layout.right) / 2, 0, -0.03, false));

    // A dark walnut counter edge with a brass rail.
    const walnut = standard({ ...wood(77, "#6e4128", "#1f0f09", 0), bumpScale: 1.5, roughness: 0.35 });
    const brass = standard({ color: "#c08b45", metalness: 1, roughness: 0.22, side: THREE.DoubleSide });
    const from = layout.left - 0.85, to = layout.right + 0.85, mid = (from + to) / 2;
    for (const y of layout.ledges) {
      const shelf = mesh(new RoundedBoxGeometry(to - from, 0.075, 0.3, 3, 0.02), walnut, mid, y - 0.0375, 0.15);
      stretch(shelf.geometry, (to - from) / 2.6);
      group.add(shelf, mesh(new THREE.CylinderGeometry(0.014, 0.014, to - from, 16).rotateZ(Math.PI / 2), brass, mid, y + 0.055, 0.285));
      for (const x of every(from + 0.14, to, layout.pitch))
        group.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10), brass, x, y + 0.025, 0.285), mesh(new THREE.SphereGeometry(0.02, 14, 10), brass, x, y + 0.055, 0.285));
    }
    layout.places.forEach((p) => {
      const l = lettering([{ text: String(p.year), font: "Rokkitt", size: 190 }], "#ffe3e6", 0.2, 0, "#ff3d6e");
      group.add(printed(l, p.x, p.y + 1.2, 0.045, true));
    });
    const bulb = new THREE.MeshBasicMaterial({ color: "#ffe9c4", toneMapped: false });
    for (const x of every(layout.left, layout.right + 0.1, layout.pitch)) group.add(gooseneck(x, top, brass, bulb));
    return group;
  },
};

export const styles: RoomStyle[] = [cabin, loft, bar];

/** The owner's name, painted straight on the wall beside the newest stack. */
export function ownerSign(style: RoomStyle, lines: [string, string, string], x: number, y: number) {
  const f = style.sign.font;
  const l = lettering([{ text: lines[0], font: f, size: 150 }, { text: lines[1], font: f, size: 150 }, { text: lines[2], font: f, size: 74 }], style.sign.color, 0.52, style.id === "bar" ? 0.15 : 0.7);
  const k = Math.min(1, 1.25 / l.w);
  l.w *= k; l.h *= k;
  return printed(l, x, y, 0.022);
}

export function disposeRoom(group: THREE.Object3D) {
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) o.dispose();
    o.geometry.dispose();
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) { m.map?.dispose(); m.bumpMap?.dispose(); m.dispose(); }
  });
}
