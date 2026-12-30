import * as THREE from "three";
import { pen } from "../canvas";
import { lit, room } from "../light";
import type { Layout, RoomStyle } from "../rooms";
import { shade } from "../scenery";
import { asTexture, uploadSlowly } from "../sleeve";
import { Kit, type Steps } from "../surfaces";
import type { AlbumWall, Extension } from "../wall";
import type { Critic } from "./api";
import { el } from "./hands";
import { places } from "./room";
import { breath } from "./stuck";

/**
 * The reviewers, as people in the room. There is never more than one, as large as life, with both feet on the floor and busy
 * with something: documentation/critique.md says who is where, and why. Ottoline at the crate is on the page of the crate.
 * What they look like is PLACEHOLDER ART in chronology/static/cast/: see documentation/art_to_commission.md.
 */

const here = import.meta.url; // apart, or the build would look for the pictures itself
const portrait = (picture: string) => new URL(`../cast/${picture}.webp`, here).href;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** At the tray, at the bin, or beside whoever holds an album. */
export type Where = "mail" | "bin" | "beside";
/** A sleeve is 1 high and 31 cm in life, so 5.5 is a person of 1.7 m. */
const TALL: Record<string, number> = { abel: 5.3, gordon: 5.6, connie: 5.4, ottoline: 5.1, roz: 5.5, "gordon-bin": 4.2 };
interface Visit { picture: string; where: Where; why: string }
interface Figure { root: THREE.Group; body: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> }

export class Company implements Extension {
  readonly inRoom = true;
  private figures = new Map<string, Figure>();
  private art = new Map<string, Promise<THREE.Texture | null>>();
  private wanted: Visit | null = null;
  private here: (Visit & { map: THREE.Texture }) | null = null;
  private seen = 0;
  private stands = "";

  constructor(private wall: AlbumWall) {}
  width() { return 0; }
  click() { /* they are busy */ }

  *build({ style }: { style: RoomStyle; layout: Layout }): Steps<THREE.Object3D> {
    const root = new THREE.Group(), kit = new Kit(), blank = asTexture(document.createElement("canvas"));
    shade(kit, 0, 0, 0, 2.6, 1.5);
    const body = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), lit(new THREE.MeshStandardMaterial({ map: blank, roughness: 0.9, transparent: true, alphaTest: 0.02 }), "scenery"));
    root.add(body, yield* kit.done(false));
    this.figures.set(style.id, { root, body });
    yield () => this.wall.warmUp(root); // nothing else in the room is see-through and lit, so this needs a shader of its own
    root.visible = false;
    this.stands = "";
    return new THREE.Group().add(root);
  }

  /** Loads a picture the first time that someone is needed. Without it nobody comes, and the rest still works. */
  private load(picture: string) {
    if (!this.art.has(picture)) this.art.set(picture, (async () => {
      const image = new Image(), canvas = document.createElement("canvas");
      image.src = portrait(picture);
      if (!(await image.decode().then(() => true, () => false))) return null;
      canvas.height = 1024; canvas.width = Math.round((1024 * image.naturalWidth) / image.naturalHeight);
      pen(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
      const map = asTexture(canvas);
      map.userData.shared = true; // they come to every setting
      await uploadSlowly(map, breath, 128);
      return map;
    })());
    return this.art.get(picture)!;
  }

  /** Someone is needed there, or nobody. @param why the same moment has the same name, so that nobody leaves in the middle of it */
  come(visit: Visit | null) {
    if (visit?.why === this.wanted?.why) return;
    this.wanted = visit;
    if (visit) void this.load(visit.picture).then((map) => { if (map && this.wanted === visit) this.next = { ...visit, map }; });
  }
  private next: (Visit & { map: THREE.Texture }) | null = null;

  /** Where whoever is beside the album stands, to turn to them. */
  get beside() { const at = this.figures.get(this.wall.standing.style.id)?.root.position; return this.here?.where === "beside" && at ? { x: at.x, z: at.z } : null; }

  update(dt: number) {
    const { style, layout } = this.wall.standing, figure = this.figures.get(style.id);
    if (!figure) return;
    const staying = !!this.here && this.here.why === this.wanted?.why;
    // Whoever was here is gone before someone else comes.
    if (!staying && (this.seen <= 0 || !this.here)) { this.here = this.next?.why === this.wanted?.why ? this.next : null; this.stands = ""; }
    // On an upright screen their arms would be behind the caption, so there they are only seen when looked at.
    const goal = +(!!this.here && this.here.why === this.wanted?.why && (this.here.where !== "beside" || innerWidth > innerHeight || this.wall.looksAside));
    this.seen = calm.matches ? goal : goal ? Math.min(1, this.seen + dt * 2.2) : Math.max(0, this.seen - dt * 5);
    const { root, body } = figure;
    root.visible = !!this.here && this.seen > 0;
    if (!this.here) return;
    const { picture, where, map, why } = this.here, at = `${style.id} ${why}`;
    if (this.stands !== at) {
      this.stands = at;
      const h = TALL[picture] ?? 5.4, { width, height } = map.image as HTMLCanvasElement;
      body.scale.set((h * width) / height, h, 1);
      body.material.map = map;
      if (where === "beside") { const { x, z } = this.wall.besideHeld(); root.position.set(x, layout.space.floor, z); }
      else {
        // In front of the cabinet and beside the tray, or on a stool beside the bin. In the lounge, beside the round table.
        const spot = places(style, layout)[where], bar = style.id === "bar";
        root.position.set(spot.x + (where === "bin" ? 1.2 : bar ? 1.5 : 1.35), layout.space.floor, where === "bin" ? spot.z + 0.1 : bar ? 1.1 : 1.7);
      }
    }
    body.material.opacity = this.seen;
    // The room goes dark behind an album in hand, but whoever looks at it is close enough to get some of its light.
    body.material.color.setScalar(where === "beside" ? Math.max(1, 0.52 / Math.max(0.05, room.uDim.value)) : 1);
  }
}

/** What someone beside an album says. On a phone they are out of view until you look aside. */
export class Voice {
  private node = el(`<aside id="caller" hidden><p role="status"></p><button></button></aside>`);
  private who = "";
  private critic?: Critic;
  constructor(private look: (aside: boolean) => boolean) {
    document.body.append(this.node);
    const hand = document.getElementById("hand")!;
    new ResizeObserver(() => this.node.style.setProperty("--caption", `${hand.offsetHeight}px`)).observe(hand);
    this.node.querySelector("button")!.onclick = () => this.turn(!document.body.classList.contains("aside"));
  }

  /** Looks at them, or at the album again. */
  turn(aside: boolean) {
    aside = this.look(aside);
    document.body.classList.toggle("aside", aside);
    this.node.querySelector("button")!.textContent = aside ? "Back to the album" : `Look at ${this.critic?.name.replace(/(?<!Mr\.) .*/, "")}`;
  }

  come(critic: Critic | undefined, why: string, words: () => string) {
    if (why === this.who) return;
    this.who = critic ? why : "";
    this.critic = critic;
    this.turn(false);
    this.node.hidden = !critic;
    if (!critic) return;
    const by = document.createElement("small");
    by.textContent = `${critic.name}, ${critic.job}`;
    this.node.querySelector("p")!.replaceChildren(words(), by);
  }
}
