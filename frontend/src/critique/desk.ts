import { pen as brush } from "../canvas";
import { rng } from "../noise";
import type { Elsewhere, Paper } from "./api";
import { el } from "./hands";
import { envelope } from "./room";
import { colorOf, creases, fontOf, hands, inkOf, noteCanvas, paintBall, paintPage, sheetOf, strokes } from "./stationery";
import { writer, type Task, type Unfinished } from "./write";

/** Everything that is held right in front of the eyes: notes, pages, envelopes, the desk for writing, and the inside of the bin. */

const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });
const calm = matchMedia("(prefers-reduced-motion: reduce)");
export interface Action { text: string; run(node: HTMLElement): void; quiet?: boolean }
/** A page in the reader, and what can be done with it. */
export interface Leaf {
  paper: Paper | (Elsewhere & { kind: "review" });
  notes: Paper[];
  /** Such as where it was found. */
  heading: string;
  actions: Action[];
}

const button = ({ text, run, quiet }: Action, node: () => HTMLElement) => { const b = document.createElement("button"); b.textContent = text; b.className = quiet ? "quiet-one" : ""; b.onclick = () => run(node()); return b; };

export class Desk {
  readonly dialog = el<HTMLDialogElement>(`<dialog class="desk"><button class="leave">Close</button><div class="on-desk"></div></dialog>`);
  private top = this.dialog.querySelector<HTMLElement>(".on-desk")!;
  private closed: (() => void) | undefined;
  /** Someone pulls at a note that is stuck to a page. */
  onGrab?: (note: Paper, node: HTMLElement, e: PointerEvent) => void;
  onNote?: (note: Paper, back: () => void) => void;
  /** A page is open, or nothing is any more. */
  onLeaf?: (paper: Paper | null) => void;

