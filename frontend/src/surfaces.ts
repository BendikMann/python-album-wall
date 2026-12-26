import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { lit, type Part } from "./light";
import { blend, clamp, fbm, noise, parseColor, rng } from "./noise";
import { asTexture } from "./sleeve";

/** What rooms are made of. Everything painted here is kept, so changing a wall doesn't paint its room again. */

/** Something that is made in steps. A step can also hand out something to wait for, which is skipped when there is no time. */
export type Steps<T> = Generator<void | (() => Promise<unknown>), T>;

const kept = new Map<string, unknown>();
/** Makes something in steps, and only once. */
export function* keepSlowly<T>(name: string, make: () => Steps<T>): Steps<T> {
  if (!kept.has(name)) { const made = yield* make(); if (!kept.has(name)) kept.set(name, made); }
  return kept.get(name) as T;
}
/** Goes through all steps now, for whoever can't wait. */
export function atOnce<T>(steps: Steps<T>): T {
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}
/** Goes through the steps while nobody notices: `quiet` waits for the next good moment, or says that they are no longer needed. */
export async function bitByBit<T>(steps: Steps<T>, quiet: () => Promise<boolean>): Promise<T | undefined> {
  while (await quiet()) {
    const until = performance.now() + 3;
    do {
      const { done, value } = steps.next();
      if (done) return value;
      if (value) { await value(); break; }
    } while (performance.now() < until);
  }
}
/** A canvas that is painted in steps. It is painted without the graphics card, which would have to stop for every step. */
export const stepwise = (canvas: HTMLCanvasElement) => canvas.getContext("2d", { willReadFrequently: true })!;
/** What is painted on a canvas often only waits in a list. This does the work now, rather than all of it at the end. */
export const settle = (g: CanvasRenderingContext2D) => { g.getImageData(0, 0, 1, 1); };
export type Maps = Pick<THREE.MeshStandardMaterialParameters, "map" | "bumpMap" | "normalMap">;

/** Paints a color map and a height map together, pixel by pixel. */
function* surface(w: number, h: number, at: (x: number, y: number) => [r: number, g: number, b: number, height: number]): Steps<Maps> {
  const make = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const color = make(), bump = make();
  const cg = color.getContext("2d")!, bg = bump.getContext("2d")!;
  const ci = cg.createImageData(w, h), bi = bg.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    if (y % 4 === 3) yield;
    for (let x = 0; x < w; x++) {
      const [r, g, b, z] = at(x, y), i = (y * w + x) * 4;
      ci.data[i] = r; ci.data[i + 1] = g; ci.data[i + 2] = b;
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = z * 255;
      ci.data[i + 3] = bi.data[i + 3] = 255;
    }
  }
  cg.putImageData(ci, 0, 0);
  bg.putImageData(bi, 0, 0);
  const map = asTexture(color), bumpMap = new THREE.CanvasTexture(bump);
  for (const t of [map, bumpMap]) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  return { map, bumpMap };
}

