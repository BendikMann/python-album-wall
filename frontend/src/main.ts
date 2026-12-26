import "./ui.css";
import { loadWall, saveSetting, type Wall } from "./data";
import { loadFonts } from "./fonts";
import { styles } from "./rooms";
import { AlbumWall, type Held, type Mode } from "./wall";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const page = document.body, host = $("wall");

const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });
const day = (iso: string) => date.format(new Date(iso));

/** The address can name a style and a view, such as #loft-display or #bar-still. */
function fromAddress(): { style?: string; mode: Mode } {
  const words = location.hash.slice(1).split("-");
  return {
    style: words.find((w) => styles.some((s) => s.id === w)),
    mode: words.includes("still") ? "still" : words.includes("display") ? "display" : "wall",
  };
}

function remembered(): string | null {
  try { return localStorage.getItem("album-wall-style"); } catch { return null; }
}

async function start() {
  let data: Wall;
  try {
    [data] = await Promise.all([loadWall(host.dataset.src), loadFonts()]);
  } catch (error) {
    return say(error instanceof Error ? error.message : "The wall could not be loaded.");
  }

  let wall: AlbumWall;
  try {
    wall = new AlbumWall($<HTMLCanvasElement>("view"), data, { held: showHeld, exitDisplay: () => display("wall") });
  } catch {
    return say("This wall is drawn in 3D, and this browser has WebGL turned off or doesn't support it.");
  }

  // The same stacks as buttons, for keyboards and screen readers.
  const list = $("stacks");
  data.stacks.forEach((stack, i) => {
    const button = document.createElement("button"), top = stack.albums[0];
    button.textContent = `${stack.year}: ${top.title} by ${top.artist}${stack.albums.length > 1 ? `, with ${stack.albums.length - 1} older behind it` : ""}`;
    button.onfocus = () => wall.lookAt(i);
    button.onclick = () => { wall.take(i); $("turn").focus(); };
    const item = document.createElement("li");
    item.append(button);
    list.append(item);
  });

  // The room is part of the owner's wall, so visitors see it as it was left.
  const picker = $("styles");
  picker.hidden = !!host.dataset.src && !data.owner.is_you;
  for (const style of styles) {
    const button = document.createElement("button");
    button.textContent = style.name;
    button.dataset.style = style.id;
    button.onclick = () => choose(style.id);
    picker.append(button);
  }
  function choose(id: string) {
    wall.setStyle(id);
    paint(id);
    if (host.dataset.src) saveSetting(id);
    else try { localStorage.setItem("album-wall-style", id); } catch { /* only a convenience */ }
  }
  function paint(id: string) {
    page.dataset.style = id;
    for (const b of picker.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.style === id));
  }

  let holding: Held | null = null;
  function showHeld(held: Held | null) {
    const from = holding;
    holding = held;
    page.classList.toggle("holding", !!held);
    if (!held) {
      if (from && page.dataset.mode === "wall" && $("hand").contains(document.activeElement))
        (list.children[data.stacks.findIndex((s) => s.albums.includes(from.album))]?.firstChild as HTMLElement)?.focus();
      return;
    }
    const { album, place, count, next } = held;
    $("title").textContent = album.title;
    $("artist").textContent = album.artist;
    $("story").textContent = next
      ? `${album.year} favorite from ${day(album.added_at)} until ${day(next.added_at)}`
      : `${album.year} favorite since ${day(album.added_at)}`;
    $("depth").textContent = count > 1 ? `${place + 1} of ${count} in this stack` : "";
    $("open").hidden = !album.gatefold;
    $("open").textContent = held.open ? "Fold closed" : "Open";
    $("record").textContent = held.pulled ? "Slide record in" : "Slide record out";
    $("flip").hidden = count < 2;
    $<HTMLButtonElement>("older").disabled = place === count - 1;
    $<HTMLButtonElement>("newer").disabled = place === 0;
  }

  const stepBack = () => {
    wall.steppedBack = !wall.steppedBack;
    $("back").textContent = wall.steppedBack ? "Step closer" : "Step back";
  };
  let awake: { release(): Promise<void> } | null = null;
  async function display(mode: Mode) {
    page.dataset.mode = mode;
    wall.setMode(mode);
    $("back").textContent = "Step back";
    if (mode === "wall") {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      awake?.release().catch(() => {});
      awake = null;
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
      awake = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    }
  }

  const click = (id: string, run: () => void) => ($(id).onclick = run);
  click("turn", () => wall.turnOver());
  click("open", () => wall.toggleOpen());
  click("record", () => wall.toggleRecord());
  click("older", () => wall.flip(1));
  click("newer", () => wall.flip(-1));
  click("putback", () => wall.putBack());
  click("back", stepBack);
  click("show", () => display("display"));

  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (page.dataset.mode !== "wall") { if (e.key === "Escape") display("wall"); return; }
    const keys: Record<string, () => void> = holding
      ? { Escape: () => wall.putBack(), ArrowRight: () => wall.flip(1), ArrowDown: () => wall.flip(1), ArrowLeft: () => wall.flip(-1), ArrowUp: () => wall.flip(-1), t: () => wall.turnOver(), o: () => wall.toggleOpen(), r: () => wall.toggleRecord() }
      : { ArrowRight: () => wall.walk(1), ArrowLeft: () => wall.walk(-1), Home: () => wall.walk(-99), End: () => wall.walk(99) };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && page.dataset.mode !== "wall") display("wall");
  });

  // The controls step out of the way when nobody is using them.
  let quiet = 0;
  const wake = () => {
    page.classList.remove("quiet");
    clearTimeout(quiet);
    quiet = window.setTimeout(() => page.classList.add("quiet"), 5000);
  };
  for (const event of ["pointermove", "pointerdown", "keydown", "focusin"]) addEventListener(event, wake);
  wake();
  addEventListener("resize", () => wall.resize());

  const asked = fromAddress(), saved = host.dataset.src ? data.setting : remembered();
  const first = asked.style ?? (styles.some((s) => s.id === saved) ? saved! : styles[0].id);
  paint(first);
  addEventListener("hashchange", () => {
    const next = fromAddress();
    if (next.style) { wall.setStyle(next.style); paint(next.style); }
    if (next.mode !== page.dataset.mode) display(next.mode);
  });
  const hung = wall.start(first);
  if (asked.mode !== "wall") display(asked.mode);
  page.classList.add("ready");
  Object.assign(window, { albumWall: wall });
  await hung;
  page.classList.add("hung");
  await latecomers(wall, data);
}

/** While the server is still fetching covers, asks again, less often each time. */
async function latecomers(wall: AlbumWall, data: Wall) {
  const waiting = (w: Wall) => w.stacks.some((s) => s.albums.some((a) => !a.complete));
  for (let wait = 6; wait < 200 && waiting(data); wait *= 2) {
    await new Promise((r) => setTimeout(r, wait * 1000));
    const next = await loadWall(host.dataset.src).catch(() => null);
    if (next) await wall.refresh((data = next));
  }
}

function say(text: string) {
  $("notice").textContent = text;
  page.classList.add("failed");
}

start();
