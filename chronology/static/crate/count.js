import { calm } from "./parts.js";
import { spaceFor } from "./pack.js";

/** Nobody has counted. */
export const EVERYTHING = 60_000_000;

/** How many made-up records it takes to look like that many, next to the real ones. */
export function fillers(count, real) {
  if (count <= real) return 0;
  return Math.round(4 + (spaceFor(real) - 4) * Math.min(1, Math.log(count / Math.max(1, real)) / Math.log(EVERYTHING / 24)));
}

/** The number on the card, which runs up and down like the counter of a tape deck. */
export class Count {
  #shown = EVERYTHING;
  #from = 0;
  #to = EVERYTHING;
  #start = 0;
  #frame = 0;

  /** @param onChange gets every number on the way */
  constructor(node, onChange) {
    this.node = node;
    this.onChange = onChange;
    this.#write(EVERYTHING);
  }

  get goal() { return this.#to; }

  run(to) {
    this.#from = this.#shown;
    this.#to = to;
    this.#start = performance.now();
    if (calm()) { cancelAnimationFrame(this.#frame); this.#frame = 0; this.#write(to); return; }
    this.#frame ||= requestAnimationFrame(this.#tick);
  }

  #tick = (now) => {
    const part = Math.min(1, Math.max(0, (now - this.#start) / 650)), eased = 1 - (1 - part) ** 3;
    // In steps of a factor, so that the last few count as much as the first millions.
    const low = Math.log(this.#from + 1), high = Math.log(this.#to + 1);
    this.#write(part === 1 ? this.#to : Math.round(Math.exp(low + (high - low) * eased) - 1));
    this.#frame = part < 1 ? requestAnimationFrame(this.#tick) : 0;
  };

  #write(count) {
    this.#shown = count;
    this.node.textContent = count.toLocaleString("en-US");
    this.onChange(count);
  }
}
