import { pen as brush } from "../canvas";
import { clamp } from "../noise";
import type { Draft, Kind, Look, Stroke } from "./api";
import { el } from "./hands";
import { blankNote, blankPage, fit, fontOf, hands, inkOf, lengths, notes, pages, papersFor, pens, sheetOf, sign, strokes } from "./stationery";

/** A desk with papers, pens and a chair: where notes, reviews and letters are written. */

const MOST_STROKES = 80, MOST_POINTS = 4000;
const usual: Record<Kind, Look> = {
  note: { paper: "yellow", pen: "ballpoint", hand: "neat" }, review: { paper: "typing", pen: "felt", hand: "typed" }, letter: { paper: "cream", pen: "ballpoint", hand: "neat" },
};
const known = (kind: Kind, look: Partial<Look> | null): Look => ({
  paper: papersFor[kind].includes(look?.paper ?? "") ? look!.paper! : usual[kind].paper,
  pen: look?.pen && look.pen in pens ? look.pen : usual[kind].pen, hand: look?.hand && look.hand in hands ? look.hand : usual[kind].hand,
});
const lastLook = (kind: Kind) => { try { return known(kind, JSON.parse(localStorage.getItem(`critique-${kind}`) ?? "null")); } catch { return usual[kind]; } };
const keepLook = (kind: Kind, look: Look) => { try { localStorage.setItem(`critique-${kind}`, JSON.stringify(look)); } catch { /* only a convenience */ } };

export type Unfinished = Pick<Draft, "text" | "look" | "doodle"> & { title: string };
/** What someone began and didn't send, so that closing the desk by accident costs nothing. */
const unfinished = new Map<string, Unfinished>();
export const finished = (key: string) => unfinished.delete(key);

export interface Task { kind: Kind; key: string; me: string; heading: string; hint: string; button: string; before?: Unfinished }

