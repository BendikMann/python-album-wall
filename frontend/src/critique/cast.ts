import * as THREE from "three";
import { pen } from "../canvas";
import { lit } from "../light";
import type { Layout, RoomStyle } from "../rooms";
import { asTexture, uploadSlowly } from "../sleeve";
import { Kit, standard, type Steps } from "../surfaces";
import type { AlbumWall, Extension } from "../wall";
import type { Critic } from "./api";
import { el } from "./hands";
import { places, type Thing } from "./room";
import { breath } from "./stuck";

/**
 * The reviewers. Each one turns up at a single moment, and is gone after it: Mr. Abel at the mail, Gordon at the bin,
 * Connie at the back of a sleeve and Roz when a record comes out. Ottoline is at the crate: chronology/static/crate/ottoline.js.
 * What they look like is PLACEHOLDER ART in chronology/static/cast/: see documentation/art_to_commission.md.
 */

const here = import.meta.url; // apart, or the build would look for the pictures itself
const portrait = (key: string) => new URL(`../cast/${key}.webp`, here).href;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Who is at the mail and at the bin, and how large they are there. The mail is on a table, so a small one stands beside it. */
const WAITING: Record<Thing, { key: string; h: number }> = { mail: { key: "abel", h: 1.05 }, bin: { key: "gordon", h: 2.2 } };
const DOWN = -1.5, UP = -0.04;

/** Figures cut from board. They lie flat and unseen until someone goes to the mail or the bin, and then they are put up. */
export class Waiting implements Extension {
  readonly inRoom = true;
  private figures = new Map<string, Record<Thing, THREE.Group>>();
  private art = new Map<string, THREE.Texture>();
  private at: Thing | null = null;
  private up: Record<Thing, number> = { mail: 0, bin: 0 };

  constructor(private wall: AlbumWall) {}
  width() { return 0; }
  click() { /* they only stand there */ }

  *build({ style, layout }: { style: RoomStyle; layout: Layout }): Steps<THREE.Object3D> {
    const group = new THREE.Group(), figures = {} as Record<Thing, THREE.Group>;
    const wood = standard({ color: style.id === "loft" ? "#2a2c2e" : "#5b3820", roughness: 0.6 }, "scenery");
    for (const thing of ["mail", "bin"] as const) {
      const { key, h } = WAITING[thing];
      if (!this.art.has(key)) yield () => this.load(key);
      const map = this.art.get(key);
      if (!map) continue; // without its picture nobody comes, and the rest still works
      const figure = new THREE.Group(), kit = new Kit();
      kit.box(wood, h * 0.4, h * 0.03, h * 0.14, { at: [0, h * 0.015, 0] }, 0.008);
      const board = lit(new THREE.MeshStandardMaterial({ map, roughness: 0.9, alphaTest: 0.5, alphaToCoverage: true }), "scenery");
      const body = new THREE.Mesh(new THREE.PlaneGeometry(h / 2, h).translate(0, h / 2, 0), board);
      body.position.y = h * 0.02;
      figure.add(body, yield* kit.done(false));
      figure.position.copy(places(style, layout)[thing]);
      figures[thing] = figure;
      group.add(figure);
      yield () => this.wall.warmUp(figure); // nothing else in the room is cut out, so this needs a shader of its own
      figure.visible = false;
    }
    this.figures.set(style.id, figures);
    return group;
  }

  private async load(key: string) {
    const image = new Image(), canvas = document.createElement("canvas");
    image.src = portrait(key);
    if (!(await image.decode().then(() => true, () => false))) return;
    canvas.width = 512; canvas.height = 1024;
    pen(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
    const map = asTexture(canvas);
    map.userData.shared = true; // it stands in every setting
    this.art.set(key, map);
    await uploadSlowly(map, breath, 128);
  }

  /** Someone went to the mail or the bin, or away from it. */
  come(at: Thing | null) { this.at = at; }

  update(dt: number) {
    const { style, layout } = this.wall.standing, figures = this.figures.get(style.id);
    if (!figures) return;
    for (const thing of ["mail", "bin"] as const) {
      const figure = figures[thing], goal = +(this.at === thing);
      if (!figure || (this.up[thing] === goal && figure.visible === !!goal)) continue;
      const up = (this.up[thing] = calm.matches ? goal : goal ? Math.min(1, this.up[thing] + dt * 1.5) : Math.max(0, this.up[thing] - dt * 4));
      figure.visible = up > 0;
      // Beside the bin. Beside the mail too, but behind it on a phone and on the small table in the lounge.
      const spot = places(style, layout)[thing], wide = innerWidth > innerHeight && style.id !== "bar";
      figure.position.copy(spot).add(thing === "mail" ? new THREE.Vector3(wide ? 0.86 : 0.24, 0, wide ? -0.1 : -0.44) : new THREE.Vector3(-1.02, 0, 0.1));
      figure.rotation.set(DOWN + (UP - DOWN) * settle(up), thing === "bin" ? 0.16 : wide ? -0.16 : 0, 0, "YXZ");
    }
  }
}
/** Goes a little too far, and falls back. */
const settle = (t: number) => (t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2);

/** One who looks in from the edge of the page while someone has an album in hand. */
export class Caller {
  private node = el(`<aside id="caller" hidden><p role="status"></p><i><img alt=""></i></aside>`);
  private who = "";
  constructor() { document.body.append(this.node); }

  /** @param why the same moment has the same name, so that nobody starts over in the middle of it */
  come(critic: Critic | undefined, why: string, words: () => string) {
    if (why === this.who) return;
    this.who = critic ? why : "";
    this.node.hidden = !critic;
    if (!critic) return;
    this.node.style.setProperty("--caption", `${document.getElementById("hand")!.offsetHeight}px`);
    this.node.querySelector("img")!.src = portrait(critic.key);
    const by = document.createElement("small");
    by.textContent = `${critic.name}, ${critic.job}`;
    this.node.querySelector("p")!.replaceChildren(words(), by);
  }
}
