import type { Paper, Spot } from "./api";
import { colorOf, lighter, noteCanvas, paintBall, sheetOf, type Written } from "./stationery";
import { pen } from "../canvas";
import { clamp } from "../noise";

/** What people do with a note between their fingers: carry it, turn it, stick it, and crush it over the bin. */

/** Something that notes can be stuck to, as it is on the page now. */
export interface Target {
  /** How wide a sheet is there, in pixels. */
  width(paper: string): number;
  /** How far it is turned itself, clockwise. */
  turn(): number;
  at(left: number, top: number): { x: number; y: number } | null;
  /** Its middle. */
  middle(): { left: number; top: number };
}
export interface Held { left: number; top: number; width: number; turn: number }
export type Outcome = { spot: Spot } | "bin" | null;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const el = <T extends HTMLElement = HTMLElement>(html: string) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild as T; };
/** An open dialog covers everything else, so things have to be put in it to be seen. */
const layer = () => document.querySelector<HTMLElement>("dialog[open]") ?? document.body;
const played = (a: Animation) => a.finished.then(() => {}, () => {});
export const reach = (spot: { x: number; y: number } | null) => !!spot && Math.abs(spot.x) <= 0.56 && Math.abs(spot.y) <= 0.56;

/** A note in the air. `left` and `top` are its middle. */
class Loose implements Held {
  readonly node: HTMLElement;
  left = 0; top = 0; width = 0; turn = 0; up = 1;
  constructor(readonly note: Written, start: Held) {
    this.node = el(`<div class="loose"></div>`);
    this.node.append(noteCanvas(note, Math.min(700, Math.max(200, start.width * 1.4) * Math.min(2, devicePixelRatio))));
    Object.assign(this, start);
    layer().append(this.node);
    this.draw();
  }
  draw() {
    const sheet = sheetOf(this.note.look.paper);
    Object.assign(this.node.style, { width: `${this.width}px`, height: `${(this.width * sheet.height) / sheet.width}px`, transform: `translate(${this.left}px, ${this.top}px) translate(-50%, -50%) rotate(${this.turn}rad) scale(${this.up})` });
  }
  /** Moves by itself, such as back to where it was. */
  async glide(to: Partial<Held & { up: number }>, ms = 260) {
    const from = this.node.style.transform, width = this.node.style.width, height = this.node.style.height;
    Object.assign(this, to);
    this.draw();
    if (calm.matches) return;
    await played(this.node.animate([{ transform: from, width, height }, { transform: this.node.style.transform, width: this.node.style.width, height: this.node.style.height }], { duration: ms, easing: "cubic-bezier(.3,.8,.3,1)" }));
  }
  get center() { return { left: this.left, top: this.top }; }
}