/** Builds the desk. `done` gets what was written, and where the paper is. */
export function writer({ kind, key, me, heading, hint, button, before }: Task, done: (written: Unfinished, paper: HTMLElement) => void | Promise<void>) {
  const state: Unfinished = unfinished.get(key) ?? before ?? { text: "", title: "", look: lastLook(kind), doodle: [] };
  const isNote = kind === "note", root = el(`<section class="writing ${kind}">
    <h2></h2>
    <div class="blotter"></div>
    <div class="tools">
      <div class="mode" role="group" aria-label="What to do"><button data-mode="write" aria-pressed="true">Write</button><button data-mode="draw" aria-pressed="false">Draw</button><button class="undo" hidden>Undo line</button></div>
      <div class="papers" role="group" aria-label="Paper"></div>
      <div class="pens" role="group" aria-label="Pen"></div>
      <div class="hands" role="group" aria-label="Handwriting"></div>
      <div class="finish"><button class="done"></button><small></small></div>
    </div></section>`);
  // The heading has the title of an album or of a review, which anyone can write. As text, it can't become part of the page.
  root.querySelector("h2")!.textContent = heading;
  root.querySelector(".done")!.textContent = button;
  root.querySelector("small")!.textContent = hint;
  const $ = <T extends HTMLElement = HTMLElement>(what: string) => root.querySelector<T>(what)!;

  const paper = el(isNote ? `<div class="big-note"><canvas class="under"></canvas><textarea></textarea><canvas class="over"></canvas></div>`
    : `<article class="page">${kind === "review" ? `<textarea class="title" rows="1" maxlength="120" placeholder="A headline" aria-label="Headline"></textarea>` : ""}<textarea class="text" rows="8"></textarea>
       <div class="sketch"><canvas class="over"></canvas><span>Room for a drawing, or a proper signature</span></div><footer>${""}</footer></article>`);
  $(".blotter").append(paper);
  const text = paper.querySelector<HTMLTextAreaElement>("textarea:not(.title)")!, title = paper.querySelector<HTMLTextAreaElement>(".title"), over = paper.querySelector<HTMLCanvasElement>(".over")!, under = paper.querySelector<HTMLCanvasElement>(".under");
  text.maxLength = lengths[kind];
  text.value = state.text;
  text.setAttribute("aria-label", heading);
  text.placeholder = isNote ? "Say it." : kind === "letter" ? "Dear wall," : "It begins with a crackle…";
  if (title) title.value = state.title;
  const signature = paper.querySelector("footer");
  if (signature) signature.textContent = me;

  const W = 640; // how finely the canvases are painted
  let ratio = 1;
  const draw = () => {
    const { look } = state;
    paper.dataset.paper = look.paper; paper.dataset.hand = look.hand;
    paper.style.setProperty("--ink", inkOf(look.pen)); paper.style.setProperty("--font", fontOf(look.hand));
    paper.style.setProperty("--size", String((hands[look.hand] ?? hands.neat).size)); paper.style.setProperty("--line", String((hands[look.hand] ?? hands.neat).line));
    if (under) {
      const sheet = sheetOf(look.paper);
      ratio = sheet.height / sheet.width;
      paper.style.aspectRatio = `${sheet.width} / ${sheet.height}`;
      paper.style.setProperty("--wide", String(Math.min(1, 1 / ratio)));
      under.width = over.width = W; under.height = over.height = Math.round(W * ratio);
      const g = brush(under);
      blankNote(g, look.paper, W, W * ratio);
      sign(g, me, look, W, W * ratio);
      lay();
    } else {
      ratio = 0.36;
      over.width = 1000; over.height = 360;
    }
    paintDoodle();
  };
  const paintDoodle = () => {
    const g = brush(over);
    g.clearRect(0, 0, over.width, over.height);
    strokes(g, state.doodle, 0, 0, over.width, over.height);
    $(".undo").hidden = !state.doodle.length;
    paper.classList.toggle("drawn", !!state.doodle.length);
  };
  /** Writes as large as fits, the same as on the finished note. */
  const lay = () => {
    if (!under) { for (const area of [text, title]) if (area) { area.style.height = "0"; area.style.height = `${area.scrollHeight}px`; } return; }
    const k = paper.clientWidth / W, { size, line } = fit(brush(under), text.value || text.placeholder, state.look, W), sheet = sheetOf(state.look.paper);
    Object.assign(text.style, { fontSize: `${size * k}px`, lineHeight: `${line * k}px`, paddingTop: `${W * sheet.top * k}px`, paddingInline: `${W * sheet.side * k - 1}px` });
  };
  const keep = () => {
    state.text = text.value; state.title = title?.value.replace(/\n/g, " ") ?? "";
    if (state.text.trim() || state.title.trim() || state.doodle.length) unfinished.set(key, state); else unfinished.delete(key);
    const left = lengths[kind] - text.value.length;
    root.querySelector("small")!.textContent = left < lengths[kind] * 0.15 ? `Room for ${left} more characters` : hint;
    $<HTMLButtonElement>(".done").disabled = !(state.text.trim() || (kind !== "review" && state.doodle.length));
  };
  text.oninput = () => { lay(); keep(); };
  if (title) title.oninput = () => { lay(); keep(); };

  const choices = (where: string, names: string[], what: keyof Look, dress: (button: HTMLButtonElement, name: string) => void) => {
    for (const name of names) {
      const button = document.createElement("button");
      button.dataset.name = name;
      dress(button, name);
      button.onclick = () => { state.look = { ...state.look, [what]: name }; keepLook(kind, state.look); mark(); draw(); lay(); };
      $(where).append(button);
    }
    const mark = () => { for (const b of $(where).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.name === state.look[what])); };
    mark();
  };
  choices(".papers", papersFor[kind], "paper", (b, name) => { const of = notes[name] ?? pages[name], swatch = document.createElement("canvas");
    swatch.width = swatch.height = 132;
    if (isNote) { swatch.height = Math.round((132 * notes[name].height) / notes[name].width); blankNote(brush(swatch), name, 132, swatch.height); } else blankPage(brush(swatch), name, 132, 132);
    b.append(swatch); b.title = of.name; b.setAttribute("aria-label", of.name); });
  choices(".pens", Object.keys(pens), "pen", (b, name) => { b.style.setProperty("--ink", inkOf(name)); b.title = pens[name].name; b.setAttribute("aria-label", pens[name].name); });
  choices(".hands", Object.keys(hands), "hand", (b, name) => { b.textContent = hands[name].name; b.style.fontFamily = fontOf(name); });

  const mode = (name: string) => {
    root.dataset.mode = name;
    for (const b of root.querySelectorAll<HTMLElement>("[data-mode]")) if (b.tagName === "BUTTON") b.setAttribute("aria-pressed", String(b.dataset.mode === name));
    if (name === "write") text.focus({ preventScroll: true }); else over.scrollIntoView({ block: "nearest" });
  };
  for (const b of root.querySelectorAll<HTMLElement>("button[data-mode]")) b.onclick = () => mode(b.dataset.mode!);
  $(".undo").onclick = () => { state.doodle = state.doodle.slice(0, -1); paintDoodle(); keep(); };

  // Drawing. On a page, the space for it can always be drawn on.
  let stroke: Stroke | null = null;
  const at = (e: PointerEvent) => { const r = over.getBoundingClientRect(); return [clamp(Math.round(((e.clientX - r.left) / r.width) * 1000), 0, 1000), clamp(Math.round(((e.clientY - r.top) / r.height) * 1000), 0, 1000)]; };
  over.onpointerdown = (e) => {
    if (e.button || state.doodle.length >= MOST_STROKES || state.doodle.reduce((n, s) => n + s.line.length / 2, 0) >= MOST_POINTS) return;
    e.preventDefault();
    over.setPointerCapture(e.pointerId);
    stroke = { pen: state.look.pen, size: 2, line: at(e) };
    state.doodle = [...state.doodle, stroke];
    paintDoodle();
  };
  over.onpointermove = (e) => {
    if (!stroke) return;
    let points = state.doodle.reduce((n, s) => n + s.line.length / 2, 0);
    for (const one of e.getCoalescedEvents?.() ?? [e]) {
      const [x, y] = at(one), { line } = stroke;
      if (points < MOST_POINTS && Math.hypot(x - line[line.length - 2], (y - line[line.length - 1]) * ratio) > 5) { line.push(x, y); points++; }
    }
    paintDoodle();
  };
  over.onpointerup = over.onpointercancel = () => { stroke = null; keep(); };

  // A second click while the first is on its way would send it twice.
  let sending = false;
  $(".done").onclick = async () => {
    if (sending) return;
    sending = true;
    keep();
    try { await done({ ...state, text: state.text.trim() }, paper); } finally { sending = false; }
  };
  return {
    root,
    /** To be called once it is on the page, because writing is measured there. */
    begin() { draw(); lay(); keep(); mode("write"); const watch = new ResizeObserver(() => (paper.isConnected ? lay() : watch.disconnect())); watch.observe(paper); },
  };
}
