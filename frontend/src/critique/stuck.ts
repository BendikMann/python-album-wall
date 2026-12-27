import * as THREE from "three";
import { pen, sheet as canvasOf, type Sheet as Canvas } from "../canvas";
import { lit } from "../light";
import { asTexture, uploadSlowly, type Sleeve } from "../sleeve";
import type { AlbumWall } from "../wall";
import type { Elsewhere, Paper } from "./api";
import { blankPage, paintNote, paintPage, sheetOf } from "./stationery";

/** The papers on the albums: notes stuck to the cover, and pages that look out of the sleeve. */

export interface Page { paper: Pick<Paper, "id" | "title" | "text" | "look" | "doodle" | "by"> }
export const asPage = (e: Elsewhere): Page["paper"] => ({ id: e.id, title: e.title, text: e.text, look: e.look, doodle: [], by: { name: e.username, is_you: false, house: null } });
/** What a click on one of the pages is known by. */
export const PAGES = -1;

interface Piece { id: number; w: number; h: number; x: number; y: number; z: number; turn: number; /** left, bottom, right and top in the picture */ uv: [number, number, number, number]; curl: number }
const CELL = 128, PAGE = { w: 0.6, h: 0.78 };
const DEEP = -0.0195; // just behind the front half of the sleeve

/** Many papers as one shape, so that they are drawn in one go. */
function pieces(all: Piece[], bothSides: boolean, material: THREE.Material) {
  const STEPS = 3, at: number[] = [], uv: number[] = [], normal: number[] = [], index: number[] = [];
  for (const { w, h, x, y, z, turn, uv: [u0, v0, u1, v1], curl } of all) {
    const c = Math.cos(turn), s = Math.sin(turn), first = at.length / 3;
    for (let i = 0; i <= STEPS; i++) for (const side of [0, 1]) {
      const down = i / STEPS, px = (side - 0.5) * w, py = (0.5 - down) * h, lift = curl * down * down;
      at.push(x + px * c - py * s, y + px * s + py * c, z + lift);
      uv.push(u0 + (u1 - u0) * side, v1 + (v0 - v1) * down);
      const lean = (2 * curl * down) / h, n = Math.hypot(1, lean);
      normal.push((-s * lean) / n, (c * lean) / n, 1 / n);
    }
    for (let i = 0; i < STEPS; i++) { const a = first + i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    if (bothSides) {
      const back = at.length / 3;
      for (let i = first; i < back; i++) { at.push(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]); uv.push(u0 + u1 - uv[i * 2], uv[i * 2 + 1]); normal.push(-normal[i * 3], -normal[i * 3 + 1], -1); }
      for (let i = 0; i < STEPS; i++) { const a = back + i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  shape.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  const mesh = new THREE.Mesh(shape, material);
  mesh.receiveShadow = true;
  mesh.userData.papers = all.map(({ id }) => id);
  mesh.userData.faces = STEPS * 2 * (bothSides ? 2 : 1);
  return mesh;
}

const surface = (map: THREE.Texture) => lit(new THREE.MeshStandardMaterial({ map, roughness: 0.9 }), "sleeve");
export const breath = () => new Promise<void>((r) => { const late = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(late); setTimeout(r); }); });

/** A picture with a place for every paper. Papers that stay keep theirs, so only new ones are painted. */
class Scrapbook {
  canvas: Canvas;
  texture: THREE.CanvasTexture;
  material: THREE.MeshStandardMaterial;
  private places = new Map<string, number>();
  private behind = false; // something was painted that the graphics card doesn't have yet
  private columns: number;
  constructor(readonly room: number, private cell: number) {
    this.columns = Math.ceil(Math.sqrt(room));
    this.canvas = canvasOf(this.columns * cell, Math.ceil(room / this.columns) * cell);
    this.texture = asTexture(this.canvas);
    this.material = surface(this.texture);
  }
  /** Paints what isn't there yet, one in each frame. */
  async fill(wanted: Map<string, { w: number; h: number; paint(g: CanvasRenderingContext2D, w: number, h: number): void }>, current: () => boolean) {
    for (const key of this.places.keys()) if (!wanted.has(key)) this.places.delete(key);
    const taken = new Set(this.places.values());
    let next = 0;
    for (const [key, { w, h, paint }] of wanted) {
      if (this.places.has(key)) continue;
      while (taken.has(next)) next++;
      if (next >= this.room) break;
      taken.add(next); this.places.set(key, next);
      const g = pen(this.canvas), k = (this.cell - 6) / Math.max(w, h);
      g.save();
      g.translate((next % this.columns) * this.cell + 3, Math.floor(next / this.columns) * this.cell + 3);
      g.clearRect(-3, -3, this.cell, this.cell); // what was here before
      g.beginPath(); g.rect(-1, -1, w * k + 2, h * k + 2); g.clip();
      paint(g, w * k, h * k);
      g.restore();
      this.behind = true;
      await breath();
      if (!current()) return;
    }
    if (!this.behind) return;
    this.behind = false;
    this.texture.needsUpdate = true;
    await uploadSlowly(this.texture, breath, 128);
  }
  /** Where something is in the picture. A page can show only its upper part. */
  uv(key: string, w: number, h: number, part = 1): Piece["uv"] | null {
    const place = this.places.get(key);
    if (place === undefined) return null;
    const { width, height } = this.canvas, k = (this.cell - 6) / Math.max(w, h);
    const x = (place % this.columns) * this.cell + 3.5, y = Math.floor(place / this.columns) * this.cell + 3.5;
    return [x / width, 1 - (y + h * k * part - 1) / height, (x + w * k - 1) / width, 1 - y / height];
  }
  dispose() { this.texture.dispose(); this.material.dispose(); }
}

export const keyOf = (n: Pick<Paper, "text" | "look" | "doodle"> & { id?: number }) => `${n.id} ${n.look.paper} ${n.look.pen} ${n.look.hand} ${n.text.length} ${n.doodle.length}`;
const pageKey = (page: Page["paper"]) => `page ${page.id}`;
const noteArt = (note: Paper) => { const { width: w, height: h } = sheetOf(note.look.paper); return { w, h, paint: (g: CanvasRenderingContext2D, w: number) => paintNote(g, note, w) }; };

export class Stuck {
  private small?: Scrapbook;
  private large?: Scrapbook;
  private notes = new Map<number, Paper[]>();
  private pages = new Map<number, Page[]>();
  private turn = 0;
  private closeTurn = 0;
  /** What was stuck to each sleeve, so that only those where something changed are done again. */
  private had = new WeakMap<Sleeve, string>();
  private inHand: number | null = null;
  private pagesInHand?: THREE.Object3D;
  private rise = 0;
  /** Not drawn, because someone has it between their fingers. */
  lifted: number | null = null;

  constructor(private wall: AlbumWall) {}

  /** Hangs these papers, by the number of their album. */
  async hang(notes: Map<number, Paper[]>, pages: Map<number, Page[]>) {
    const turn = ++this.turn, current = () => turn === this.turn;
    this.notes = notes;
    this.pages = pages;
    // Of the records further back only an edge can be seen, so their notes wait until someone takes them down.
    const fronts = this.wall.stacks.map((s) => s.sleeves[0]).filter(Boolean);
    const wanted: Parameters<Scrapbook["fill"]>[0] = new Map();
    for (const { album } of fronts) {
      for (const note of notes.get(album.id) ?? []) wanted.set(keyOf(note), noteArt(note));
      for (const { paper } of pages.get(album.id) ?? []) wanted.set(paper.look.paper, { ...PAGE, paint: (g, w, h) => blankPage(g, paper.look.paper, w, h) });
    }
    const old = this.small;
    if (!old || wanted.size > old.room) this.small = new Scrapbook(Math.max(5, Math.ceil(Math.sqrt(wanted.size * 1.25))) ** 2, wanted.size > 256 ? CELL / 2 : CELL); // with room for a few more
    await this.small!.fill(wanted, current);
    if (!current()) { if (old !== this.small) old?.dispose(); return; }
    let dressed = 0;
    for (const sleeve of this.wall.stacks.flatMap((s) => s.sleeves)) {
      if (sleeve.album.id === this.inHand || !this.dress(sleeve) || ++dressed % 4) continue;
      await breath();
      if (!current()) { if (old !== this.small) old?.dispose(); return; }
    }
    if (old !== this.small) old?.dispose();
    this.wall.touched();
    if (this.inHand !== null) await this.closeUp();
  }

  /** Puts the small papers on a sleeve. Returns false if they were there already. */
  private dress(sleeve: Sleeve) {
    const { id } = sleeve.album, now = sleeve.place || !this.small ? "" : JSON.stringify([this.small.texture.id,
      (this.notes.get(id) ?? []).map((n) => [keyOf(n), n.spot]), (this.pages.get(id) ?? []).map(({ paper }) => paper.look.paper)]);
    if ((this.had.get(sleeve) ?? "") === now) return false;
    this.had.set(sleeve, now);
    sleeve.stick(now ? this.build(id, this.small!, false) : undefined);
    return true;
  }

  /** Builds the papers of one album from a picture that has them. */
  private build(id: number, art: Scrapbook, near: boolean) {
    const group = new THREE.Group(), notes: Piece[] = [], pages: Piece[] = [];
    (this.notes.get(id) ?? []).forEach((note, i) => {
      const { width: w, height: h } = sheetOf(note.look.paper), uv = note.id === this.lifted ? null : art.uv(keyOf(note), w, h);
      if (uv) notes.push({ id: note.id, w, h, ...note.spot, z: 0.003 + i * 0.0012, uv, curl: 0.012 + (note.id % 5) * 0.004 });
    });
    (this.pages.get(id) ?? []).slice(0, 3).forEach(({ paper }, i) => {
      const uv = art.uv(near ? pageKey(paper) : paper.look.paper, PAGE.w, PAGE.h), out = 0.05 + ((i * 2) % 3) * 0.018;
      if (uv) pages.push({ id: PAGES, ...PAGE, x: -0.12 + i * 0.11, y: 0.5 + out - PAGE.h / 2, z: DEEP - i * 0.0004, turn: (i % 2 ? 1 : -1) * 0.025, uv, curl: 0 });
    });
    if (notes.length) { const mesh = pieces(notes, false, art.material); mesh.castShadow = !near; group.add(mesh); }
    if (pages.length) { const mesh = pieces(pages, true, art.material); mesh.name = "pages"; group.add(mesh); }
    if (!group.children.length) return undefined;
    group.visible = this.wall.mode === "wall";
    return group;
  }

  /** An album was taken down, or put back. */
  held(id: number | null, isOpen: boolean) {
    this.rise = isOpen ? 0.2 : 0.035;
    if (id === this.inHand) return;
    const before = this.inHand, art = this.large;
    this.inHand = id;
    this.large = undefined;
    this.closeTurn++;
    if (before !== null) { this.restore(before); }
    art?.dispose();
    if (id !== null) this.closeUp(420); // while it is on its way
  }
  private sleeve(id: number) { return this.wall.stacks.flatMap((s) => s.sleeves).find((s) => s.album.id === id); }
  private restore(id: number) {
    const sleeve = this.sleeve(id);
    if (sleeve) { this.had.delete(sleeve); this.dress(sleeve); }
    this.wall.touched();
  }

  /** Paints the papers of the album in hand again, large enough to read. */
  async closeUp(wait = 0) {
    const turn = ++this.closeTurn, id = this.inHand!, current = () => turn === this.closeTurn;
    await new Promise((r) => setTimeout(r, wait));
    if (!current()) return;
    const notes = this.notes.get(id) ?? [], pages = (this.pages.get(id) ?? []).slice(0, 3), count = notes.length + pages.length;
    const wanted: Parameters<Scrapbook["fill"]>[0] = new Map(notes.map((note) => [keyOf(note), noteArt(note)]));
    pages.forEach(({ paper }) => wanted.set(pageKey(paper), { ...PAGE, paint: (g, w, h) => paintPage(g, paper, w, h) }));
    const side = Math.max(2, Math.ceil(Math.sqrt(count))), old = this.large;
    // After a note was moved or thrown away, the others are still there.
    const art = old && old.room >= count ? old : new Scrapbook(side * side, Math.floor((side > 3 ? 1536 : 1024) / side));
    await art.fill(wanted, current);
    if (!current()) { if (art !== this.large) art.dispose(); return; }
    this.large = art;
    this.show();
    if (old !== art) old?.dispose();
  }
  /** Puts the papers of the album in hand where they are now. */
  show() {
    if (this.inHand === null || !this.large) return;
    const group = this.build(this.inHand, this.large, true), at = this.pagesInHand?.position.y ?? 0;
    this.pagesInHand = group?.getObjectByName("pages");
    if (this.pagesInHand) this.pagesInHand.position.y = at;
    this.sleeve(this.inHand)?.stick(group);
  }

  update(dt: number) {
    if (this.inHand !== null && this.pagesInHand) this.pagesInHand.position.y = THREE.MathUtils.damp(this.pagesInHand.position.y, this.rise, 4, dt);
  }
}