/** The bin that comes within reach as soon as there is something to throw away. */
export class NearBin {
  private node = el(`<div class="near-bin" aria-hidden="true">
    <svg viewBox="0 0 120 130"><ellipse cx="60" cy="22" rx="52" ry="15" fill="#120c08"/><ellipse cx="60" cy="22" rx="52" ry="15" fill="none" stroke="#7d5c33" stroke-width="4"/></svg>
    <svg viewBox="0 0 120 130"><defs><pattern id="weave" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#35261b"/><path d="M0 0H9M0 0V9" stroke="#8a6638" stroke-width="2.2"/></pattern></defs>
      <path d="M8 22A52 15 0 0 0 112 22L98 118A38 9 0 0 1 22 118Z" fill="url(#weave)"/><path d="M8 22A52 15 0 0 0 112 22L98 118A38 9 0 0 1 22 118Z" fill="url(#bin-shade)"/>
      <defs><linearGradient id="bin-shade"><stop offset="0" stop-opacity=".55"/><stop offset=".35" stop-opacity="0"/><stop offset="1" stop-opacity=".6"/></linearGradient></defs>
      <path d="M8 22A52 15 0 0 0 112 22" fill="none" stroke="#c0924f" stroke-width="4.5"/></svg></div>`);
  show() { if (this.node.parentElement !== layer()) layer().append(this.node); void this.node.offsetWidth; this.node.classList.add("near"); }
  hide() { this.node.classList.remove("near", "ready"); setTimeout(() => { if (!this.node.classList.contains("near")) this.node.remove(); }, 400); }
  over(left: number, top: number) {
    const b = this.node.getBoundingClientRect(), over = left > b.left - 45 && left < b.right + 45 && top > b.top - 70;
    this.node.classList.toggle("ready", over);
    return over;
  }
  /** Crushes something on the page and throws it in. */
  async toss(node: HTMLElement, color: string, seed: number, from: Held) {
    this.show();
    this.node.classList.add("ready");
    const S = clamp(from.width * 0.42, 46, 92), ball = document.createElement("canvas");
    ball.width = ball.height = 184; ball.className = "ball";
    ball.style.width = ball.style.height = `${S}px`;
    paintBall(pen(ball), color, seed, 184);
    this.node.insertBefore(ball, this.node.lastElementChild);
    if (calm.matches) { node.remove(); ball.remove(); this.hide(); return; }
    // It crumples: corners fold in, one after the other, and then only a ball is left.
    const n = 14, square = (i: number) => { const a = (i / n) * Math.PI * 2, k = Math.min(1 / Math.abs(Math.cos(a) || 1e-6), 1 / Math.abs(Math.sin(a) || 1e-6)); return [50 + Math.cos(a) * 50 * k, 50 + Math.sin(a) * 50 * k]; };
    const shape = (crushed: number) => `polygon(${Array.from({ length: n }, (_, i) => { const [x, y] = square(i), r = 1 - crushed * (0.3 + ((Math.sin(seed + i * 5.1) + 1) / 2) * 0.45); return `${(50 + (x - 50) * r).toFixed(1)}% ${(50 + (y - 50) * r).toFixed(1)}%`; }).join(",")})`;
    const base = node.style.transform || "none", small = S / from.width;
    const crush = node.animate([
      { clipPath: shape(0), transform: base, filter: "brightness(1)" },
      { clipPath: shape(0.45), transform: `${base} rotate(-9deg) scale(${(0.6 + small * 0.4).toFixed(2)}, ${(0.45 + small * 0.4).toFixed(2)})`, filter: "brightness(.86) contrast(1.2)", offset: 0.5 },
      { clipPath: shape(0.9), transform: `${base} rotate(24deg) scale(${(small * 1.5).toFixed(2)})`, filter: "brightness(.8) contrast(1.3)", opacity: 1, offset: 0.9 },
      { clipPath: shape(1), transform: `${base} rotate(30deg) scale(${(small * 1.3).toFixed(2)})`, opacity: 0 },
    ], { duration: 420, easing: "ease-in", fill: "forwards" });
    const b = this.node.getBoundingClientRect(), x0 = from.left - b.left, y0 = from.top - b.top, x1 = b.width / 2, y1 = b.height * 0.2, high = Math.min(y0, y1) - 90 - Math.abs(x1 - x0) * 0.12;
    const at = (x: number, y: number, turn: number, scale = 1) => ({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${turn}deg) scale(${scale})` });
    ball.animate([{ ...at(x0, y0, -40, 1.25), opacity: 0 }, { ...at(x0, y0, 0, 1), opacity: 1 }], { duration: 170, delay: 280, fill: "both" });
    await played(crush);
    node.remove();
    const arc = Array.from({ length: 13 }, (_, i) => { const t = i / 12, u = 1 - t, midX = (x0 + x1) / 2; return at(u * u * x0 + 2 * u * t * midX + t * t * x1, u * u * y0 + 2 * u * t * high + t * t * y1, t * 420, 1 - t * 0.12); });
    await played(ball.animate(arc, { duration: 470, easing: "cubic-bezier(.35,.1,.7,.9)", fill: "forwards" }));
    this.node.animate([{ transform: "none" }, { transform: "rotate(-4deg)" }, { transform: "rotate(3deg)" }, { transform: "none" }], { duration: 300 });
    await played(ball.animate([at(x1, y1, 420, 0.88), at(x1, b.height * 0.55, 460, 0.8)], { duration: 170, easing: "ease-in", fill: "forwards" }));
    ball.remove();
    this.hide();
  }
}

export const bin = new NearBin();
/** Whether something is in the air. The wall leaves the keys alone then. */
export let busy = false;

/** Throws away something that was just being read. */
export async function crush(node: HTMLElement, paper: Paper) {
  const r = node.getBoundingClientRect();
  await bin.toss(node, colorOf(paper), paper.id, { left: r.left + r.width / 2, top: Math.min(r.top + r.height / 2, innerHeight * 0.6), width: Math.min(r.width, 300), turn: 0 });
}

const spotOf = (loose: Loose, target: Target): Spot | null => {
  const at = target.at(loose.left, loose.top);
  return at && reach(at) ? { ...at, turn: -(loose.turn - target.turn()) } : null;
};
/** Presses it on, with a thumb over the glue. */
async function press(loose: Loose) { await loose.glide({ up: 1 }, 130); if (!calm.matches) await played(loose.node.animate([{ filter: "brightness(1.12)" }, { filter: "brightness(1)" }], 120)); }

/** Someone pulled a note off with a finger that is still down. Follows it until they let go. */
export async function carry(note: Paper, from: Held, e: PointerEvent, target: Target): Promise<{ outcome: Outcome; done(): void }> {
  busy = true;
  const loose = new Loose(note, from), dx = from.left - e.clientX, dy = from.top - e.clientY;
  let last = e.clientX;
  bin.show();
  if (!calm.matches) loose.node.animate([{ filter: "drop-shadow(0 1px 1px rgb(0 0 0 / .4))" }, { filter: "drop-shadow(0 14px 12px rgb(0 0 0 / .45))" }], { duration: 180 });
  loose.up = 1.12;
  const follow = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    loose.left = e.clientX + dx; loose.top = e.clientY + dy;
    loose.turn = from.turn + clamp((e.clientX - last) * 0.012, -0.22, 0.22); // it trails behind the finger
    last += (e.clientX - last) * 0.35;
    loose.draw();
    bin.over(e.clientX, e.clientY);
  }, id = e.pointerId;
  follow(e);
  const end = await new Promise<PointerEvent | null>((done) => {
    const stop = (e: PointerEvent) => { if (e.pointerId !== id) return; for (const [name, f] of all) removeEventListener(name, f as EventListener); done(e.type === "pointercancel" ? null : e); };
    const all = [["pointermove", follow], ["pointerup", stop], ["pointercancel", stop]] as const;
    for (const [name, f] of all) addEventListener(name, f as EventListener);
  });
  busy = false;
  loose.turn = from.turn;
  const done = () => loose.node.remove();
  if (end && bin.over(end.clientX, end.clientY)) {
    await bin.toss(loose.node, colorOf(note), note.id, loose);
    return { outcome: "bin", done };
  }
  bin.hide();
  const spot = end && spotOf(loose, target);
  if (spot) { await press(loose); return { outcome: { spot }, done }; }
  await loose.glide({ ...from, up: 1 });
  return { outcome: null, done };
}

/** Lets someone find a place for a note at their leisure, with a finger, a mouse or the keyboard. */
export async function place(note: Written, from: Held, target: Target, words = "Stick it here"): Promise<{ outcome: Outcome; done(): void }> {
  busy = true;
  const middle = target.middle(), loose = new Loose(note, from);
  const bar = el(`<div class="placing" role="group" aria-label="Where to stick it">
    <p>Drag it where you want it. Turn it with the handle.</p>
    <div><button data-turn="-1" aria-label="Turn left">↺</button><button data-turn="1" aria-label="Turn right">↻</button><button class="stick">${words}</button><button class="cancel">Not here</button></div></div>`);
  const handle = el(`<i class="twist" aria-hidden="true">↻</i>`);
  loose.node.append(handle);
  loose.node.classList.add("placing-note");
  loose.node.tabIndex = 0;
  loose.node.setAttribute("role", "img");
  loose.node.setAttribute("aria-label", "Your note. Arrow keys move it, the comma and period keys turn it, and Enter sticks it.");
  const within = layer();
  within.append(bar);
  document.body.classList.add("placing-now");
  await loose.glide({ ...middle, width: target.width(note.look.paper), turn: target.turn() - 0.06, up: 1.08 }, 380);
  loose.node.focus({ preventScroll: true });

  const touches = new Map<number, { x: number; y: number }>();
  let twisting = false;
  const angle = () => { const [a, b] = [...touches.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
  const down = (e: PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    twisting = e.target === handle;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    loose.node.focus({ preventScroll: true });
  };
  const move = (e: PointerEvent) => {
    const was = touches.get(e.pointerId);
    if (!was) return;
    if (twisting) loose.turn = Math.atan2(e.clientY - loose.top, e.clientX - loose.left) - twistBase();
    else if (touches.size === 2) { const before = angle(); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); loose.turn += angle() - before; loose.left += (e.clientX - was.x) / 2; loose.top += (e.clientY - was.y) / 2; }
    else { loose.left += e.clientX - was.x; loose.top += e.clientY - was.y; }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    settle();
  };
  /** The handle is at the upper right corner. */
  const twistBase = () => { const { height, width } = sheetOf(note.look.paper); return Math.atan2(-height, width); };
  const settle = () => { loose.draw(); loose.node.classList.toggle("nowhere", !spotOf(loose, target)); };
  const lift = (e: PointerEvent) => { touches.delete(e.pointerId); if (!touches.size) twisting = false; };
  const wheel = (e: WheelEvent) => { e.preventDefault(); e.stopPropagation(); loose.turn += clamp(e.deltaY, -60, 60) * 0.0022; settle(); };
  loose.node.addEventListener("pointerdown", down);
  loose.node.addEventListener("wheel", wheel, { passive: false });
  addEventListener("pointermove", move); addEventListener("pointerup", lift); addEventListener("pointercancel", lift);

  const outcome = await new Promise<Outcome>((done) => {
    const stick = () => { const spot = spotOf(loose, target); if (spot) done({ spot }); else loose.node.animate([{ translate: "0" }, { translate: "-6px" }, { translate: "6px" }, { translate: "0" }], 200); };
    bar.querySelector<HTMLElement>(".stick")!.onclick = stick;
    bar.querySelector<HTMLElement>(".cancel")!.onclick = () => done(null);
    for (const b of bar.querySelectorAll<HTMLElement>("[data-turn]")) b.onclick = () => { loose.turn += Number(b.dataset.turn) * 0.1; settle(); };
    const key = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 24 : 6, onButton = (e.target as HTMLElement).tagName === "BUTTON";
      const keys: Record<string, () => void> = {
        ArrowLeft: () => (loose.left -= step), ArrowRight: () => (loose.left += step), ArrowUp: () => (loose.top -= step), ArrowDown: () => (loose.top += step),
        ",": () => (loose.turn -= 0.05), ".": () => (loose.turn += 0.05), Escape: () => done(null), ...(onButton ? {} : { Enter: stick }),
      };
      if (!keys[e.key]) return;
      e.preventDefault(); e.stopPropagation();
      keys[e.key](); settle();
    };
    bar.addEventListener("keydown", key); loose.node.addEventListener("keydown", key);
    // A click beside the page or Escape closes the desk, with the note and these buttons in it. That is a no too.
    if (within instanceof HTMLDialogElement) {
      if (within.open) within.addEventListener("close", () => done(null), { once: true }); else done(null);
    }
  });
  removeEventListener("pointermove", move); removeEventListener("pointerup", lift); removeEventListener("pointercancel", lift);
  handle.remove(); bar.remove();
  document.body.classList.remove("placing-now");
  busy = false;
  if (outcome) await press(loose);
  else { if (!calm.matches) await played(loose.node.animate([{ opacity: 1 }, { opacity: 0 }], 160)); loose.node.remove(); }
  return { outcome, done: () => loose.node.remove() };
}
export { el, layer, lighter };
