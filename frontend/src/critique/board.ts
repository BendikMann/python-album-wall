import * as THREE from "three";
import type { AlbumWall, Extension } from "../wall";

export const LETTERS = { w: 0.74, h: 0.98, apart: { x: 0.16, y: 0.14 } };
/** How many letters hang above each other in a wall this high. */
export const rowsOf = (count: number, height: number) => {
  const fit = Math.max(1, Math.floor((height + 0.5) / (LETTERS.h + LETTERS.apart.y)));
  return Math.ceil(count / Math.ceil(count / fit)) || 1;
};

/** The place where pinned letters hang. It is there from the start, so that the room needn't grow when they arrive. */
export class Board implements Extension {
  fill?: (height: number) => THREE.Object3D;
  open?: (object: THREE.Object3D) => void;
  constructor(private wall: AlbumWall) {}
  get count() { return this.wall.contents.pinned_letters ?? 0; }
  width(_sleeve: number, height: number) { return this.count ? Math.ceil(this.count / rowsOf(this.count, height)) * (LETTERS.w + LETTERS.apart.x) + 0.2 : 0; }
  build({ height }: { height: number }) { return this.fill?.(height) ?? new THREE.Group(); }
  click(object: THREE.Object3D) { this.open?.(object); }
}
