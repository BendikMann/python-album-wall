import { el, lean, move } from "./parts.js";

/**
 * One ledge with the stack of one year, for when the crate isn't opened from the 3D wall.
 * It has the methods of the wall object that the 3D wall gives to openCrate.
 */
export class StandInWall {
  #json;
  #sleeves = el("div.crate-stack");
  #year = el("span.crate-year");
  #shown = null;

  constructor(json) {
    this.#json = json;
    this.node = el("div.crate-spot", { "aria-hidden": "true" }, this.#sleeves, el("div.crate-ledge", {}, this.#year));
  }

  data() { return this.#json; }

  /** Shows what the new album would cover. Only this wall has it. */
  preview(year) { this.#show(year); }

  slot(year) {
    this.#show(year);
    // The place where it ends up, not where it is during a transition.
    let left = 0, top = 0;
    for (let node = this.#sleeves; node; node = node.offsetParent) { left += node.offsetLeft; top += node.offsetTop; }
    return { left, top, width: this.#sleeves.offsetWidth, height: this.#sleeves.offsetHeight };
  }

  async add(album) {
    let stack = this.#json.stacks.find((s) => s.year === album.year);
    if (!stack) {
      this.#json.stacks.push((stack = { id: String(album.year), year: album.year, albums: [] }));
      this.#json.stacks.sort((a, b) => a.year - b.year);
    }
    stack.albums.unshift(album);
    this.#show(album.year);
  }

  async remove(id) {
    const stack = this.#json.stacks.find((s) => s.albums.some((a) => a.id === id));
    if (!stack) return;
    if (stack.year === this.#shown) {
      const node = this.#sleeves.querySelector(`[data-id="${id}"]`);
      if (node) await move(node, [{}, { transform: "translateY(-45%) rotate(4deg)", opacity: 0 }], { duration: 420, easing: "ease-in" });
    }
    stack.albums = stack.albums.filter((a) => a.id !== id);
    if (!stack.albums.length) this.#json.stacks = this.#json.stacks.filter((s) => s !== stack);
    this.#show(stack.year);
  }

  #show(year) {
    this.#shown = year;
    this.#year.textContent = year ?? "";
    const albums = this.#json.stacks.find((s) => s.year === year)?.albums ?? [];
    this.#sleeves.replaceChildren(...albums.slice(0, 5).map((album, depth) => {
      const node = el("img", { src: album.art.front.large, alt: "" });
      node.dataset.id = album.id;
      node.style.zIndex = String(10 - depth);
      if (depth) {
        const side = lean(album.id) < 0 ? -1 : 1;
        node.style.transform = `translate(${side * (2 + depth * 2.6)}%, ${-depth * 1.4}%) rotate(${(lean(album.id) * 2.2).toFixed(2)}deg)`;
        node.style.filter = `brightness(${1 - depth * 0.13})`;
      }
      return node;
    }).reverse());
  }
}
