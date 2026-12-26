import * as THREE from "three";
import { printPart, type Part } from "./art";
import type { Album } from "./data";
import { lit } from "./light";
import { blend, clamp, hash, rng } from "./noise";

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
const closedShape = boxGroups(new THREE.BoxGeometry(1, 1, T * 2));
const halfShape = boxGroups(new THREE.BoxGeometry(1, 1, T));
const paperShape = boxGroups(new THREE.BoxGeometry(0.965, 0.965, T * 0.6));
const vinylShape = new THREE.CylinderGeometry(0.476, 0.476, T * 0.32, 96, 1).rotateX(Math.PI / 2);
const labelShape = new THREE.CircleGeometry(0.16, 48);
const shineShape = new THREE.RingGeometry(0.165, 0.472, 96);
const holeShape = new THREE.CircleGeometry(0.012, 16);

const damp = (from: number, to: number, speed: number, dt: number) => THREE.MathUtils.damp(from, to, speed, dt);

let maxAnisotropy = 4;
export const setAnisotropy = (n: number) => (maxAnisotropy = Math.min(8, n));

export function asTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

let grooveMap: THREE.CanvasTexture | undefined;
function grooves() {
  if (grooveMap) return grooveMap;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext("2d")!, random = rng(12);
  g.fillStyle = "#808080"; g.fillRect(0, 0, 1024, 1024);
  for (let r = 180; r < 506; r += 1.6) {
    const v = 95 + random() * 75;
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1;
    g.beginPath(); g.arc(512, 512, r, 0, 7); g.stroke();
  }
  for (const r of [184, 262, 331, 398, 452]) { g.strokeStyle = "#c8c8c8"; g.lineWidth = 4; g.beginPath(); g.arc(512, 512, r, 0, 7); g.stroke(); }
  return (grooveMap = new THREE.CanvasTexture(canvas));
}

