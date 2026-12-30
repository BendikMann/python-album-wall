import * as THREE from "three";
import { face, pen } from "../canvas";
import { rng } from "../noise";
import { shade } from "../scenery";
import type { Layout, RoomStyle } from "../rooms";
import { asTexture, uploadSlowly } from "../sleeve";
import { Kit, standard, white, type Steps } from "../surfaces";
import type { AlbumWall, Extension, Viewpoint } from "../wall";
import type { Paper } from "./api";
import { LETTERS, rowsOf, type Board } from "./board";
import { colorOf, paintPage } from "./stationery";
import { breath } from "./stuck";

/** The mail tray and the bin, which stand in the room, and the letters that are pinned to the wall. */

const LETTER = { w: 0.66, h: 0.44 }, MOST = 8; // the letters on top of the pile are drawn one by one
export type Thing = "mail" | "bin";

/** Where the mail and the bin stand: on the cabinet beside the speaker, or on a small table where there is no cabinet. */
export function places(style: RoomStyle, { space, left, right }: Layout): Record<Thing, THREE.Vector3> {
  if (style.id === "bar") return { mail: new THREE.Vector3(left - 0.15, space.floor + 2.05, 0.95), bin: new THREE.Vector3(right + 0.55, space.floor, 1) };
  const mid = (space.left + space.right) / 2, w = Math.min(6.4, space.right - space.left - 4.6);
  return { mail: new THREE.Vector3(mid - w * 0.27, space.floor + 1.8, 0.7), bin: new THREE.Vector3(mid + w / 2 + 0.02, space.floor, 1.75) };
}

const said = (object: THREE.Object3D | null) => { for (let o = object; o; o = o.parent) if (o.userData.critique) return o.userData.critique as { letter?: number }; return {}; };

export class Furniture implements Extension {
  readonly inRoom = true;
  update?: (dt: number) => void;
  private built = "";
  owner = "";
  /** Only its owner gets to see the letters. Everyone else sees how many there are. */
  letters: Paper[] = [];
  count = 0;
  rubbish: Paper[] = [];
  private art?: { of: string; map: THREE.Texture };

  constructor(readonly thing: Thing, private wall: AlbumWall, private on: { mail(): void; letter(id: number): void; bin(): void }) {}
  width() { return 0; }

  build({ style, layout }: { style: RoomStyle; layout: Layout }) {
    const { mail, bin } = places(style, layout);
    this.built = this.contents();
    return this.thing === "mail" ? this.tray(mail, style.id === "bar" ? layout.space.floor : null, style.id) : this.basket(bin, style.id);
  }

  private contents() { return JSON.stringify(this.thing === "bin" ? this.rubbish.map((p) => p.id) : [this.owner, this.count, this.letters.map((l) => [l.id, l.opened])]); }
  /** Whether it shows something else than what is in it now. */
  get isOld() { return this.built !== this.contents(); }

  /** Where to stand to look at one of them. */
  viewpoint(): Viewpoint {
    const { style, layout } = this.wall.standing, { thing } = this, down = thing === "mail" ? 0.42 : 0.5, look = places(style, layout)[thing], far = thing === "mail" ? this.wall.distanceFor(3, 4.1) : this.wall.distanceFor(3.3, 4.7);
    // With whoever is there in view: someone who stands beside the tray, or sits beside the bin.
    look.add(thing === "mail" ? new THREE.Vector3(0.72, 1.32, 0.5) : new THREE.Vector3(0.62, 1.8, 0));
    return { at: look.add(new THREE.Vector3(0, Math.sin(down) * far, Math.cos(down) * far)), down };
  }

  click(object: THREE.Object3D) {
    const { letter } = said(object);
    if (letter !== undefined && this.wall.looksClosely) this.on.letter(letter);
    else this.on[this.thing]();
  }

