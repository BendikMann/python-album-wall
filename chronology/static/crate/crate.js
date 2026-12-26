import { Bin } from "./bin.js";
import { HUNG, judge } from "./clerk.js";
import { el, frontOf, layOver, move } from "./parts.js";
import { backOf, findRecords, hang, loadWall } from "./server.js";
import { StandInWall } from "./stand_in.js";
import { UndoTag } from "./undo_tag.js";

const TYPING_PAUSE = 250;
const THINKING_PAUSE = 900; // after that, someone who types has probably finished
const RETRY_PAUSE = 1500;
const pause = (time) => new Promise((resolve) => setTimeout(resolve, time));
let styles;

/**
 * Opens the crate over the page. documentation/crate.md describes the wall object.
 * @returns a promise that resolves when the crate is closed
 */
export async function openCrate({ wall, username } = {}) {
  styles ??= new Promise((resolve) => {
    const link = el("link", { rel: "stylesheet", href: new URL("crate.css", import.meta.url).href });
    link.onload = link.onerror = resolve;
    document.head.append(link);
  });
  const [json] = await Promise.all([wall ? null : loadWall(username), styles]);
  return new Promise((resolve) => new Crate(wall ?? new StandInWall(json), resolve));
}

/** Shows the tag for an album that was hung before this page was opened, if it can still be taken back. */
export async function offerUndo(wall, parent = document.body, onTakenBack) {
  const newest = wall.data().stacks.flatMap((s) => s.albums).filter((a) => a.undo_until)
    .sort((a, b) => b.undo_until.localeCompare(a.undo_until))[0];
  const left = newest ? new Date(newest.undo_until) - Date.now() : 0;
  return left > 0 ? new UndoTag({ album: newest, left, wall, parent, onTakenBack }) : null;
}

class Crate {
  #record = null; // the one in your hands
  #tag = null;
  #search = null;
  #typing = 0;
  #asked = null; // the query whose records are in the crate
  #digging = false; // more records for it may come
  #undoMinutes = 10;
  #turned = false;
  #busy = false;

