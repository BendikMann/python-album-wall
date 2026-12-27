import * as THREE from "three";
import type { Part } from "./art";
import { pen, type Sheet } from "./canvas";
import type { Album } from "./data";
import { lit } from "./light";
import { blend, clamp, hash, rng } from "./noise";
import { print, printStrips } from "./printing";
import { atOnce, keepSlowly, settle, white } from "./surfaces";

/** One album as an object: cover, fold, paper sleeves and records. Sizes are in sleeves (1 = 12 inches). */

const T = 0.009; // thickness of each half
const boxGroups = (g: THREE.BoxGeometry) => {
  // Three materials: edges, front (+z) and back (-z).
  g.clearGroups();
  g.addGroup(0, 24, 0);
  g.addGroup(24, 6, 1);
  g.addGroup(30, 6, 2);
  return g;
};
/** On the wall a sleeve is a single piece, and its cover folds round the edges as print does. */
const closedShape = (() => {
  const g = new THREE.BoxGeometry(1, 1, T * 2), at = g.getAttribute("position"), uv = g.getAttribute("uv");
  g.clearGroups();
  for (let i = 0; i < uv.count; i++) uv.setXY(i, clamp(at.getX(i) + 0.5, 0.004, 0.996), clamp(at.getY(i) + 0.5, 0.004, 0.996));
  return g;
})();
const halfShape = boxGroups(new THREE.BoxGeometry(1, 1, T));
const paperShape = boxGroups(new THREE.BoxGeometry(0.965, 0.965, T * 0.6));
const vinylShape = new THREE.CylinderGeometry(0.476, 0.476, T * 0.32, 96, 1).rotateX(Math.PI / 2);
const labelShape = new THREE.CircleGeometry(0.16, 48);
const shineShape = new THREE.RingGeometry(0.165, 0.472, 96);
const holeShape = new THREE.CircleGeometry(0.012, 16);

const damp = (from: number, to: number, speed: number, dt: number) => THREE.MathUtils.damp(from, to, speed, dt);

let renderer: THREE.WebGLRenderer | undefined, maxAnisotropy = 4;
export function printFor(r: THREE.WebGLRenderer) {
  renderer = r;
  maxAnisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
}
/** How large the parts of a held album are printed. Larger than the screen can show would only take time. */
let closeUp = 1200;
export const setCloseUp = (pixels: number) => (closeUp = Math.round(clamp(pixels, 720, 1200)));

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Sends a texture to the graphics card now, rather than in the middle of the first picture that shows it. */
export async function upload(texture: THREE.Texture) {
  await pause(16);
  renderer?.initTexture(texture);
  return texture;
}

/** Sends a large print to the graphics card strip by strip, one in each frame. */
async function uploadStrips(prints: Sheet[] | ImageBitmap[], size: number) {
  if (!renderer || prints.length < 2) return upload(asTexture(prints[0]));
  const whole = new THREE.Texture({ width: size, height: size } as unknown as HTMLImageElement);
  whole.colorSpace = THREE.SRGBColorSpace;
  whole.anisotropy = maxAnisotropy;
  whole.flipY = false;
  whole.source.dataReady = false; // only makes room for it
  whole.needsUpdate = true;
  await pause(16);
  renderer.initTexture(whole);
  whole.generateMipmaps = false;
  let bottom = size;
  for (const [i, print] of prints.entries()) {
    await pause(16);
    const strip = asTexture(print);
    strip.generateMipmaps = false;
    whole.generateMipmaps = i === prints.length - 1; // the smaller versions are made from the finished one
    renderer.copyTextureToTexture(strip, whole, null, new THREE.Vector2(0, (bottom -= print.height)));
    strip.dispose();
  }
  return whole;
}

/** The same for a picture that things use already. `pause` waits for the next frame, and each time a strip this tall is sent. */
export async function uploadSlowly(texture: THREE.Texture, pause: () => Promise<unknown>, TALL = 256) {
  const { image } = texture as THREE.CanvasTexture, { source } = texture;
  if (!renderer || (renderer.properties.get(texture) as { __version?: number }).__version === texture.version) return;
  await pause();
  if (!(image instanceof HTMLCanvasElement) || image.height <= TALL) return renderer.initTexture(texture);
  const mipmaps = texture.generateMipmaps;
  source.dataReady = false; // only makes room for it, and for its smaller versions
  renderer.initTexture(texture);
  for (let y = 0; y < image.height; y += TALL) {
    await pause();
    const canvas = document.createElement("canvas"), strip = new THREE.CanvasTexture(canvas);
    canvas.width = image.width; canvas.height = Math.min(TALL, image.height - y);
    pen(canvas).drawImage(image, 0, -y);
    strip.colorSpace = texture.colorSpace;
    strip.generateMipmaps = false;
    texture.generateMipmaps = mipmaps && y + TALL >= image.height;
    renderer.copyTextureToTexture(strip, texture, null, new THREE.Vector2(0, texture.flipY ? image.height - y - canvas.height : y));
    strip.dispose();
  }
  texture.generateMipmaps = mipmaps;
  source.dataReady = true;
}

