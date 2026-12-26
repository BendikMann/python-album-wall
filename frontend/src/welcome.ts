import * as THREE from "three";
import type { AlbumWall, Extension } from "./wall";

/** From where extensions begin back to the end of the ledges. */
const LEDGE = -0.32;

/**
 * Keeps the home page's note in its place on the wall. It stays ordinary HTML, so its links and text work everywhere.
 * On upright screens it has its own place below the wall instead (see site.css), and nothing here moves it.
 */
export class Welcome implements Extension {
  private spot = new THREE.Group();
  private transform = "";
  private upright = matchMedia("(max-aspect-ratio: 1/1)");

  constructor(private wall: AlbumWall, private note: HTMLElement) {}

  /** The note, with the same margin on both sides. */
  private room(sleeve = this.wall.sleeveSize()) {
    return this.upright.matches ? 0.05 : (this.note.offsetWidth + 2 * parseFloat(getComputedStyle(this.note).marginRight)) / sleeve;
  }
  width(sleeve: number) { return LEDGE + this.room(sleeve); }

  build() { return (this.spot = new THREE.Group()); }
  click() { /* the note has its own links */ }

  update() {
    const { note, wall } = this;
    if (this.upright.matches) return this.put("", false);
    const { left, top, scale } = wall.onPage(this.spot.position.x + LEDGE + this.room() / 2, 0.02);
    // Its own place on the page is where the wall opens. From there it moves along with the wall.
    const x = left - (note.offsetLeft + note.offsetWidth / 2), y = top - (note.offsetTop + note.offsetHeight / 2);
    this.put(`translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`, left - (note.offsetWidth / 2) * scale > innerWidth - 120);
  }

  /** Touches the page only when something changed, because changes on every frame can get in the way of a tap. */
  private put(transform: string, strayed: boolean) {
    if (transform !== this.transform) this.note.style.transform = this.transform = transform;
    if (strayed !== document.body.classList.contains("strayed")) document.body.classList.toggle("strayed", strayed);
  }
}