  constructor() {
    document.body.append(this.dialog);
    this.dialog.querySelector<HTMLElement>(".leave")!.onclick = () => this.close();
    this.dialog.addEventListener("close", () => { const { closed } = this; this.closed = undefined; this.top.replaceChildren(); this.onLeaf?.(null); closed?.(); });
    // A click beside everything puts it down. Not one that began on a paper, such as when selecting text.
    let began: EventTarget | null = null;
    this.dialog.addEventListener("pointerdown", (e) => { began = e.target; });
    this.dialog.addEventListener("click", (e) => { if (e.target === began && (e.target === this.dialog || e.target === this.top)) this.close(); });
  }
  get isOpen() { return this.dialog.open; }
  close() { if (this.dialog.open) this.dialog.close(); }
  private lay(label: string, what: HTMLElement[], closed?: () => void) {
    this.closed = closed;
    this.dialog.setAttribute("aria-label", label);
    this.top.replaceChildren(...what);
    this.top.scrollTop = 0;
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** One note, large enough to read. */
  note(note: Paper, actions: Action[], from?: DOMRect, closed?: () => void) {
    const sheet = sheetOf(note.look.paper), w = Math.min(420, innerWidth * 0.78, (innerHeight * 0.55 * sheet.width) / sheet.height);
    const paper = el(`<figure class="one-note"></figure>`), canvas = noteCanvas(note, w * Math.min(2, devicePixelRatio));
    canvas.style.width = `${w}px`;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", note.text || "A drawing");
    paper.append(canvas);
    const about = this.about(note, actions, () => canvas);
    this.lay(`Note from ${note.by.name}`, [paper, about], closed);
    about.querySelector("button")?.focus({ preventScroll: true });
    if (from && !calm.matches) {
      const to = canvas.getBoundingClientRect();
      canvas.animate([{ transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width}) rotate(${-note.spot.turn}rad)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.9,.3,1)" });
    }
  }
  private about(paper: Leaf["paper"], actions: Action[], node: () => HTMLElement) {
    const foot = el(`<div class="about"><p></p><div class="row"></div></div>`), who = "by" in paper ? paper.by : { name: paper.username, is_you: false, house: null };
    foot.querySelector("p")!.textContent = `${who.is_you ? "You" : who.name}${who.house ? `, house critic, ${who.house}` : ""}, ${date.format(new Date(paper.written_at))}`;
    foot.querySelector(".row")!.append(...actions.map((a) => button(a, node)));
    return foot;
  }

  /** Pages from a sleeve, or a letter. The first is on top, and the others wait behind it. */
  read(leaves: Leaf[], at = 0, closed?: () => void) {
    const leaf = leaves[at], page = this.page(leaf);
    this.onLeaf?.("by" in leaf.paper ? leaf.paper : null);
    const heading = el(`<p class="found"></p>`), flip = el(`<div class="flip"></div>`);
    heading.textContent = leaf.heading;
    if (leaves.length > 1) {
      const go = (text: string, to: number) => { const b = document.createElement("button"); b.textContent = text; b.disabled = !leaves[to]; b.onclick = () => { this.read(leaves, to, closed); this.top.querySelectorAll<HTMLElement>(".flip button")[to > at ? 1 : 0]?.focus(); }; return b; };
      flip.append(go("Page before", at - 1), Object.assign(document.createElement("span"), { textContent: `${at + 1} of ${leaves.length}` }), go("Next page", at + 1));
    }
    const pile = el(`<div class="pile"></div>`);
    leaves.slice(at + 1, at + 3).reverse().forEach((other, i, all) => { const under = el(`<i></i>`); under.style.background = colorOf({ kind: "review", look: other.paper.look }); under.style.rotate = `${(all.length - i) * 1.4 * (i % 2 ? -1 : 1)}deg`; pile.append(under); });
    pile.append(page);
    this.lay(leaf.heading, [heading, pile, this.about(leaf.paper, leaf.actions, () => page), flip], closed);
    if (!calm.matches) page.animate([{ transform: "translateY(60px) rotate(2.5deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 340, easing: "cubic-bezier(.2,.9,.3,1)" });
    return page;
  }

  private page({ paper, notes }: Leaf) {
    const { look } = paper, hand = hands[look.hand] ?? hands.neat, page = el(`<article class="page"><h2></h2><div class="text"></div><footer></footer></article>`);
    page.dataset.paper = look.paper; page.dataset.hand = look.hand;
    for (const [name, value] of [["--ink", inkOf(look.pen)], ["--font", fontOf(look.hand)], ["--size", hand.size], ["--line", hand.line]]) page.style.setProperty(String(name), String(value));
    const title = page.querySelector("h2")!;
    if (paper.title) title.textContent = paper.title; else title.remove();
    page.querySelector(".text")!.textContent = paper.text;
    const foot = page.querySelector("footer")!;
    foot.textContent = "by" in paper ? paper.by.name : paper.username;
    if ("doodle" in paper && paper.doodle.length) {
      const sketch = document.createElement("canvas");
      sketch.width = 1000; sketch.height = 360; sketch.className = "drawing";
      strokes(brush(sketch), paper.doodle, 0, 0, 1000, 360);
      sketch.setAttribute("role", "img"); sketch.setAttribute("aria-label", "A drawing");
      foot.before(sketch);
    }
    for (const note of notes) page.append(this.stuck(note));
    return page;
  }
  /** A note on a page. A tap reads it, and pulling takes it off. */
  stuck(note: Paper) {
    const node = el<HTMLButtonElement>(`<button class="on-page"></button>`), width = noteWidth(note.look.paper);
    node.setAttribute("aria-label", `Note from ${note.by.name}: ${note.text || "a drawing"}`);
    Object.assign(node.style, { left: `${(0.5 + note.spot.x) * 100}%`, top: `${(0.5 - note.spot.y) * 100}%`, width: `${width}px`, rotate: `${-note.spot.turn}rad` });
    node.append(noteCanvas(note, width * 2));
    let from: PointerEvent | null = null, dragged = false;
    node.onpointerdown = (e) => { from = e.button ? null : e; dragged = false; if (from) node.setPointerCapture(e.pointerId); };
    node.onpointermove = (e) => {
      if (!from || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < 6 || !note.yours_to_move) return;
      from = null; dragged = true;
      if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
      this.onGrab?.(note, node, e);
    };
    node.onpointerup = node.onpointercancel = () => { from = null; };
    node.style.touchAction = note.yours_to_move ? "none" : "";
    node.onclick = () => { if (!dragged) this.onNote?.(note, () => {}); };
    return node;
  }

  /** A sealed letter: it lies there until someone breaks the seal. */
  async unseal(letter: Paper, owner: string, opened: () => void): Promise<boolean> {
    const stage = el(`<div class="envelope"><canvas class="face"></canvas><div class="back"><i class="inside"></i><i class="slip"></i><i class="fold"></i><i class="flap"></i><button class="seal">Open</button></div></div>`);
    const face = stage.querySelector("canvas")!, words = el(`<div class="about"><p></p><div class="row"></div></div>`), color = colorOf(letter);
    face.width = 900; face.height = 600;
    envelope(brush(face), owner, letter, 900, 600);
    stage.style.setProperty("--paper-color", color);
    words.querySelector("p")!.textContent = `A letter from ${letter.by.name}. Only you can open it.`;
    return new Promise((done) => {
      const turn = document.createElement("button");
      turn.textContent = "Turn it over";
      turn.onclick = () => { stage.classList.add("over"); turn.remove(); stage.querySelector<HTMLElement>(".seal")!.focus(); };
      words.querySelector(".row")!.append(turn);
      face.onclick = () => turn.click();
      stage.querySelector<HTMLElement>(".seal")!.onclick = async () => {
        opened();
        stage.classList.add("open");
        await new Promise((r) => setTimeout(r, calm.matches ? 0 : 850));
        if (stage.isConnected) { this.closed = undefined; done(true); }
      };
      this.lay(`Letter from ${letter.by.name}`, [stage, words], () => done(false));
      turn.focus();
    });
  }

  write(task: Task, done: (written: Unfinished, paper: HTMLElement) => void | Promise<void>, closed?: () => void) {
    const { root, begin } = writer(task, done);
    this.lay(task.heading, [root], closed);
    begin();
  }
  /** A few words, and what can be done about them. */
  say(heading: string, text: string, actions: Action[]) {
    const box = el(`<section class="slip-of-paper"><h2></h2><p></p><div class="row"></div></section>`);
    box.querySelector("h2")!.textContent = heading; box.querySelector("p")!.textContent = text;
    box.querySelector(".row")!.append(...actions.map((a) => button(a, () => box)));
    this.lay(heading, [box]);
  }

  // ---- The bin --------------------------------------------------------------------------------

  /** Looks into the bin. Papers can be pushed aside, flattened out again, put back, or taken out for good. */
  rummage(papers: Paper[], what: { label(p: Paper): string; restore(p: Paper): Promise<boolean>; empty(): Promise<boolean> }, closed: () => void) {
    const left = [...papers], root = el(`<section class="rummage"><h2>Your bin</h2><div class="basket"><div class="heap"></div></div><p class="hint"></p><div class="row"></div></section>`);
    const heap = root.querySelector<HTMLElement>(".heap")!, hint = root.querySelector<HTMLElement>(".hint")!, row = root.querySelector<HTMLElement>(".row")!;
    const out = document.createElement("button");
    out.textContent = "Take the trash out";
    const tell = () => {
      hint.textContent = left.length ? "Push them aside, and tap one to flatten it out. Nobody else sees what's in here." : "Empty. You must like everything.";
      out.hidden = !left.length;
      row.replaceChildren(out);
    };
    let height = 1;
    const balls = left.map((paper, i) => {
      const node = el<HTMLButtonElement>(`<button class="crushed"><canvas width="220" height="220"></canvas></button>`), random = rng(paper.id * 17 + 3), a = i * 2.4 + random(), r = Math.sqrt((i + 0.6) / Math.max(left.length, 5)) * 33;
      paintBall(brush(node.firstElementChild as HTMLCanvasElement), colorOf(paper), paper.id, 220);
      let x = 50 + Math.cos(a) * r, y = 50 + Math.sin(a) * r, moved = 0, turn = random() * 360;
      const set = () => { node.style.left = `${x}%`; node.style.top = `${y}%`; node.style.rotate = `${turn}deg`; };
      set();
      node.setAttribute("aria-label", `Crumpled ${what.label(paper)}`);
      node.onpointerdown = (e) => { node.setPointerCapture(e.pointerId); moved = 0; node.style.zIndex = String(++height); };
      node.onpointermove = (e) => {
        if (!node.hasPointerCapture(e.pointerId)) return;
        const box = heap.getBoundingClientRect();
        moved += Math.abs(e.movementX) + Math.abs(e.movementY);
        x += (e.movementX / box.width) * 100; y += (e.movementY / box.height) * 100; turn += e.movementX * 0.7;
        const far = Math.hypot(x - 50, y - 50);
        if (far > 40) { x = 50 + ((x - 50) * 40) / far; y = 50 + ((y - 50) * 40) / far; }
        set();
      };
      node.onclick = () => { if (moved < 8) flatten(paper, node); };
      heap.append(node);
      return node;
    });
    const flatten = (paper: Paper, ball: HTMLElement) => {
      const flat = el(`<div class="flattened"></div>`), w = Math.min(330, innerWidth * 0.76), canvas = paper.kind === "note" ? noteCanvas(paper, w * 2) : pageCanvas(paper, w * 2), folds = document.createElement("canvas");
      folds.width = canvas.width; folds.height = canvas.height;
      creases(brush(folds), paper.id, folds.width, folds.height);
      canvas.style.width = folds.style.width = `${w}px`;
      canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `${paper.by.name}: ${paper.title} ${paper.text}`);
      const words = el(`<p></p>`), buttons = el(`<div class="row"></div>`), paperStack = el(`<div class="creased"></div>`);
      words.textContent = `${what.label(paper)[0].toUpperCase()}${what.label(paper).slice(1)}`;
      paperStack.append(canvas, folds);
      const back = () => { flat.remove(); root.classList.remove("reading-one"); };
      const save = button({ text: "Put it back where it was", run: async () => { save.disabled = true; if (await what.restore(paper)) { left.splice(left.indexOf(paper), 1); ball.remove(); back(); tell(); (heap.querySelector<HTMLElement>("button") ?? this.dialog.querySelector<HTMLElement>(".leave"))?.focus(); } else save.disabled = false; } }, () => flat);
      buttons.append(save, button({ text: "Drop it back in", quiet: true, run: () => { back(); ball.focus(); } }, () => flat));
      flat.append(paperStack, words, buttons);
      root.classList.add("reading-one");
      root.append(flat);
      save.focus();
      if (!calm.matches) paperStack.animate([{ transform: "scale(.2) rotate(-50deg)", clipPath: "circle(38%)" }, { transform: "scale(.75) rotate(8deg)", clipPath: "circle(55%)", offset: 0.55 }, { transform: "none", clipPath: "circle(75%)" }], { duration: 420, easing: "ease-out" });
    };
    out.onclick = () => {
      const sure = document.createElement("button"), no = document.createElement("button");
      hint.textContent = `${left.length === 1 ? "One paper" : `${left.length} papers`}, gone for good. Nobody can fish them out of the truck.`;
      sure.textContent = "Take it out"; no.textContent = "Keep digging"; no.className = "quiet-one";
      no.onclick = () => { tell(); out.focus(); };
      sure.onclick = async () => {
        sure.disabled = no.disabled = true;
        if (!(await what.empty())) return tell();
        row.replaceChildren();
        if (!calm.matches) { // the bag is pulled up around them
          for (const b of balls) b.animate([{}, { left: "50%", top: "50%" }], { duration: 380, fill: "forwards", easing: "ease-in" });
          root.classList.add("bagged");
          await new Promise((r) => setTimeout(r, 1350));
        }
        this.close();
      };
      row.replaceChildren(sure, no);
      sure.focus();
    };
    tell();
    this.lay("Your bin", [root], closed);
  }
}

/** How wide a note is on a page. */
export const noteWidth = (paper: string) => (sheetOf(paper).width / 0.27) * Math.min(132, innerWidth * 0.3);
/** A page as a picture, for when it is found in the bin. Long ones are cut off at the end of the paper. */
function pageCanvas(paper: Paper, w: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = Math.round(w * 1.3);
  paintPage(brush(canvas), paper, canvas.width, canvas.height);
  return canvas;
}
