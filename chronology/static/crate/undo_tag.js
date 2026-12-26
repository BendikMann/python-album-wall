import { TAKEN_BACK } from "./clerk.js";
import { el } from "./parts.js";
import { takeBack } from "./server.js";

/** A paper tag that hangs around for as long as the newest album can be taken back. */
export class UndoTag {
  static #open = null;
  #timer = 0;

  /** @param left milliseconds until the album is permanent */
  constructor({ album, left, wall, parent, onTakenBack }) {
    UndoTag.#open?.remove();
    UndoTag.#open = this;
    this.ends = performance.now() + left;
    this.time = el("span.crate-undo-time", { "aria-hidden": "true" });
    this.text = el("p", {}, `${album.title} is up.`);
    this.button = el("button", { type: "button" }, "Take it back ", this.time);
    this.node = el("aside.crate-undo", { "aria-label": "Undo" }, this.text, this.button);
    this.button.onclick = async () => {
      this.button.disabled = true;
      try {
        await takeBack(album.id);
      } catch (error) {
        this.text.textContent = error.message;
        this.button.disabled = false;
        return;
      }
      this.#finish(TAKEN_BACK[Math.floor(Math.random() * TAKEN_BACK.length)]);
      await wall.remove(album.id);
      onTakenBack?.(album);
    };
    parent.append(this.node);
    this.#tick();
    this.#timer = setInterval(() => this.#tick(), 1000);
  }

  moveTo(parent) { if (this.node.isConnected) parent.append(this.node); }
  remove() { clearInterval(this.#timer); this.node.remove(); }

  #tick() {
    const seconds = Math.ceil((this.ends - performance.now()) / 1000);
    if (seconds <= 0) this.#finish("Too late now. It's part of the wall.");
    else this.time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  #finish(text) {
    clearInterval(this.#timer);
    this.text.textContent = text;
    this.text.setAttribute("role", "status");
    this.button.remove();
    setTimeout(() => this.remove(), 5000);
  }
}
