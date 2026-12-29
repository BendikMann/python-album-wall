import * as THREE from "three";
import { lit } from "../light";
import type { Layout, RoomStyle } from "../rooms";
import { shade } from "../scenery";
import { Kit, standard, type Steps } from "../surfaces";
import type { AlbumWall, Extension, Viewpoint } from "../wall";
import type { Critic } from "./api";
import { paintCast } from "./figures";
import { places } from "./room";

/** The reviewers, as figures cut from board that stand on the floor. They are lower than the first ledge, so they hide no record. */

const SIZE = { w: 1.1, h: 2.2 }, FOOT = 0.07;
interface Spot { x: number; z: number; turn: number }

export class Cast implements Extension {
  readonly inRoom = true;
  critics: Critic[] = [];
  private built = "";
  private art?: THREE.Texture;
  private figures = new Map<string, Map<string, THREE.Object3D>>();
  /** Who was just walked up to, and for how long they have been rocking on their foot. */
  private greeted: { key: string; time: number } | null = null;
  private calm = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private wall: AlbumWall, private meet: (key: string) => void) {}
  width() { return 0; }
  get isOld() { return this.built !== this.names(); }
  private names() { return this.critics.map(({ key }) => key).join(); }

  /** Where each one stands: around the mail and the bin, which stay in reach. */
  private spots(style: RoomStyle, layout: Layout): Spot[] {
    const { mail, bin } = places(style, layout);
    if (style.id !== "bar") return [
      { x: mail.x - 2.7, z: 2.2, turn: 0.22 }, { x: mail.x - 1.5, z: 2.9, turn: 0.12 }, { x: mail.x + 1.5, z: 3.1, turn: 0 }, { x: bin.x - 1.5, z: 2.8, turn: -0.08 }, { x: bin.x + 1.4, z: 2.4, turn: -0.22 },
    ];
    // One by the jukebox, some between the mail and the bin, and one by the lamp. In the smallest room there is no space for
    // three between them.
    return [
      bin.x - mail.x > 4.9 ? { x: (mail.x + bin.x) / 2, z: 3.3, turn: 0 } : { x: mail.x - 2.75, z: 1.95, turn: 0.2 }, { x: mail.x - 1.6, z: 2.6, turn: 0.12 }, { x: mail.x + 1.35, z: 2.5, turn: 0.04 }, { x: bin.x - 1.3, z: 2.8, turn: -0.06 }, { x: bin.x + 1.4, z: 2.2, turn: -0.2 },
    ];
  }

  *build({ style, layout }: { style: RoomStyle; layout: Layout }): Steps<THREE.Object3D> {
    const { critics } = this, names = this.names(), group = new THREE.Group(), figures = new Map<string, THREE.Object3D>();
    if (!critics.length) return group;
    if (this.built !== names) { this.art?.dispose(); this.art = undefined; this.built = names; }
    const map = (this.art ??= yield* paintCast(critics));
    const board = lit(new THREE.MeshStandardMaterial({ map, roughness: 0.9, alphaTest: 0.5, alphaToCoverage: true }), "scenery");
    const kit = new Kit(), wood = standard({ color: style.id === "loft" ? "#2a2c2e" : "#5b3820", roughness: 0.6 }, "scenery"), { floor } = layout.space;
    for (const [i, { x, z, turn }] of this.spots(style, layout).slice(0, critics.length).entries()) {
      shade(kit, x, floor, z, 1.7, 1.1);
      kit.box(wood, 0.95, FOOT * 2, 0.34, { at: [x, floor + FOOT, z], turn: [0, turn, 0] }, 0.02);
      const shape = new THREE.PlaneGeometry(SIZE.w, SIZE.h).translate(0, SIZE.h / 2, 0), uv = shape.getAttribute("uv"); // it rocks on its foot
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / critics.length);
      const figure = new THREE.Mesh(shape, board);
      figure.position.set(x, floor + FOOT * 1.6, z);
      figure.rotation.set(-0.03, turn, 0, "YXZ");
      figure.userData.critic = critics[i].key;
      figures.set(critics[i].key, figure);
      group.add(figure);
      yield;
    }
    group.add(yield* kit.done(false));
    yield () => this.wall.warmUp(group); // no other thing in the room is cut out, so this needs a shader of its own
    this.figures.set(style.id, figures);
    return group;
  }

  click(object: THREE.Object3D) { if (object.userData.critic) this.meet(object.userData.critic); }

  /** Where to stand to talk to one of them. */
  viewpoint(key: string): Viewpoint | null {
    const { style, layout } = this.wall.standing, spot = this.spots(style, layout)[this.critics.findIndex((c) => c.key === key)];
    if (!spot) return null;
    // There are words and buttons under them, so they are kept in the upper part of the view.
    const down = 0.1, far = this.wall.distanceFor(1.6, 3.1);
    return { at: new THREE.Vector3(spot.x, layout.space.floor + 0.98 + Math.sin(down) * far, spot.z + Math.cos(down) * far), down };
  }

  /** They rock a little when someone walks up to them. */
  greet(key: string) { if (!this.calm.matches) this.greeted = { key, time: 0 }; }
  update(dt: number) {
    if (!this.greeted) return;
    const { key } = this.greeted, time = (this.greeted.time += dt), figure = this.figures.get(this.wall.standing.style.id)?.get(key);
    if (figure) figure.rotation.z = time < 2 ? 0.05 * Math.sin(time * 9) * Math.exp(-time * 2.2) : 0;
    if (time >= 2) this.greeted = null;
  }
}