  private *tray({ x, y, z }: THREE.Vector3, table: number | null, room: string): Steps<THREE.Object3D> {
    const kit = new Kit(), body = standard({ color: room === "loft" ? "#2a2c2e" : "#5b3820", roughness: 0.6 }, "scenery"), brass = standard({ color: "#b98a45", metalness: 0.9, roughness: 0.3 }, "scenery");
    if (table !== null) {
      shade(kit, x, table, z, 1.9, 1.9);
      kit.add(body, () => new THREE.CylinderGeometry(0.78, 0.78, 0.06, 40), { at: [x, y - 0.06, z] });
      kit.add(brass, () => new THREE.TorusGeometry(0.78, 0.02, 8, 48), { at: [x, y - 0.06, z], turn: [Math.PI / 2, 0, 0] });
      kit.add(brass, () => new THREE.CylinderGeometry(0.045, 0.06, y - table - 0.09, 12), { at: [x, (y + table) / 2 - 0.045, z] });
      kit.add(brass, () => new THREE.CylinderGeometry(0.42, 0.46, 0.05, 32), { at: [x, table + 0.025, z] });
    }
    const w = 1.02, d = 0.72, turn = -0.06;
    kit.put({ at: [x, y, z], turn: [0, turn, 0] }, () => {
      kit.box(body, w, 0.02, d, { at: [0, 0, 0] }, 0.004);
      for (const s of [-1, 1]) { kit.box(body, 0.025, 0.1, d, { at: [(s * w) / 2, 0.04, 0] }, 0.006); kit.box(body, w, 0.1, 0.025, { at: [0, 0.04, (s * d) / 2] }, 0.006); }
      kit.box(brass, 0.2, 0.045, 0.012, { at: [0, 0.045, d / 2 + 0.018] }, 0.004);
    });
    const group = new THREE.Group().add(yield* kit.done(false));

    const shown = Math.min(this.count, MOST), below = Math.min(this.count - shown, 14), random = rng(41), paper = standard({ color: "#e9dcc0", roughness: 0.9 }, "scenery");
    const shape = () => new THREE.BoxGeometry(LETTER.w, 0.011, LETTER.h);
    // Unopened letters are on top. The pile isn't tidy, so that each one can be picked from it.
    const pile = [...this.letters].sort((a, b) => +b.opened - +a.opened || a.id - b.id).slice(-MOST);
    const art = shown ? yield* this.envelopes(pile, shown) : null, printed = art && standard({ map: art, roughness: 0.85 }, "scenery");
    for (let i = 0; i < below + shown; i++) {
      const n = i - below, mesh = new THREE.Mesh(shape(), n < 0 ? paper : [paper, paper, printed!, paper, paper, paper]);
      if (n >= 0) { // each has its part of the picture on its top
        const uv = mesh.geometry.getAttribute("uv"), u = n % 2, v = Math.floor(n / 2);
        for (let k = 8; k < 12; k++) uv.setXY(k, (u + 0.006 + uv.getX(k) * 0.988) / 2, 1 - (v + 1 - (0.006 + uv.getY(k) * 0.988)) / 4);
        if (pile[n]) mesh.userData.critique = { letter: pile[n].id };
      }
      const loose = n < 0 ? 0.1 : 0.42;
      mesh.position.set(x + (random() - 0.5) * loose, y + 0.018 + i * 0.0125, z + (random() - 0.5) * loose * 0.75);
      mesh.rotation.y = (random() - 0.5) * (n < 0 ? 0.3 : 0.8);
      mesh.receiveShadow = true;
      group.add(mesh);
      if (i % 4 === 3) yield;
    }
    return group;
  }

  /** The fronts of up to eight envelopes, two in a row. The same picture does for every setting. */
  private *envelopes(letters: Paper[], count: number): Steps<THREE.Texture> {
    const of = this.contents();
    if (this.art?.of === of) return this.art.map;
    const W = 384, H = 256, canvas = document.createElement("canvas"), g = pen(canvas), random = rng(3);
    canvas.width = W * 2; canvas.height = H * 4;
    for (let i = 0; i < count; i++) { g.save(); g.translate((i % 2) * W, Math.floor(i / 2) * H); envelope(g, this.owner, letters[i], W, H, random); g.restore(); yield; }
    const map = asTexture(canvas), before = this.art?.map;
    map.userData.shared = true;
    yield () => uploadSlowly(map, breath, 128); // before anyone walks up to it
    before?.dispose();
    this.art = { of, map };
    return map;
  }