export function asTexture(canvas: Sheet | ImageBitmap) {
  const texture = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  if (typeof ImageBitmap !== "undefined" && canvas instanceof ImageBitmap) {
    texture.flipY = false; // it was printed upside down
    texture.addEventListener("dispose", () => canvas.close());
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

const grooves = () => keepSlowly("grooves", function* () {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const g = pen(canvas), random = rng(12);
  g.fillStyle = "#808080"; g.fillRect(0, 0, 1024, 1024);
  for (let r = 180, n = 1; r < 506; r += 1.6, n++) {
    const v = 95 + random() * 75;
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1;
    g.beginPath(); g.arc(512, 512, r, 0, 7); g.stroke();
    if (n % 12 === 0) { settle(g); yield; }
  }
  for (const r of [184, 262, 331, 398, 452]) { g.strokeStyle = "#c8c8c8"; g.lineWidth = 4; g.beginPath(); g.arc(512, 512, r, 0, 7); g.stroke(); }
  settle(g);
  return new THREE.CanvasTexture(canvas);
});

let sheenMap: THREE.CanvasTexture | undefined;
function sheen() {
  if (sheenMap) return sheenMap;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const g = pen(canvas), fan = g.createConicGradient(0.5, 256, 256);
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2, v = Math.max(0, Math.cos(a * 2)) ** 7 * 0.42 + Math.max(0, Math.cos(a * 2 + 1)) ** 24 * 0.16;
    fan.addColorStop(i / 48, `rgba(255, 236, 210, ${v.toFixed(3)})`);
  }
  g.fillStyle = fan;
  g.fillRect(0, 0, 512, 512);
  return (sheenMap = asTexture(canvas));
}

const plain = (color: string, roughness: number) => lit(new THREE.MeshStandardMaterial({ map: white(), color, roughness }), "sleeve");
const plastic = (color: string) =>
  lit(new THREE.MeshStandardMaterial({ map: white(), color, roughness: 0.95, envMapIntensity: 0.15, bumpMap: atOnce(grooves()), bumpScale: 0.3 }), "sleeve");
const shining = () => new THREE.MeshBasicMaterial({ map: sheen(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

/** One of each thing that a held album is made of, so that everything is ready before the first one is taken down. */
export function* rehearsal() {
  const map = yield* grooves();
  const group = new THREE.Group();
  for (const [shape, material] of [[labelShape, plain("#fff", 0.6)], [vinylShape, plastic("#151313")], [shineShape, shining()]] as const) group.add(new THREE.Mesh(shape, material));
  return { group, textures: [map, sheen(), white()] };
}

interface Record3D { root: THREE.Group; paper: THREE.Mesh; vinyl: THREE.Group; shine: THREE.Group; index: number }

export class Sleeve {
  readonly root = new THREE.Group();
  /** Where the sleeve is heading. It gets there with some weight. */
  readonly goal = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  readonly jitter: number;
  open = false;
  pulled = false;
  ready = false;
  speed = 7;
  private fold = 0;
  private pull = 0;
  private spin = 0;
  private closed: THREE.Mesh;
  private detail?: { hinge: THREE.Group; records: Record3D[] };
  private edge: THREE.MeshStandardMaterial;
  private front: THREE.MeshStandardMaterial;
  private back: THREE.MeshStandardMaterial;
  private made: Promise<void> | undefined;
  /** The print for the wall, while a finer one takes its place. */
  private spare: THREE.Texture | undefined;

  constructor(public album: Album, public place: number) {
    this.jitter = rng(hash(album.title + album.id))() * 2 - 1;
    const ground = album.palette.background;
    this.edge = plain(blend(ground, "#d8c7a4", 0.45), 0.9);
    this.front = plain(ground, 0.5 + Math.abs(this.jitter) * 0.25);
    this.back = this.edge;
    this.closed = new THREE.Mesh(closedShape, this.front);
    this.closed.castShadow = this.closed.receiveShadow = true;
    this.front3D.position.z = T;
    this.root.add(this.closed, this.front3D);
    this.root.userData.sleeve = this;
  }

  /** Paints the front at the size the wall needs. */
  async printFront(size: number) {
    this.wear(await upload(asTexture(await this.print(size))));
    this.ready = true;
  }
  private wear(map: THREE.Texture) {
    this.spare?.dispose();
    this.spare = undefined;
    if (this.front.map !== white()) this.front.map?.dispose();
    this.front.map = map;
    this.front.color.set("#ffffff");
  }

  print(size: number) { return print(this.album, "front", size, 0, true); }

  /** Shows another print of the front, and hands back the one that was there. */
  swapFront(map: THREE.Texture | null) {
    const before = this.front.map;
    this.front.map = map;
    return before;
  }

  /** Papers stuck to the front. They stay on it when it folds open. */
  stuck: THREE.Object3D | undefined;
  /** The surface of the front, with the middle of the cover at its own. */
  readonly front3D = new THREE.Group();

  /** Sticks papers to the front, instead of the ones that were there. Their materials are shared, so only the shapes go. */
  stick(papers?: THREE.Object3D) {
    this.stuck?.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.stuck?.removeFromParent();
    this.stuck = papers;
    if (papers) this.front3D.add(papers);
    this.root.matrixWorldAutoUpdate = true; // even if it was at rest
  }

  get inHand() { return !!this.detail; }
  private get settled() {
    return this.root.position.distanceToSquared(this.goal.position) < 0.0004 && Math.abs(this.root.quaternion.dot(this.goal.quaternion)) > 0.99999
      && Math.abs(this.fold - +this.open) < 0.01 && Math.abs(this.pull - +this.pulled) < 0.01;
  }

  /** Makes the parts that only matter up close. They are thrown away again when it goes back. */
  pickUp() {
    if (this.detail) return;
    const { album } = this;
    const blank = (color: string, roughness = 0.62) => plain(color, roughness);
    this.back = blank(album.palette.background);
    const half = (outer: THREE.Material, inner: THREE.Material, isFront: boolean) => {
      const mesh = new THREE.Mesh(halfShape, isFront ? [this.edge, outer, inner] : [this.edge, inner, outer]);
      return mesh;
    };
    const left = album.gatefold ? blank(album.palette.accent) : this.edge;
    const right = album.gatefold ? blank(album.palette.accent) : this.edge;

    const behind = half(this.back, right, false);
    behind.position.z = -T / 2;
    const hinge = new THREE.Group();
    hinge.position.x = -0.5;
    const cover = half(this.front, left, true);
    cover.position.set(0.5, 0, T / 2);
    hinge.add(cover);
    this.front3D.position.z = T / 2;
    cover.add(this.front3D);

    const records = album.discs.slice(0, album.gatefold ? 2 : 1).map((_, index) => {
      const root = new THREE.Group();
      const print = blank(blend(album.palette.accent, "#f3ead8", 0.2), 0.85);
      const paper = new THREE.Mesh(paperShape, [this.edge, print, print]);
      const color = album.paint?.vinyl ?? "#151313";
      const vinyl = new THREE.Group();
      const body = new THREE.Mesh(vinylShape, plastic(color));
      vinyl.add(body);
      const label = blank(album.palette.accent, 0.8);
      for (const s of [1, -1]) {
        const face = new THREE.Mesh(labelShape, label);
        face.position.z = s * T * 0.2;
        const hole = new THREE.Mesh(holeShape, blank("#1a1512"));
        hole.position.z = s * T * 0.24;
        if (s < 0) face.rotation.y = hole.rotation.y = Math.PI;
        vinyl.add(face, hole);
      }
      // Light catches the grooves in two fans that stay put while the record turns.
      const shine = new THREE.Group();
      for (const s of [1, -1]) {
        const fan = new THREE.Mesh(shineShape, shining());
        fan.position.z = s * T * 0.18;
        if (s < 0) fan.rotation.y = Math.PI;
        shine.add(fan);
      }
      root.add(paper, vinyl, shine);
      root.position.z = index ? T / 2 : -T / 2;
      if (index) { root.position.x = 0.5; hinge.add(root); } else this.root.add(root);
      return { root, paper, vinyl, shine, index, print, label };
    });
    this.closed.visible = false;
    this.root.add(behind, hinge);
    const detail = (this.detail = { hinge, records });

    const add = async (part: Part, size: number, use: (map: THREE.Texture) => void, disc = 0) => {
      if (this.detail !== detail) return;
      // Reading a drawing takes the page a moment, so that waits until nothing moves.
      const picture = part === "sleeve" ? album.discs[disc]?.sleeve : part === "label" ? null : album.art[part];
      for (let i = 0; picture?.source === "designed" && !this.settled && i < 30; i++) await pause(50);
      const map = await uploadStrips(await printStrips(album, part, size, disc, true, size > 640 ? 4 : 1), size);
      if (this.detail !== detail) return map.dispose();
      use(map);
      // Leave some time between parts, so that a turn or a fold stays smooth.
      await pause(60);
    };
    const on = (material: THREE.MeshStandardMaterial) => (map: THREE.Texture) => { material.map = map; material.color.set("#ffffff"); };
    this.made = (async () => {
      await pause(420); // while it is on its way to the viewer
      await add("back", closeUp, on(this.back));
      await add("front", closeUp, (map) => {
        // The one for the wall is kept for when it goes back.
        this.spare = this.front.map === white() ? undefined : this.front.map ?? undefined;
        this.front.map = map;
        this.front.color.set("#ffffff");
      });
      if (album.gatefold) {
        await add("inside_left", closeUp, on(left));
        await add("inside_right", closeUp, on(right));
      }
      for (const r of records) {
        await add("sleeve", closeUp, on(r.print), r.index);
        await add("label", 400, on(r.label), r.index);
      }
    })();
  }

  finished() { return this.made; }

  putDown() {
    this.open = this.pulled = false;
  }

  private discard() {
    const detail = this.detail;
    if (!detail) return;
    this.detail = undefined;
    this.front3D.position.z = T;
    this.root.add(this.front3D);
    if (this.spare) { this.front.map?.dispose(); this.front.map = this.spare; this.spare = undefined; }
    for (const child of [...this.root.children])
      if (child !== this.closed && child !== this.front3D) {
        this.root.remove(child);
        child.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          for (const m of [o.material].flat() as THREE.MeshStandardMaterial[])
            if (m !== this.edge && m !== this.front) { if (m.map !== sheenMap && m.map !== white()) m.map?.dispose(); m.dispose(); }
        });
      }
    this.closed.visible = true;
  }

  dispose() {
    this.discard();
    this.stick();
    if (this.front.map !== white()) this.front.map?.dispose();
    this.front.dispose();
    this.edge.dispose();
    this.root.removeFromParent();
  }

  /** The space this album takes up now, in its own coordinates. */
  extent() {
    const two = (this.detail?.records.length ?? 1) > 1;
    const right = 0.5 + (this.pulled ? 0.84 : 0);
    const left = this.open ? -1.5 - (this.pulled && two ? 0.84 : 0) : -0.5;
    return { center: (left + right) / 2, width: right - left };
  }

  /** Whether it casts a shadow on the wall. In someone's hands it doesn't. */
  set shades(on: boolean) { this.closed.castShadow = on; this.stuck?.traverse((o) => { o.castShadow = on; }); }

  /** Moves along for one frame. Says whether anything changed, because most sleeves only hang there. */
  update(dt: number, held: boolean): boolean {
    const k = this.speed, { root, goal } = this;
    if (!this.detail) {
      if (root.position.distanceToSquared(goal.position) < 1e-8 && Math.abs(root.quaternion.dot(goal.quaternion)) > 1 - 1e-8) {
        if (root.matrixWorldAutoUpdate) root.updateMatrixWorld(true);
        root.matrixWorldAutoUpdate = false;
        return false;
      }
    }
    root.matrixWorldAutoUpdate = true;
    this.root.position.lerp(this.goal.position, 1 - Math.exp(-k * dt));
    this.root.quaternion.slerp(this.goal.quaternion, 1 - Math.exp(-(k + 1) * dt));
    this.fold = damp(this.fold, this.open ? 1 : 0, 4.2, dt);
    this.pull = damp(this.pull, this.pulled ? 1 : 0, 3.6, dt);
    const { detail } = this;
    if (!detail) return true;
    detail.hinge.rotation.y = -this.fold * (Math.PI - 0.1);
    this.spin += dt * this.pull * 0.9;
    for (const r of detail.records) {
      // Its thin edges can show through as dots, so a record that is all the way inside isn't drawn.
      r.root.visible = this.pull > 0.0005;
      r.paper.position.x = clamp(this.pull * 1.5, 0, 1) * 0.36;
      r.vinyl.position.x = r.shine.position.x = this.pull * 0.86;
      r.vinyl.rotation.z = -this.spin;
    }
    const home = this.root.position.distanceToSquared(this.goal.position) < 0.0004;
    if (!held && home && this.fold < 0.01 && this.pull < 0.01) {
      this.fold = this.pull = 0;
      this.discard();
    }
    return true;
  }
}
