import * as THREE from "three";
import { print } from "./printing";
import type { Album, Palette, Picture } from "./data";
import { type } from "./designs";
import { face } from "./canvas";
import { lit } from "./light";
import { hash, rng } from "./noise";
import { asTexture } from "./sleeve";
import type { AlbumWall, Extension } from "./wall";

/** Postcards from other walls, pinned past the owner's name. The data is described in documentation/discovery.md. */
interface Cover { id: number; title: string; artist: string; year: number; palette: Palette; front: Picture }
interface Neighbor {
  username: string;
  is_you: boolean;
  reason: string;
  contrast: { year: number; here: Cover; there: Cover } | null;
  albums: Cover[];
}
interface Neighbors { complete: boolean; similar: Neighbor[]; opposite: Neighbor[]; others: Neighbor[] }
type Kind = "similar" | "opposite" | "others";
interface Card extends Neighbor { kind: Kind }
type G = CanvasRenderingContext2D;

const W = 1.12, H = 0.76, GAP_X = 0.16, GAP_Y = 0.12;
const PX = 1000, PY = Math.round((PX * H) / W);
const CARDS = 6, OPPOSITES = 2;
const names: Record<Kind, string> = { similar: "Similar taste", opposite: "Opposite taste", others: "Another wall" };

export class Postcards implements Extension {
  private wide = 0;
  width() { return this.wide; }
  private username = "";
  private cards: Card[] = [];
  private seen = "";
  private list = document.createElement("ul");
  private button = document.createElement("button");

  constructor(private wall: AlbumWall, private visit: (username: string) => Promise<void>) {
    this.list.className = "unseen";
    this.list.setAttribute("aria-label", "Postcards from other walls");
    document.getElementById("stacks")!.after(this.list);
    this.button.textContent = "Other walls";
    this.button.hidden = true;
    this.button.onclick = () => this.walkHere();
    document.getElementById("back")!.before(this.button);
  }

  build({ height }: { height: number }) {
    const { username } = this.wall.contents.owner;
    if (username !== this.username) { // Someone else's wall, so these cards are from the last one.
      this.username = username;
      this.show([]);
      this.load(username);
    }
    const group = new THREE.Group();
    const fit = Math.max(1, Math.floor((height + 0.6) / (H + GAP_Y)));
    const columns = Math.ceil(this.cards.length / fit), rows = Math.ceil(this.cards.length / columns) || 1;
    this.wide = columns ? columns * (W + GAP_X) + 0.35 : 0;
    this.cards.forEach((card, i) => {
      const column = Math.floor(i / rows), inColumn = Math.min(rows, this.cards.length - column * rows);
      const mesh = pinned(card);
      mesh.position.x = W / 2 + column * (W + GAP_X);
      mesh.position.y = ((inColumn - 1) / 2 - (i % rows)) * (H + GAP_Y) + 0.1;
      group.add(mesh);
    });
    return group;
  }

  click(object: THREE.Object3D) {
    for (let o: THREE.Object3D | null = object; o; o = o.parent)
      if (o.userData.username) return this.go(o.userData.username);
  }

  private go(username: string) {
    this.visit(username).catch(() => location.assign(`/users/${encodeURIComponent(username)}/`));
  }

  private walkHere() {
    this.wall.putBack();
    this.wall.steppedBack = false;
    document.getElementById("back")!.textContent = "Step back";
    this.wall.walk(99);
  }

  /** Asks again, less often each time, while the server is still finding out about new albums. */
  private async load(username: string) {
    for (let wait = 5; wait < 100; wait *= 2) {
      const response = await fetch(`/api/walls/${encodeURIComponent(username)}/neighbors/`).catch(() => null);
      const found: Neighbors | null = response?.ok ? await response.json().catch(() => null) : null;
      if (username !== this.username) return;
      if (found) {
        const cards = choose(found), seen = JSON.stringify(cards);
        if (seen !== this.seen) {
          this.show(cards);
          this.seen = seen;
          this.wall.extend(this);
        }
        if (found.complete) return;
      }
      await new Promise((r) => setTimeout(r, wait * 1000));
      if (username !== this.username) return;
    }
  }

  private show(cards: Card[]) {
    this.cards = cards;
    this.seen = "";
    this.button.hidden = !cards.length;
    // The same cards as buttons, for keyboards and screen readers.
    this.list.replaceChildren(...cards.map((card) => {
      const button = document.createElement("button"), item = document.createElement("li");
      button.textContent = `${names[card.kind]}: ${title(card)}. ${card.reason}`;
      button.onfocus = () => this.walkHere();
      button.onclick = () => this.go(card.username);
      item.append(button);
      return item;
    }));
  }
}

/** Mostly similar walls and a few opposites. Any other wall fills the places that are left. */
function choose({ similar, opposite, others }: Neighbors): Card[] {
  const as = (kind: Kind, walls: Neighbor[]) => walls.map((wall) => ({ ...wall, kind }));
  const unlike = as("opposite", opposite.slice(0, OPPOSITES));
  const alike = as("similar", similar.slice(0, CARDS - unlike.length));
  return [...alike, ...unlike, ...as("others", others)].slice(0, CARDS);
}

const title = (card: Neighbor) => (card.is_you ? "Your wall" : card.username);