export const wood = (seed: number, light: string, dark: string, grey: number) => keepSlowly(`wood ${seed}`, function* () {
  const a = parseColor(light), b = parseColor(dark), random = rng(seed);
  const knots = Array.from({ length: 1 + Math.floor(random() * 3) }, () => [random() * 9, 0.2 + random() * 0.6, 0.5 + random()]);
  return yield* surface(1024, 160, (px, py) => {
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
});

interface Piece { x: number; y: number; z: number; r: [number, number, number]; tint: string }

/** How much of a wall is made before it repeats, in sleeves. */
const TILE = 8;

/**
 * Lays many real pieces, such as planks or tiles, side by side and photographs them once: one picture for their
 * color and one for their shape. The wall is then a single flat sheet that still catches the light like all of them.
 */
function* photograph(renderer: THREE.WebGLRenderer, shape: THREE.BufferGeometry, faces: (Maps & { bumpScale: number })[], pieces: Piece[], gap: string): Steps<Maps> {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, TILE, TILE, 0, -2, 2);
  scene.background = new THREE.Color(gap);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const all = pieces.flatMap((p, i) => [-TILE, 0, TILE].map((dx) => ({ ...p, x: p.x + dx, k: i % faces.length })));
  const color = faces.map((f) => new THREE.MeshBasicMaterial({ map: f.map }));
  const relief = faces.map((f) => new THREE.MeshNormalMaterial({ bumpMap: f.bumpMap, bumpScale: f.bumpScale }));
  const meshes: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>[] = [];
  for (const k of faces.keys()) {
    const mine = all.filter((p) => p.k === k), mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> = new THREE.InstancedMesh(shape, color[k], mine.length);
    for (const [i, p] of mine.entries()) {
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(e.set(...p.r)), one));
      mesh.setColorAt(i, new THREE.Color(p.tint));
      if (i % 50 === 49) yield;
    }
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes.push(mesh);
  }
  const page = new THREE.Mesh(new THREE.PlaneGeometry(TILE, TILE), new THREE.MeshBasicMaterial());
  page.position.set(TILE / 2, TILE / 2, 0);
  page.updateMatrixWorld();
  const shoot = (srgb: boolean) => {
    const size = Math.min(2048, renderer.capabilities.maxTextureSize);
    const target = new THREE.WebGLRenderTarget(size, size, { samples: 4, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    // Smooth edges take several times the memory while drawing, so only a plain copy is kept.
    const copy = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    copy.texture.wrapS = copy.texture.wrapT = THREE.RepeatWrapping;
    copy.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    page.material.map = target.texture;
    renderer.setRenderTarget(copy);
    renderer.render(page, camera);
    renderer.setRenderTarget(before);
    target.dispose();
    return copy.texture;
  };
  yield;
  for (const { map, bumpMap } of faces) for (const picture of [map, bumpMap]) if (picture) { renderer.initTexture(picture); yield; }
  const map = shoot(true);
  yield;
  meshes.forEach((mesh, k) => { mesh.material = relief[k]; mesh.instanceColor = null; });
  scene.background = new THREE.Color().setRGB(0.5, 0.5, 1, THREE.LinearSRGBColorSpace);
  const normalMap = shoot(false);
  for (const mesh of meshes) mesh.dispose();
  // The materials are not disposed of: their shaders would go as well, and have to be made again for the next wall.
  page.geometry.dispose();
  shape.dispose();
  return { map, normalMap };
}

const turn = (random: () => number, x: number, y: number, z: number): [number, number, number] => [(random() - 0.5) * x, (random() - 0.5) * y, (random() - 0.5) * z];

/** The boards that planks are cut from. */
const plankFaces = [0, 1, 2, 3, 4].map((i) => () => wood(31 + i * 7, i % 2 ? "#b08a62" : "#9a7b5b", i % 2 ? "#4b3221" : "#443326", 0.65 + (i % 3) * 0.2));

export const planks = (renderer: THREE.WebGLRenderer) => keepSlowly("planks", function* () {
  const random = rng(21), L = TILE / 3, H = TILE / 26, pieces: Piece[] = [];
  const boards = [];
  for (const face of plankFaces) boards.push({ ...(yield* face()), bumpScale: 5 });
  for (let r = 0; r < 26; r++)
    for (let i = 0, from = random() * L; i < 3; i++)
      pieces.push({ x: from + i * L, y: (r + 0.5) * H, z: random() * 0.018, r: turn(random, 0.02, 0, 0.003), tint: blend("#000000", random() < 0.3 ? "#e8d8c6" : "#ffffff", Math.min(1, 0.66 + random() * 0.42)) });
  pieces.sort(() => random() - 0.5);
  return yield* photograph(renderer, new RoundedBoxGeometry(L - 0.012, H - 0.011, 0.07, 2, 0.008), boards, pieces, "#080503");
});

/** Whitewashed brick: paint worn thin over red clay. */
const brickFaces = [0.9, 0.8, 0.72, 0.9, 0.78, 0.66, 0.9].map((whole, i) => () => keepSlowly(`brick ${i}`, () => surface(256, 96, (x, y) => {
  const u = x / 42, v = y / 42, worn = clamp((fbm(u * 1.5, v * 1.5, 60 + i, 4) - whole) * 9, 0, 1), rough = fbm(u * 4, v * 4, 80 + i, 3);
  const paint = 214 + rough * 32, clay = [158 + rough * 40, 92 + rough * 40, 70 + rough * 30];
  return [paint + (clay[0] - paint) * worn, paint - 4 + (clay[1] - paint) * worn, paint - 13 + (clay[2] - paint) * worn, clamp(rough * 0.8 + (1 - worn) * 0.2, 0, 1)];
})));

export const bricks = (renderer: THREE.WebGLRenderer) => keepSlowly("bricks", function* () {
  const random = rng(8), W = TILE / 22, H = TILE / 64, pieces: Piece[] = [];
  const faces = [];
  for (const face of brickFaces) faces.push({ ...(yield* face()), bumpScale: 5 });
  for (let r = 0; r < 64; r++)
    for (let i = 0; i < 22; i++)
      pieces.push({ x: (i + (r % 2) * 0.5) * W + (random() - 0.5) * 0.008, y: (r + 0.5) * H, z: random() * 0.016, r: turn(random, 0.03, 0.02, 0.012), tint: blend("#d9d2c6", "#ffffff", random()) });
  pieces.sort(() => random() - 0.5);
  return yield* photograph(renderer, new RoundedBoxGeometry(W - 0.016, H - 0.016, 0.08, 1, 0.012), faces, pieces, "#a39c8f");
});

/** Hand-cut glazed tiles, none of them quite flat. */
export const tiles = (renderer: THREE.WebGLRenderer) => keepSlowly("tiles", function* () {
  const random = rng(5), S = TILE / 40, tints = ["#1d7472", "#23857a", "#1a6270", "#2f9484", "#1b6d68", "#3a8a92"], pieces: Piece[] = [];
  const glaze = [];
  for (const i of [0, 1, 2]) glaze.push({ bumpScale: 2.2, ...(yield* surface(96, 96, (x, y) => {
    const n = fbm(x / 26, y / 26, 90 + i, 3), e = Math.min(x, y, 95 - x, 95 - y) / 14, v = 170 + n * 85, k = e < 1 ? 0.6 + e * 0.4 : 1;
    return [v * k, v * k, v * k, clamp(n * 0.7 + Math.min(e, 1) * 0.3, 0, 1)];
  })) });
  for (let r = 0; r < 40; r++)
    for (let i = 0; i < 40; i++)
      pieces.push({ x: (i + 0.5) * S, y: (r + 0.5) * S, z: 0, r: turn(random, 0.11, 0.11, 0.012), tint: blend(tints[Math.floor(random() * tints.length)], "#0a3b40", random() * 0.6) });
  pieces.sort(() => random() - 0.5);
  return yield* photograph(renderer, new RoundedBoxGeometry(S - 0.009, S - 0.009, 0.03, 1, 0.006), glaze, pieces, "#0a1414");
});

/** A picture painted once with a canvas, such as a rug. */
export const painted = (name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, random: () => number) => void) =>
  atOnce(paintedSlowly(name, w, h, function* (g, random) { paint(g, random); }));