let sheenMap: THREE.CanvasTexture | undefined;
function sheen() {
  if (sheenMap) return sheenMap;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const g = canvas.getContext("2d")!, fan = g.createConicGradient(0.5, 256, 256);
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2, v = Math.max(0, Math.cos(a * 2)) ** 7 * 0.42 + Math.max(0, Math.cos(a * 2 + 1)) ** 24 * 0.16;
    fan.addColorStop(i / 48, `rgba(255, 236, 210, ${v.toFixed(3)})`);
  }
  g.fillStyle = fan;
  g.fillRect(0, 0, 512, 512);
  return (sheenMap = asTexture(canvas));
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

  constructor(public album: Album, public place: number) {
    this.jitter = rng(hash(album.title + album.id))() * 2 - 1;
    const ground = album.palette.background;
    this.edge = lit(new THREE.MeshStandardMaterial({ color: blend(ground, "#d8c7a4", 0.45), roughness: 0.9 }));
    this.front = lit(new THREE.MeshStandardMaterial({ color: ground, roughness: 0.5 + Math.abs(this.jitter) * 0.25 }));
    this.back = this.edge;
    this.closed = new THREE.Mesh(closedShape, [this.edge, this.front, this.back]);
    this.closed.castShadow = this.closed.receiveShadow = true;
    this.root.add(this.closed);
    this.root.userData.sleeve = this;
  }

  /** Paints the front at the size the wall needs. */
  async printFront(size: number) {
    const canvas = await this.print(size);
    this.front.map?.dispose();
    this.front.map = asTexture(canvas);
    this.front.color.set("#ffffff");
    this.front.needsUpdate = true;
    this.ready = true;
  }

  print(size: number) { return printPart(this.album, "front", size); }

  /** Shows another print of the front, and hands back the one that was there. */
  swapFront(map: THREE.Texture | null) {
    const before = this.front.map;
    this.front.map = map;
    return before;
  }

  get inHand() { return !!this.detail; }

  /** Makes the parts that only matter up close. They are thrown away again when it goes back. */
  pickUp() {
    if (this.detail) return;
    const { album } = this;
    const blank = (color: string, roughness = 0.62) => lit(new THREE.MeshStandardMaterial({ color, roughness }));
    this.back = blank(album.palette.background);
    const half = (outer: THREE.Material, inner: THREE.Material, isFront: boolean) => {
      const mesh = new THREE.Mesh(halfShape, isFront ? [this.edge, outer, inner] : [this.edge, inner, outer]);
      mesh.castShadow = mesh.receiveShadow = true;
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

    const records = album.discs.slice(0, album.gatefold ? 2 : 1).map((_, index) => {
      const root = new THREE.Group();
      const print = blank(blend(album.palette.accent, "#f3ead8", 0.2), 0.85);
      const paper = new THREE.Mesh(paperShape, [this.edge, print, print]);
      const color = album.paint?.vinyl ?? "#151313";
      const vinyl = new THREE.Group();
      const plastic = lit(new THREE.MeshPhysicalMaterial({
        color, roughness: 0.38, bumpMap: grooves(), bumpScale: 1.4, clearcoat: 0.5, clearcoatRoughness: 0.3,
      }));
      const body = new THREE.Mesh(vinylShape, plastic);
      body.castShadow = true;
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
        const fan = new THREE.Mesh(shineShape, new THREE.MeshBasicMaterial({
          map: sheen(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        }));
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

    const print = async (material: THREE.MeshStandardMaterial, part: Part, size: number, disc = 0) => {
      const canvas = await printPart(album, part, size, disc);
      if (this.detail !== detail) return;
      material.map = asTexture(canvas);
      material.color.set("#ffffff");
      material.needsUpdate = true;
      // Leave a frame between parts, so picking up stays smooth.
      await new Promise((r) => setTimeout(r, 30));
    };
    this.made = (async () => {
      await print(this.back, "back", 1024);
      if (album.gatefold) {
        await print(left as THREE.MeshStandardMaterial, "inside_left", 1024);
        await print(right as THREE.MeshStandardMaterial, "inside_right", 1024);
      }
      for (const r of records) {
        await print(r.print, "sleeve", 1024, r.index);
        await print(r.label, "label", 512, r.index);
      }
      const canvas = await printPart(album, "front", 1200);
      if (this.detail !== detail) return;
      this.front.map?.dispose();
      this.front.map = asTexture(canvas);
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
    for (const child of [...this.root.children])
      if (child !== this.closed) {
        this.root.remove(child);
        child.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          for (const m of [o.material].flat() as THREE.MeshStandardMaterial[])
            if (m !== this.edge && m !== this.front) { if (m.map !== sheenMap) m.map?.dispose(); m.dispose(); }
        });
      }
    this.closed.visible = true;
  }

  dispose() {
    this.discard();
    this.front.map?.dispose();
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

  update(dt: number, held: boolean) {
    const k = this.speed;
    this.root.position.lerp(this.goal.position, 1 - Math.exp(-k * dt));
    this.root.quaternion.slerp(this.goal.quaternion, 1 - Math.exp(-(k + 1) * dt));
    this.fold = damp(this.fold, this.open ? 1 : 0, 4.2, dt);
    this.pull = damp(this.pull, this.pulled ? 1 : 0, 3.6, dt);
    const { detail } = this;
    if (!detail) return;
    detail.hinge.rotation.y = -this.fold * (Math.PI - 0.1);
    this.spin += dt * this.pull * 0.9;
    for (const r of detail.records) {
      r.paper.position.x = clamp(this.pull * 1.5, 0, 1) * 0.36;
      r.vinyl.position.x = r.shine.position.x = this.pull * 0.86;
      r.vinyl.rotation.z = -this.spin;
    }
    const home = this.root.position.distanceToSquared(this.goal.position) < 0.0004;
    if (!held && home && this.fold < 0.01 && this.pull < 0.01) {
      this.fold = this.pull = 0;
      this.discard();
    }
  }
}