function pinned(card: Card) {
  const canvas = document.createElement("canvas"), random = rng(hash(card.username));
  canvas.width = PX; canvas.height = PY;
  const texture = asTexture(canvas);

  const shape = new THREE.PlaneGeometry(W, H, 14, 8), points = shape.getAttribute("position"), curl = 0.02 + random() * 0.03;
  for (let i = 0; i < points.count; i++) { // Held at the top, so the lower corners come off the wall.
    const x = points.getX(i) / (W / 2), y = 0.5 - points.getY(i) / H;
    points.setZ(i, 0.012 + curl * y * y * (0.4 + x * x));
  }
  shape.computeVertexNormals();
  const mesh = new THREE.Mesh(shape, lit(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, side: THREE.DoubleSide })));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.z = 0.03;
  mesh.rotation.z = (random() - 0.5) * 0.09;
  mesh.userData.username = card.username;

  const pin = new THREE.Mesh(
    new THREE.SphereGeometry(0.02, 16, 12),
    lit(new THREE.MeshStandardMaterial({ color: card.kind === "opposite" ? "#d9b14a" : "#a8321f", roughness: 0.3 })),
  );
  pin.position.set((random() - 0.5) * 0.1, H / 2 - 0.035, 0.03);
  pin.castShadow = true;
  mesh.add(pin);

  paint(canvas.getContext("2d")!, card).then(() => (texture.needsUpdate = true));
  return mesh;
}

async function paint(g: G, card: Card) {
  await (card.kind === "opposite" ? flyer(g, card) : postcard(g, card));
  const random = rng(hash(card.username) + 1);
  for (let i = 0; i < 900; i++) { // Paper fibres
    g.fillStyle = random() < 0.5 ? "rgb(255 255 255 / .05)" : "rgb(60 30 10 / .05)";
    g.fillRect(random() * PX, random() * PY, 2 + random() * 9, 1 + random() * 2);
  }
}

async function postcard(g: G, card: Card) {
  const ink = "#2b2119";
  g.fillStyle = card.kind === "similar" ? "#f0e4c9" : "#cdb48a";
  g.fillRect(0, 0, PX, PY);

  const side = PY - 90, half = (side - 10) / 2, covers = card.albums.slice(0, 4);
  if (covers.length < 4) await cover(g, covers[0], 45, 45, side);
  else for (const [i, album] of covers.entries()) await cover(g, album, 45 + (i % 2) * (half + 10), 45 + Math.floor(i / 2) * (half + 10), half);

  const left = 45 + side + 35, width = PX - left - 40;
  // A stamp and its postmark
  const accent = card.albums[0]?.palette.accent ?? "#a8321f", x = PX - 142, y = 40;
  g.fillStyle = "#fbf6e9"; g.fillRect(x, y, 102, 122);
  g.fillStyle = accent; g.fillRect(x + 9, y + 9, 84, 104);
  g.fillStyle = "#17120e"; dot(g, x + 51, y + 61, 34);
  g.fillStyle = "#fbf6e9"; dot(g, x + 51, y + 61, 11);
  g.strokeStyle = "rgb(43 33 25 / .55)"; g.lineWidth = 3;
  for (const r of [44, 34]) { g.beginPath(); g.arc(x - 14, y + 80, r, 0, Math.PI * 2); g.stroke(); }

  g.fillStyle = ink;
  type(g, names[card.kind], "Rokkitt", 44, left, PY - 48, width);
  type(g, title(card), "Caveat", 108, left, 282, width);
  lines(g, card.reason, "Caveat", 52, left, 358, width, 62, 4);
  g.fillStyle = "rgb(43 33 25 / .4)";
  for (let i = 0; i < 4; i++) g.fillRect(left, 372 + i * 62, width, 2);
}

async function flyer(g: G, card: Card) {
  const paper = "#f1e3c0";
  g.fillStyle = "#1b1512"; g.fillRect(0, 0, PX, PY);
  g.fillStyle = "#b8371f"; g.fillRect(0, 0, PX, 118);
  g.fillStyle = paper;
  type(g, title(card).toUpperCase(), "Anton", 80, 45, 92, 590);
  type(g, names.opposite, "Rokkitt", 44, PX - 45, 76, 300, "right");

  const { contrast } = card, size = 380, top = 150;
  const pair = contrast ? [contrast.here, contrast.there] : card.albums.slice(0, 2);
  for (const [i, album] of pair.entries()) {
    const x = i ? PX - 45 - size : 45;
    await cover(g, album, x, top, size);
    g.fillStyle = paper;
    if (contrast) type(g, i ? "There" : "Here", "Rokkitt", 36, x, top + size + 44, size);
    type(g, album.title, "Barlow", 46, x, top + size + 92, size);
  }
  if (contrast) {
    g.fillStyle = paper;
    type(g, String(contrast.year), "Anton", 74, PX / 2, top + size / 2 + 28, 130, "center");
  }
}

async function cover(g: G, album: Cover | undefined, x: number, y: number, size: number) {
  if (!album) return;
  const { front, ...rest } = album;
  const whole = { ...rest, discs: [], art: { front, back: null, inside_left: null, inside_right: null } } as unknown as Album;
  g.drawImage(await print(whole, "front", Math.ceil(size)), x, y, size, size);
}

function dot(g: G, x: number, y: number, r: number) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

function lines(g: G, text: string, font: string, size: number, x: number, y: number, width: number, step: number, most: number) {
  g.font = `${size}px ${face(font)}`;
  const rows = [""];
  for (const word of text.split(" ")) {
    const longer = `${rows[rows.length - 1]} ${word}`.trim();
    if (rows[rows.length - 1] && g.measureText(longer).width > width && rows.length < most) rows.push(word);
    else rows[rows.length - 1] = longer;
  }
  rows.forEach((row, i) => type(g, row, font, size, x, y + i * step, width));
}