/** The same for a picture that takes a while. */
export const paintedSlowly = (name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, random: () => number) => Steps<void>) => keepSlowly(name, function* () {
  const canvas = document.createElement("canvas"), g = stepwise(canvas);
  canvas.width = w; canvas.height = h;
  for (const _ of paint(g, rng(name.length * 7 + w))) { settle(g); yield; }
  const map = asTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
});

/** Everything has a picture, if only a white one, so that all materials share a few shaders that are ready before they are needed. */
export const white = () => painted("white", 4, 4, (g) => { g.fillStyle = "#fff"; g.fillRect(0, 0, 4, 4); });

export const standard = (o: THREE.MeshStandardMaterialParameters, part: Part = "wall") =>
  lit(new THREE.MeshStandardMaterial({ map: white(), ...o }), part);

type Triple = [number, number, number];
export interface Place { at?: Triple; turn?: Triple; size?: Triple }

/** Builds things from many simple shapes, and joins all that share a material into one object, which is far quicker to draw. */
export class Kit {
  private parts: { material: THREE.Material; shape: Shape; to: THREE.Matrix4 }[] = [];
  private within = new THREE.Matrix4();

  /** A shape that takes a while to make can be a function, which is called when its turn comes. */
  add(material: THREE.Material, shape: Shape, { at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] }: Place = {}) {
    this.parts.push({ material, shape, to: this.within.clone().multiply(matrix(at, turn, size)) });
    return this;
  }
  box(material: THREE.Material, w: number, h: number, d: number, place?: Place, round = 0.01) {
    return this.add(material, () => (round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d)), place);
  }
  /** Adds a whole piece of furniture somewhere. */
  put(place: Place, build: (kit: Kit) => void) {
    const before = this.within;
    this.within = before.clone().multiply(matrix(place.at, place.turn, place.size));
    build(this);
    this.within = before;
    return this;
  }
  *done(cast = true): Steps<THREE.Group> {
    const group = new THREE.Group(), joined = new Map<THREE.Material, { shape: THREE.BufferGeometry; to: THREE.Matrix4 }[]>();
    for (const { material, shape, to } of this.parts) {
      if (!joined.has(material)) joined.set(material, []);
      joined.get(material)!.push({ shape: typeof shape === "function" ? shape() : shape, to });
      yield;
    }
    for (const [material, parts] of joined) {
      const total = parts.reduce((n, { shape }) => n + corners(shape), 0), all = new THREE.BufferGeometry();
      const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), uv = new Float32Array(total * 2), v = new THREE.Vector3(), turned = new THREE.Matrix3();
      all.boundingBox = new THREE.Box3();
      let n = 0;
      for (const { shape, to } of parts) {
        const { position: p, normal: q, uv: t } = shape.attributes;
        turned.getNormalMatrix(to);
        for (let i = 0; i < corners(shape); i++, n++) {
          const from = shape.index ? shape.index.getX(i) : i;
          all.boundingBox.expandByPoint(v.fromBufferAttribute(p, from).applyMatrix4(to));
          v.toArray(position, n * 3);
          v.fromBufferAttribute(q, from).applyNormalMatrix(turned).toArray(normal, n * 3);
          uv[n * 2] = t.getX(from); uv[n * 2 + 1] = t.getY(from);
          if (n % 500 === 499) yield;
        }
        shape.dispose();
      }
      all.setAttribute("position", new THREE.BufferAttribute(position, 3));
      all.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
      all.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      all.boundingSphere = all.boundingBox.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(all, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      group.add(mesh);
      yield;
    }
    return group;
  }
}
type Shape = THREE.BufferGeometry | (() => THREE.BufferGeometry);
const corners = (shape: THREE.BufferGeometry) => shape.index?.count ?? shape.attributes.position.count;
const matrix = (at: Triple = [0, 0, 0], turn: Triple = [0, 0, 0], size: Triple = [1, 1, 1]) =>
  new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size));

/** Repeats a texture along x, for long boards. */
export function stretch<T extends THREE.BufferGeometry>(geometry: T, x: number, y = 1) {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y);
  return geometry;
}

/** A flat sheet of planks, bricks or tiles at their true size. */
export const sheet = (w: number, h: number) => stretch(new THREE.PlaneGeometry(w, h), w / TILE, h / TILE);

export function disposeRoom(group: THREE.Object3D) {
  const lasting = new Set<unknown>([...kept.values()].flatMap((v) => (v instanceof THREE.Texture ? [v] : Object.values(v as Maps))));
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) o.dispose();
    o.geometry.dispose();
    (o.userData.glow as THREE.Texture | undefined)?.dispose();
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      if (!lasting.has(m.map)) m.map?.dispose();
      m.dispose();
    }
  });
}

/** All pictures that a room shows. */
export function texturesIn(group: THREE.Object3D) {
  const found = new Set<THREE.Texture>();
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) for (const t of [m.map, m.bumpMap, m.normalMap]) if (t && !t.isRenderTargetTexture) found.add(t);
    if (o.userData.glow) found.add(o.userData.glow);
  });
  return found;
}