  constructor(wall, onClose) {
    this.wall = wall;
    this.#build();
    this.#scene("browse");
    document.body.append(this.node);
    this.node.addEventListener("close", () => {
      this.#search?.abort();
      clearTimeout(this.#typing);
      this.#tag?.moveTo(document.body);
      this.node.remove();
      onClose();
    });
    this.node.showModal();
    this.input.focus();
    this.#look("");
    offerUndo(wall, this.node, this.#takenBack).then((tag) => (this.#tag = tag));
  }

  // ---- What is on the screen ----

  #build() {
    this.input = el("input", {
      id: "crate-query", type: "search", autocomplete: "off", spellcheck: false, maxLength: 200,
      placeholder: "album or band", enterKeyHint: "search",
    });
    this.status = el("p.crate-status", { role: "status" });
    this.card = el("form.crate-card", {}, el("label", { htmlFor: "crate-query" }, "Looking for"), this.input, this.status);
    this.card.onsubmit = (event) => event.preventDefault();

    this.tagTitle = el("strong");
    this.tagArtist = el("span");
    this.pull = el("button", { type: "button", onclick: () => this.#pullOut() }, "Pull it out");
    this.tagNode = el("div.crate-tag", { hidden: true },
      el("p", { "aria-live": "polite" }, this.tagTitle, this.tagArtist), this.pull);

    const records = el("div.crate-records", { role: "group", "aria-label": "Records in the crate" });
    this.binNode = el("div.crate-bin", {},
      records, el("div.crate-front", {}, el("span.crate-stamp", { "aria-hidden": "true" }, "LPs A–Z"), this.card, this.tagNode));
    this.bin = new Bin(records, { onTurn: () => this.#label(), onPull: () => this.#pullOut() });

    this.sleeve = el("div.crate-sleeve");
    this.hand = el("div.crate-hand", { hidden: true }, this.sleeve);
    this.turn = el("button.crate-turn", { type: "button", hidden: true, onclick: () => this.#turnOver() }, "Turn it over");

    this.remark = el("p.crate-remark");
    this.facts = el("p.crate-facts");
    this.answers = el("div.crate-answers");
    this.note = el("section.crate-note", { hidden: true, "aria-label": "The person behind the counter", tabIndex: -1 },
      this.remark, this.facts, this.answers);

    this.leave = el("button.crate-leave", { type: "button", onclick: () => this.node.close() }, "Back to the wall");
    this.node = el("dialog.crate", { "aria-label": "Add a record" },
      el("div.crate-room"), ...(this.wall.node ? [this.wall.node] : []),
      this.binNode, this.hand, this.turn, this.note, this.leave);
    this.node.classList.toggle("over-wall", !this.wall.node);

    this.input.oninput = () => {
      clearTimeout(this.#typing);
      this.#typing = setTimeout(() => this.#look(this.input.value), TYPING_PAUSE);
    };
    this.node.addEventListener("keydown", (event) => this.#key(event));
    this.node.addEventListener("cancel", (event) => {
      // Escape puts the record back first, and only then leaves.
      if (this.node.dataset.scene === "hold") { event.preventDefault(); this.#putBack(); }
    });
    this.hand.onclick = () => this.#turnOver();
    this.node.addEventListener("pointermove", (event) => {
      const x = event.clientX / innerWidth - 0.5, y = event.clientY / innerHeight - 0.5;
      this.sleeve.style.setProperty("--tilt-x", `${(-y * 14).toFixed(2)}deg`);
      this.sleeve.style.setProperty("--tilt-y", `${(x * 18).toFixed(2)}deg`);
    });
  }

  #scene(name) {
    this.node.dataset.scene = name;
    this.binNode.inert = name !== "browse";
    this.note.hidden = name === "browse";
    this.turn.hidden = name !== "hold";
  }

  #key(event) {
    // The 3D wall behind the crate listens for keys too.
    event.stopPropagation();
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.node.dataset.scene !== "browse") return;
    const typing = event.target === this.input;
    const steps = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 };
    if (!typing) Object.assign(steps, { ArrowRight: 1, ArrowLeft: -1 });
    if (event.key in steps) {
      event.preventDefault();
      const onRecord = event.target === this.bin.currentNode;
      this.bin.go(this.bin.at + steps[event.key]);
      if (onRecord) this.bin.currentNode.focus({ preventScroll: true });
    } else if (event.key === "Enter" && typing) {
      event.preventDefault();
      // Never pull out what an older search found.
      if (this.input.value.trim() === this.#asked) this.#pullOut();
      else { clearTimeout(this.#typing); this.#look(this.input.value, false); }
    }
  }

  #label() {
    const record = this.bin.current;
    this.tagNode.hidden = !record;
    if (!record) return;
    this.tagTitle.textContent = record.title;
    this.tagArtist.textContent = `${record.artist}, ${record.year}`;
  }

  // ---- Looking for a record ----

  /** @param typing the text may not be finished, as nobody pressed Enter */
  async #look(text, typing = true) {
    const query = text.trim();
    if ((query === this.#asked && !this.#digging) || query.length === 1) return;
    this.#search?.abort();
    const search = (this.#search = new AbortController());
    const isOld = () => search.signal.aborted;
    this.#asked = null;
    this.#digging = true;
    this.status.textContent = query ? "Digging…" : "";

    if (typing && query) {
      // A failure here says nothing, because the thorough search comes next.
      const quick = await findRecords(query, { typing: true, signal: search.signal }).catch(() => null);
      if (isOld()) return;
      if (quick?.records.length || quick?.finished) this.#fill(query, quick);
      if (quick?.finished) return;
      await pause(THINKING_PAUSE);
      if (isOld()) return;
    }
    for (let attempt = 1; ; attempt++) {
      try {
        const answer = await findRecords(query, { signal: search.signal });
        if (!isOld()) this.#fill(query, { ...answer, finished: true });
        return;
      } catch (error) {
        if (isOld()) return;
        if (attempt === 2) {
          this.#digging = false;
          this.status.textContent = this.#asked === query
            ? this.#found(query, this.bin.records.length) : `${error.message} Press Enter to look again.`;
          return;
        }
      }
      await pause(RETRY_PAUSE);
      if (isOld()) return;
    }
  }

  #fill(query, { records, undo_minutes, finished, guessed }) {
    // More records for the same search arrive around the one you are looking at.
    this.bin.fill(records, this.#asked === query);
    this.#asked = query;
    this.#digging = !finished;
    this.#undoMinutes = undo_minutes;
    this.status.textContent = guessed ? "Not a thing. Did you mean one of these?" : finished ? this.#found(query, records.length) : `${records.length} so far. Still digging…`;
  }

  #found(query, count) {
    if (!query) return count ? "These are up on other people's walls." : "Write down what you're after.";
    if (!count) return "Not in here. Try fewer words, or check the spelling.";
    return count === 1 ? "One. Must be it." : `${count} in the crate. Flip through.`;
  }

  // ---- Holding it ----

  async #pullOut() {
    const record = this.bin.current;
    if (!record || this.#busy) return;
    this.#busy = true;
    this.#record = record;
    this.#turned = false;
    this.sleeve.classList.remove("is-turned");
    const back = el("span.crate-face.crate-face-back");
    back.style.background = record.palette.background;
    this.sleeve.replaceChildren(frontOf(record), back);

    const from = this.bin.currentNode.getBoundingClientRect();
    this.bin.currentNode.classList.add("is-out");
    this.#ask(record);
    this.hand.hidden = false;
    this.#scene("hold");
    // slot() makes room on the wall, so that has to wait for a yes.
    this.wall.preview?.(record.year);
    this.note.focus({ preventScroll: true });
    await move(this.hand, [this.#as(from), { transform: "none" }], { duration: 620, easing: "cubic-bezier(.2,.9,.25,1)" });
    this.#busy = false;
  }

  /** The hand, moved and scaled so that it covers a rectangle. */
  #as(target, more = "") {
    const width = this.hand.offsetWidth, left = this.hand.offsetLeft, top = this.hand.offsetTop;
    const x = target.left + target.width / 2 - (left + width / 2), y = target.top + target.height / 2 - (top + width / 2);
    return { transform: `translate(${x}px, ${y}px) scale(${target.width / width}) ${more}` };
  }

  #ask(record) {
    const recent = remembered();
    const wall = this.wall.data();
    const { remark, yes, no } = judge(record, wall, { recent });
    remember([remark, ...recent].slice(0, 12));
    this.remark.textContent = remark;

    const previous = wall.stacks.find((s) => s.year === record.year)?.albums[0];
    this.facts.textContent = !yes ? "" :
      (previous ? `It goes in front of ${previous.title} as your ${record.year} favorite. ` : `It becomes your ${record.year} favorite. `) +
      `You have ${this.#undoMinutes} minutes to take it back. After that it stays for good.`;
    this.answers.replaceChildren(
      ...(yes ? [el("button.is-yes", { type: "button", onclick: () => this.#hang() }, yes)] : []),
      el("button", { type: "button", onclick: () => this.#putBack() }, no),
    );
  }

  #turnOver() {
    if (this.node.dataset.scene !== "hold" || this.#busy) return;
    this.#turned = !this.#turned;
    this.sleeve.classList.toggle("is-turned", this.#turned);
    this.turn.textContent = this.#turned ? "Turn it back" : "Turn it over";
    const back = this.sleeve.lastElementChild;
    if (this.#turned && !back.childElementCount) layOver(back, backOf(this.#record));
  }

  async #putBack() {
    if (this.#busy) return;
    this.#busy = true;
    this.#face();
    this.#scene("browse");
    const node = this.bin.currentNode;
    await move(this.hand, [{ transform: "none" }, this.#as(node.getBoundingClientRect())], { duration: 420, easing: "cubic-bezier(.5,0,.4,1)" });
    this.#emptyHand();
    this.input.focus({ preventScroll: true });
  }

  #face() {
    this.#turned = false;
    this.sleeve.classList.remove("is-turned");
    this.turn.textContent = "Turn it over";
  }

  #emptyHand() {
    this.bin.currentNode?.classList.remove("is-out");
    this.hand.hidden = true;
    for (const node of [this.hand, this.sleeve]) for (const animation of node.getAnimations()) animation.cancel();
    this.#record = null;
    this.#busy = false;
  }

  // ---- Hanging it ----

  async #hang() {
    if (this.#busy) return;
    this.#busy = true;
    const record = this.#record;
    const buttons = [...this.answers.children];
    for (const button of buttons) button.disabled = true;
    buttons[0].textContent = "Getting the ladder…";
    this.#face();

    let album;
    try {
      album = await hang(record);
    } catch (error) {
      this.remark.textContent = error.message;
      this.facts.textContent = "";
      for (const button of buttons) button.disabled = false;
      buttons[0].textContent = "Try again";
      this.#busy = false;
      return;
    }

    // While MusicBrainz is down the server doesn't know the year yet, but the search did.
    const placed = { ...album, year: album.year ?? record.year, title: album.title || record.title, artist: album.artist || record.artist };
    const left = album.undo_until ? new Date(album.undo_until) - new Date(album.added_at) : 0;
    const since = performance.now();
    this.#scene("hanging");
    const slot = (await Promise.resolve(this.wall.slot(placed.year)).catch(() => null)) ?? this.#middle();
    await move(this.hand, [
      { transform: "none" },
      { ...this.#as(slot, "rotate(-1.6deg)"), offset: 0.8, easing: "cubic-bezier(.5,0,.9,.6)" },
      this.#as(slot),
    ], { duration: 900, easing: "cubic-bezier(.4,0,.3,1)" });
    // The 3D wall has to print the cover first, so this one stays until that one is there.
    await this.wall.add(placed);
    await move(this.sleeve, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 });
    this.#emptyHand();

    this.remark.textContent = HUNG[Math.floor(Math.random() * HUNG.length)];
    this.facts.textContent = "";
    this.answers.replaceChildren(
      el("button.is-yes", { type: "button", onclick: () => this.node.close() }, "Admire it"),
      el("button", { type: "button", onclick: () => this.#another() }, "Add another"),
    );
    this.#scene("hung");
    this.answers.firstChild.focus({ preventScroll: true });
    if (left) {
      this.#tag = new UndoTag({
        album: placed, left: left - (performance.now() - since), wall: this.wall, parent: this.node, onTakenBack: this.#takenBack,
      });
    }
  }

  #middle() {
    const size = Math.min(innerWidth, innerHeight) * 0.4;
    return { left: (innerWidth - size) / 2, top: (innerHeight - size) / 2, width: size, height: size };
  }

  #another() {
    this.#scene("browse");
    this.input.focus({ preventScroll: true });
    this.input.select();
  }

  #takenBack = () => {
    if (this.node.isConnected && this.node.dataset.scene === "hung") this.#another();
  };
}

// Only so that the clerk doesn't repeat things, so it's fine when the browser doesn't allow it.
const KEY = "album-wall-remarks";
function remembered() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; }
}
function remember(remarks) {
  try { localStorage.setItem(KEY, JSON.stringify(remarks)); } catch { /* see above */ }
}