  private *basket({ x, y, z }: THREE.Vector3, room: string): Steps<THREE.Object3D> {
    const kit = new Kit(), dark = standard({ color: room === "loft" ? "#33373a" : "#3a2a20", metalness: 0.3, roughness: 0.6, side: THREE.DoubleSide }, "scenery"), rim = standard({ color: "#a97f45", metalness: 0.9, roughness: 0.3 }, "scenery");
    const R = 0.46, r = 0.34, H = 1;
    shade(kit, x, y, z, 1.6, 1.6);
    kit.put({ at: [x, y, z] }, () => {
      kit.add(dark, () => new THREE.CylinderGeometry(R, r, H, 32, 1, true), { at: [0, H / 2, 0] });
      kit.add(dark, () => new THREE.CylinderGeometry(r, r, 0.02, 32), { at: [0, 0.03, 0] });
      for (const [h, thick] of [[H, 0.026], [H * 0.72, 0.012], [0.02, 0.02]]) kit.add(rim, () => new THREE.TorusGeometry(r + (R - r) * (h / H) + 0.004, thick, 8, 40), { at: [0, h, 0], turn: [Math.PI / 2, 0, 0] });
      const random = rng(17), colors = new Map<string, THREE.Material>(), full = Math.min(this.rubbish.length, 26);
      this.rubbish.slice(-full).forEach((paper, i) => { // the first ones lie at the bottom
        const color = colorOf(paper), a = i * 2.4, out = i % 5 ? 0.21 : 0.02, up = 0.16 + Math.floor(i / 5) * 0.19 + random() * 0.05;
        if (!colors.has(color)) colors.set(color, standard({ color, roughness: 0.95 }, "scenery"));
        kit.add(colors.get(color)!, () => ball(paper.id), { at: [Math.cos(a) * out, up, Math.sin(a) * out], turn: [a, i, 0] });
      });
    });
    return new THREE.Group().add(yield* kit.done(false));
  }
}

/** A crushed paper. */
function ball(seed: number) {
  const shape = new THREE.IcosahedronGeometry(0.15, 1), at = shape.getAttribute("position"), v = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) { // corners that are shared stay together, because they get the same number
    v.fromBufferAttribute(at, i);
    const n = Math.sin(v.x * 91.7 + v.y * 57.3 + v.z * 33.1 + seed) * 43758.5;
    v.multiplyScalar(0.78 + (n - Math.floor(n)) * 0.36);
    at.setXYZ(i, v.x, v.y, v.z);
  }
  shape.computeVertexNormals(); // each side has corners of its own, so it stays angular
  return shape;
}

