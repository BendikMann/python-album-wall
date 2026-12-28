import { BACK, FLIPPED, LEAN, LOOSE, Pack, stand, TIGHT } from "./pack.js";
import { calm, el, frontOf } from "./parts.js";

// Of the records further back only the edges can be seen, and those are part of the drawing.
const BEHIND = 5, BEFORE = 4;

/** The records standing in the crate. `at` is the one facing you; those before it have been flipped towards you. */
export class Bin {
  records = [];
  at = 0;
  #fillers = 0;
  #place = 0; // follows `at`, with fractions while a record is falling
  #cards = [];
  #leaving = new Set();
  #frame = 0;
  #last = 0;
  #wheel = 0;
  #gone = new AbortController();

  constructor(node, canvas, { onTurn, onPull }) {
    this.node = node;
    this.pack = new Pack(canvas);
    this.onTurn = onTurn;
    this.onPull = onPull;
    this.#listen();
  }

  /** Stops listening to the page, when the crate is put away. */
  remove() {
    this.#gone.abort();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  get current() { return this.records[this.at]; }
  get currentNode() { return this.#cards[this.at]?.node; }

  /** Shows this many made-up records behind the real ones. */
  pad(count) {
    this.#fillers = count;
    this.#wake();
  }

  /** Records that were already in the crate stay in it. The rest drop in from above.
   *  @param keepPlace stay at the record that faces you, if it is still there */
  fill(records, keepPlace = false) {
    const looking = keepPlace && this.current?.release_group;
    const known = new Map(this.#cards.map((card) => [card.record.release_group, card]));
    this.#cards = records.map((record, i) => {
      const kept = known.get(record.release_group);
      if (kept) { known.delete(record.release_group); kept.record = record; return kept; }
      return { record, node: this.#card(record), height: 1, delay: Math.min(i, 10) * 0.035, spot: i };
    });
    for (const card of known.values()) { card.node.tabIndex = -1; card.node.inert = true; this.#leaving.add(card); }
    this.records = records;
    this.at = this.#place = Math.max(0, records.findIndex((record) => record.release_group === looking));
    this.node.append(...this.#cards.map((card) => card.node));
    this.#wake();
    this.onTurn();
  }

  go(at) {
    at = Math.max(0, Math.min(this.records.length - 1, at));
    if (at === this.at || !this.records.length) return;
    this.at = at;
    this.#wake();
    this.onTurn();
  }

  #card(record) {
    const node = el("button.crate-record", { type: "button", "aria-label": `${record.title} by ${record.artist}, ${record.year}` },
      el("span.crate-shade"));
    node.style.setProperty("--sleeve", record.palette.background);
    node.onclick = () => {
      if (this.#dragged) return;
      const i = this.#cards.findIndex((card) => card.node === node);
      if (i === this.at) this.onPull(); else this.go(i);
    };
    return node;
  }

  #dragged = false;
  #listen() {
    const area = this.node.parentElement;
    area.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.#wheel += event.deltaMode ? event.deltaY * 30 : event.deltaY;
      const steps = Math.trunc(this.#wheel / 60);
      if (steps) { this.#wheel -= steps * 60; this.go(this.at + Math.sign(steps) * Math.min(3, Math.abs(steps))); }
    }, { passive: false });

    let start = null;
    area.addEventListener("pointerdown", (event) => {
      this.#dragged = false;
      if (event.target.closest("form, .crate-tag")) return;
      start = { x: event.clientX, y: event.clientY, at: this.at };
    });
    // These are on the page, which is still there after the crate is closed.
    const signal = this.#gone.signal;
    addEventListener("pointermove", (event) => {
      if (!start || !event.buttons) { start = null; return; }
      // Pulling a record towards you is down on the screen. Sideways works too, as people swipe like that.
      const down = event.clientY - start.y, left = start.x - event.clientX;
      const way = Math.abs(down) > Math.abs(left) ? down : left;
      if (Math.abs(way) > 10) this.#dragged = true;
      if (this.#dragged) this.go(start.at + Math.trunc(way / 36));
    }, { signal });
    addEventListener("pointerup", () => (start = null), { signal });
  }

  #wake() {
    if (this.#frame || this.#gone.signal.aborted) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = (now) => {
    const time = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    const ease = calm() ? 1 : 1 - Math.exp(-time * 11);
    this.#place += (this.at - this.#place) * ease;
    const unseen = this.records.slice(Math.ceil(this.#place + BEHIND)).reverse();
    this.pack.show(this.#fillers, unseen.map((record) => record.palette.background));

    let busy = Math.abs(this.at - this.#place) > 0.002;
    if (!busy) this.#place = this.at;

    this.#cards.forEach((card, i) => {
      card.delay -= time;
      if (card.delay <= 0) card.height += (0 - card.height) * ease;
      if (card.height < 0.003) card.height = 0; else busy = true;
      card.spot += (i - card.spot) * ease;
      if (Math.abs(i - card.spot) < 0.002) card.spot = i; else busy = true;
      this.#pose(card, card.spot - this.#place, i === this.at);
    });
    for (const card of this.#leaving) {
      card.height -= time * (calm() ? 99 : 4);
      if (card.height < -1) { card.node.remove(); this.#leaving.delete(card); }
      else { card.node.style.opacity = 1 + card.height; card.node.style.translate = `0 ${-card.height * 30}%`; busy = true; }
    }
    this.#frame = busy ? requestAnimationFrame(this.#tick) : 0;
  };

  #pose(card, depth, isFront) {
    const { node, height } = card;
    const isShown = depth < BEHIND && depth > -BEFORE;
    if (node.hidden === isShown) node.hidden = !isShown;
    if (!isShown) return;
    // The picture is only needed for records that are, or could soon be, in front.
    if (!card.hasFront && depth < 3) { card.hasFront = true; node.prepend(frontOf(card.record)); }

    const clamp = (value) => Math.min(1, Math.max(0, value));
    const fallen = clamp(-depth) ** 2 * (3 - 2 * clamp(-depth)), near = clamp(1 - Math.abs(depth));
    const behind = this.records.length - 1 - card.spot;
    const place = BACK + this.#fillers * TIGHT + Math.max(0, behind) * LOOSE;
    const pile = FLIPPED.z + 0.014 * Math.min(3, Math.max(0, -depth - 1));
    // The one that faces you stands up a little, so that you see the edges of those behind it.
    const transform = stand(
      place + (pile - place) * fallen, LEAN - near * 5 * (1 - fallen) + fallen * (FLIPPED.lean - LEAN), near * 0.03 + height * 0.7);
    if (transform === card.transform) return;
    card.transform = transform;
    node.style.transform = transform;
    node.style.opacity = height > 0 ? 1 - height : 1;
    node.style.zIndex = String(depth > -0.5 ? 100 - Math.round(depth * 4) : 200 + Math.round(-depth * 4));
    node.style.setProperty("--dark", (Math.min(0.35, Math.max(0, depth) * 0.12) + fallen * 0.3).toFixed(2));
    if (node.tabIndex !== (isFront ? 0 : -1)) node.tabIndex = isFront ? 0 : -1;
    node.toggleAttribute("aria-current", isFront);
  }
}
