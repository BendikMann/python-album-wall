import { calm, el, frontOf } from "./parts.js";

const BEHIND = 13, FLIPPED = 5;

/** The records standing in the crate. `at` is the one facing you; those before it have been flipped towards you. */
export class Bin {
  records = [];
  at = 0;
  #place = 0; // follows `at`, with fractions while a record is falling
  #cards = [];
  #leaving = new Set();
  #frame = 0;
  #last = 0;
  #wheel = 0;

  constructor(node, { onTurn, onPull }) {
    this.node = node;
    this.onTurn = onTurn;
    this.onPull = onPull;
    this.#listen();
  }

  get current() { return this.records[this.at]; }
  get currentNode() { return this.#cards[this.at]?.node; }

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
      frontOf(record), el("span.crate-face.crate-face-back"), el("span.crate-shade"));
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
    addEventListener("pointermove", (event) => {
      if (!start || !event.buttons) { start = null; return; }
      // Pulling a record towards you is down on the screen. Sideways works too, as people swipe like that.
      const down = event.clientY - start.y, left = start.x - event.clientX;
      const way = Math.abs(down) > Math.abs(left) ? down : left;
      if (Math.abs(way) > 10) this.#dragged = true;
      if (this.#dragged) this.go(start.at + Math.trunc(way / 42));
    });
    addEventListener("pointerup", () => (start = null));
  }

  #wake() {
    if (this.#frame) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = (now) => {
    const time = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    const ease = calm() ? 1 : 1 - Math.exp(-time * 11);
    this.#place += (this.at - this.#place) * ease;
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
      else { card.node.style.opacity = 1 + card.height; card.node.style.translate = `0 ${-card.height * 60}%`; busy = true; }
    }
    this.#frame = busy ? requestAnimationFrame(this.#tick) : 0;
  };

  #pose({ node, height }, depth, isFront) {
    const shown = depth < BEHIND && depth > -FLIPPED;
    node.hidden = !shown;
    if (node.tabIndex !== (isFront ? 0 : -1)) node.tabIndex = isFront ? 0 : -1;
    node.toggleAttribute("aria-current", isFront);
    if (!shown) return;
    // Those behind lean back. A flipped one falls towards you and rests against the front of the crate.
    const fallen = Math.min(1, Math.max(0, -depth));
    const pile = Math.max(0, -depth - 1);
    const angle = depth >= 0 ? 7 : 7 - 75 * fallen * fallen * (3 - 2 * fallen) + pile * 2;
    const z = depth >= 0 ? -depth * 0.125 : 0.05 * fallen + pile * -0.02;
    const nudge = isFront && depth < 0.4 ? 0.02 : 0;
    node.style.opacity = height > 0 ? 1 - height : 1;
    node.style.zIndex = String(100 - Math.round(depth * 4));
    node.style.transform =
      `translateY(calc(var(--size) * ${(-height * 0.9 - nudge).toFixed(4)})) translateZ(calc(var(--size) * ${z.toFixed(4)})) rotateX(${angle.toFixed(2)}deg)`;
    node.style.setProperty("--dark", Math.min(0.78, Math.max(0, depth) * 0.09 + fallen * 0.35).toFixed(3));
  }
}