export function envelope(g: CanvasRenderingContext2D, owner: string, letter: Pick<Paper, "by" | "look" | "opened"> | undefined, w: number, h: number, random = rng(5)) {
  g.save();
  g.beginPath(); g.rect(0, 0, w, h); g.clip();
  g.fillStyle = letter ? colorOf({ kind: "letter", look: letter.look }) : ["#efe3c8", "#e6dccb", "#e9dfd2"][Math.floor(random() * 3)];
  g.fillRect(0, 0, w, h);
  if (letter?.look.paper === "airmail") { const d = w * 0.05; for (let x = 0, i = 0; x < w + h; x += d, i++) { g.fillStyle = ["#b3392f", "#f1ece2", "#2f5d95", "#f1ece2"][i % 4]; for (const y of [0, h - h * 0.045]) g.fillRect(x, y, d, h * 0.045); } }
  g.strokeStyle = "rgb(60 35 10 / .25)"; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, h - 2);
  g.fillStyle = "#2a211a"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `${h * 0.2}px ${face("Caveat")}`; g.fillText(owner, w * 0.5, h * 0.6, w * 0.8);
  g.textAlign = "left";
  if (letter) { g.font = `${h * 0.095}px ${face("Caveat")}`; g.fillText(`from ${letter.by.name}`, w * 0.05, h * 0.14, w * 0.55); }
  g.fillStyle = "#f7f0df"; g.fillRect(w * 0.82, h * 0.08, w * 0.13, h * 0.24);
  g.fillStyle = ["#a8321f", "#2f5d56", "#7a4a86"][Math.floor(random() * 3)]; g.fillRect(w * 0.835, h * 0.1, w * 0.1, h * 0.2);
  g.fillStyle = "#17120e"; g.beginPath(); g.arc(w * 0.885, h * 0.2, h * 0.06, 0, 7); g.fill();
  g.strokeStyle = "rgb(40 30 25 / .5)"; g.lineWidth = Math.max(1, h / 110);
  for (const r of [0.11, 0.085]) { g.beginPath(); g.arc(w * 0.76, h * 0.23, h * r, 0, 7); g.stroke(); }
  if (letter?.opened) { // slit open along the top
    g.fillStyle = "rgb(30 18 8 / .55)"; g.beginPath(); g.moveTo(0, 0);
    for (let i = 0; i <= 24; i++) g.lineTo((i / 24) * w, h * (0.018 + (i % 2) * 0.016)); g.lineTo(w, 0); g.fill();
  }
  g.restore();
}

/** Letters that the owner pinned up for everyone. */
export class Pinned {
  letters: Paper[] = [];
  private art = new Map<number, THREE.CanvasTexture>();
  constructor(board: Board, open: (id: number) => void) {
    board.fill = (height) => this.build(height);
    board.open = (object) => { const { letter } = said(object); if (letter !== undefined) open(letter); };
  }

  /** Paints these letters, one in each frame, before they are hung. What it returns throws away the ones that are gone. */
  async bring(letters: Paper[]) {
    const gone = [...this.art].filter(([id]) => !letters.some((l) => l.id === id));
    for (const letter of letters) if (!this.art.has(letter.id)) {
      const canvas = document.createElement("canvas");
      canvas.width = 480; canvas.height = Math.round((480 * LETTERS.h) / LETTERS.w);
      paintPage(pen(canvas), letter, canvas.width, canvas.height);
      const map = asTexture(canvas);
      map.userData.shared = true;
      this.art.set(letter.id, map);
      await uploadSlowly(map, breath, 128);
    }
    return () => { for (const [id, map] of gone) if (!this.letters.some((l) => l.id === id)) { map.dispose(); this.art.delete(id); } };
  }

  private build(height: number) {
    const { w: W, h: H, apart } = LETTERS, group = new THREE.Group(), { letters } = this, rows = rowsOf(letters.length, height);
    letters.forEach((letter, i) => {
      const column = Math.floor(i / rows), inColumn = Math.min(rows, letters.length - column * rows), random = rng(letter.id);
      const shape = new THREE.PlaneGeometry(W, H, 6, 8), at = shape.getAttribute("position"), curl = 0.03 + random() * 0.03;
      for (let k = 0; k < at.count; k++) { const down = 0.5 - at.getY(k) / H; at.setZ(k, 0.012 + curl * down * down * (0.5 + (2 * at.getX(k) / W) ** 2)); }
      shape.computeVertexNormals();
      const mesh = new THREE.Mesh(shape, standard({ map: this.art.get(letter.id)!, roughness: 0.9 }));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.position.set(W / 2 + column * (W + apart.x), ((inColumn - 1) / 2 - (i % rows)) * (H + apart.y) + 0.05, 0.03);
      mesh.rotation.z = (random() - 0.5) * 0.09;
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.021, 16, 12), standard({ map: white(), color: "#2f6f62", roughness: 0.3 }));
      pin.position.set(0, H / 2 - 0.04, 0.03);
      pin.castShadow = true;
      mesh.add(pin);
      mesh.userData.critique = { letter: letter.id };
      group.add(mesh);
    });
    return group;
  }
}
