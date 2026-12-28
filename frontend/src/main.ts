import "./ui.css";
import { loadWall, saveSetting, type Album, type Wall } from "./data";
import { loadFonts } from "./fonts";
import { markup } from "./page";
import { Postcards } from "./postcards";
import { styles } from "./rooms";
import { sharing } from "./share";
import type { Critique } from "./critique";
import { Board } from "./critique/board";
import { AlbumWall, type Held, type Mode } from "./wall";
import { Welcome } from "./welcome";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const page = document.body, host = $("wall");
page.dataset.mode = "wall";
host.insertAdjacentHTML("beforeend", markup);

/** Addresses the server gives the page. Without them, the sample collection is shown. */
const { src, crate, add, picture, me, account, join } = host.dataset;
/** On a TV page the wall is always on display, and a stray click doesn't end it. */
const alwaysOn = "tv" in host.dataset;
if (alwaysOn) page.dataset.tv = "";

const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });
const day = (iso: string) => date.format(new Date(iso));

/** The address can name a style and a view, such as #loft-display or #bar-still. */
function fromAddress(): { style?: string; mode: Mode } {
  const words = location.hash.slice(1).split("-");
  return {
    style: words.find((w) => styles.some((s) => s.id === w)),
    mode: words.includes("still") ? "still" : alwaysOn || words.includes("display") ? "display" : "wall",
  };
}

function remembered(): string | null {
  try { return localStorage.getItem("album-wall-style"); } catch { return null; }
}

async function start() {
  let data: Wall;
  for (;;) {
    try {
      [data] = await Promise.all([loadWall(src), loadFonts()]);
      break;
    } catch (error) {
      say(error instanceof Error ? error.message : "The wall could not be loaded.");
      // A TV may be on before the network or the server is, and nobody is there to try again.
      if (!alwaysOn) return;
      await new Promise((r) => setTimeout(r, 30_000));
    }
  }
  page.classList.remove("failed");

  let wall: AlbumWall, critique: Critique | undefined;
  try {
    wall = new AlbumWall($<HTMLCanvasElement>("view"), data, { held: showHeld, exitDisplay: () => { if (!alwaysOn) display("wall"); }, changed: () => { listStacks(); critique?.changed(); if (src) void latecomers(wall); }, left: () => critique?.leave() });
  } catch {
    return say("This wall is drawn in 3D, and this browser has WebGL turned off or doesn't support it.");
  }

  if (picture) return sendPicture(wall, picture);

  /** The home page has a note beside the sample collection, which tells what this is. */
  const note = document.getElementById("welcome");
  if (note) { wall.welcoming = true; wall.extend(new Welcome(wall, note)); }

  // The same stacks as buttons, for keyboards and screen readers.
  const list = $("stacks");
  function listStacks() {
    data = wall.contents;
    list.replaceChildren();
    data.stacks.forEach((stack, i) => {
    const button = document.createElement("button"), top = stack.albums[0];
    button.textContent = `${stack.year}: ${top.title} by ${top.artist}${stack.albums.length > 1 ? `, with ${stack.albums.length - 1} older behind it` : ""}`;
    button.onfocus = () => wall.lookAt(i);
    button.onclick = () => { wall.take(i); $("turn").focus(); };
    const item = document.createElement("li");
    item.append(button);
    list.append(item);
    });
    $("add").hidden = !(crate || add) || !data.owner.is_you;
    picker.hidden = !!src && !data.owner.is_you;
    page.classList.toggle("visiting", !data.owner.is_you);
    // The way out: to your account from your own wall, and from anyone else's to yours.
    const door = $<HTMLAnchorElement>("door");
    door.hidden = !src && !join;
    door.href = (data.owner.is_you ? account : me || join) ?? "/";
    door.textContent = data.owner.is_you ? "Account" : me ? "Your wall" : "Make your own";
  }

  // The room is part of the owner's wall, so visitors see it as it was left.
  const picker = $("styles");
  for (const style of styles) {
    const button = document.createElement("button");
    button.textContent = style.name;
    button.dataset.style = style.id;
    button.onclick = () => choose(style.id);
    picker.append(button);
  }
  listStacks();
  function choose(id: string) {
    wall.setStyle(id);
    paint(id);
    // Remembered here too, or the next look at the server on display would hang everything again.
    if (src) { if (wall.contents.owner.is_you) { saveSetting(id); wall.contents.setting = id; } }
    else try { localStorage.setItem("album-wall-style", id); } catch { /* only a convenience */ }
  }
  function paint(id: string) {
    page.dataset.style = id;
    for (const b of picker.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.style === id));
  }

  /** After a reload, shows again that the newest album can still be taken back. */
  async function offerUndo(crate: string) {
    if (!data.owner.is_you || !data.stacks.some((s) => s.albums.some((a) => a.undo_until))) return;
    const module = await import(/* @vite-ignore */ crate);
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = new URL("crate.css", new URL(crate, location.href)).href;
    await new Promise((done) => { style.onload = style.onerror = done; document.head.append(style); });
    await module.offerUndo?.(forCrate);
  }

  new ResizeObserver(([{ borderBoxSize }]) => { wall.captionHeight = borderBoxSize[0].blockSize; }).observe($("hand"));
  let holding: Held | null = null;
  function showHeld(held: Held | null) {
    const from = holding;
    holding = held;
    page.classList.toggle("holding", !!held);
    if (held) critique?.leave();
    critique?.held(held);
    // The address may name a record. It no longer does once that one is put back.
    if (!held && from && location.search) history.replaceState(history.state, "", location.pathname + location.hash);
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
    critique?.leave();
    wall.steppedBack = !wall.steppedBack;
    $("back").textContent = wall.steppedBack ? "Step closer" : "Step back";
  };
  let awake: { release(): Promise<void> } | null = null;
  const stayAwake = async () => { awake = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null; };
  // Browsers let the screen sleep again after the page was hidden.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && page.dataset.mode !== "wall") stayAwake(); });
  async function display(mode: Mode) {
    page.dataset.mode = mode;
    critique?.leave();
    wall.setMode(mode);
    $("back").textContent = "Step back";
    if (mode === "wall") {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      awake?.release().catch(() => {});
      awake = null;
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
      await stayAwake();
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
  const forCrate = {
    data: () => wall.contents,
    slot: (year: number) => wall.slot(year),
    add: (album: Album) => wall.add(album),
    remove: (id: number) => wall.remove(id),
  };
  click("add", async () => {
    if (!crate) return location.assign(add!);
    const { openCrate } = await import(/* @vite-ignore */ crate);
    openCrate({ wall: forCrate });
  });
  click("show", () => display("display"));
  const share = sharing(wall, !!src);
  click("share-wall", () => share());
  click("share-record", () => share(holding?.album));
  const enter = $<HTMLAnchorElement>("enter");
  enter.href = `/users/${encodeURIComponent(data.owner.username)}/`;
  click("fill", () => document.documentElement.requestFullscreen?.().catch(() => {}));

  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open], .placing-now")) return;
    if (page.dataset.mode !== "wall") { if (e.key === "Escape" && !alwaysOn) display("wall"); return; }
    const keys: Record<string, () => void> = holding
      ? { n: () => $("stick").click(), Escape: () => wall.putBack(), ArrowRight: () => wall.flip(1), ArrowDown: () => wall.flip(1), ArrowLeft: () => wall.flip(-1), ArrowUp: () => wall.flip(-1), t: () => wall.turnOver(), o: () => wall.toggleOpen(), r: () => wall.toggleRecord() }
      : { ArrowRight: () => wall.walk(1), ArrowLeft: () => wall.walk(-1), Home: () => wall.walk(-99), End: () => wall.walk(99) };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && page.dataset.mode !== "wall" && !alwaysOn) display("wall");
  });

  // The controls step out of the way when nobody is using them.
  let quiet = 0;
  const wake = () => {
    page.classList.remove("quiet");
    clearTimeout(quiet);
    quiet = window.setTimeout(() => {
      // A new owner has nothing to look at yet but the way to begin, and so does a newcomer on the home page.
      if (!note && (data.stacks.length || !data.owner.is_you)) page.classList.add("quiet");
    }, 5000);
  };
  for (const event of ["pointermove", "pointerdown", "keydown", "focusin"]) addEventListener(event, wake);
  wake();
  addEventListener("resize", () => wall.resize());

  const asked = fromAddress(), saved = src ? data.setting : remembered();
  const first = asked.style ?? (styles.some((s) => s.id === saved) ? saved! : styles[0].id);
  paint(first);
  addEventListener("hashchange", () => {
    const next = fromAddress();
    if (next.style) { wall.setStyle(next.style); paint(next.style); }
    if (next.mode !== page.dataset.mode) display(next.mode);
  });
  const board = new Board(wall);
  if (src) for (const beside of [new Postcards(wall, visit), board]) void wall.extend(beside);
  const hung = wall.start(first, () => page.classList.add("ready"));
  if (asked.mode !== "wall") display(asked.mode);
  /** Goes to another person's wall without loading the page again. */
  async function visit(username: string, remember = true) {
    const there = await loadWall(`/api/walls/${encodeURIComponent(username)}/`);
    if (remember) history.pushState({ username }, "", `/users/${encodeURIComponent(username)}/`);
    document.title = `${username} · Album Wall`;
    const style = styles.some((s) => s.id === there.setting) ? there.setting! : styles[0].id;
    paint(style);
    await wall.show(there, style);
  }
  if (src) {
    history.replaceState({ username: data.owner.username }, "");
    addEventListener("popstate", (e) => { if (e.state?.username && e.state.username !== wall.contents.owner.username) visit(e.state.username, false).catch(() => location.reload()); });
  }
  Object.assign(window, { albumWall: wall, visitWall: visit });
  await hung;
  page.classList.add("hung");
  const record = Number(new URLSearchParams(location.search).get("record"));
  if (record && asked.mode === "wall") wall.open(record);
  if (src) keepUp(wall, asked.style, paint);
  // What people think of it comes last, because the records matter more.
  if (src && !alwaysOn) {
    const { begin } = await import("./critique");
    critique = await begin(wall, {
      board,
      visit: (username, album) => visit(username).then(() => { if (album) wall.open(album); }).catch(() => location.assign(`/users/${encodeURIComponent(username)}/${album ? `?record=${album}` : ""}`)),
      me: host.dataset.name ?? null, join: join ?? "/",
    });
    // An album from ?record= is in hand before this has loaded, and so is one that someone took down quickly.
    if (holding) critique.held(holding);
  }
  if (crate) offerUndo(crate).catch(() => {}); // without the tag, the wall still works
  await latecomers(wall);
}

/**
 * While the server is still fetching covers, asks again, less often each time. It starts over when the wall
 * changes, because a record that was just hung, or another person's wall, may be waiting for covers too.
 */
let asking = 0;
async function latecomers(wall: AlbumWall) {
  const mine = ++asking;
  const waiting = (w: Wall) => w.stacks.some((s) => s.albums.some((a) => !a.complete));
  const albums = (w: Wall) => w.stacks.flatMap((s) => s.albums.map((a) => a.id)).join();
  for (let wait = 6; wait < 200 && waiting(wall.contents); wait *= 2) {
    await new Promise((r) => setTimeout(r, wait * 1000));
    if (mine !== asking) return;
    const { username } = wall.contents.owner;
    const next = await loadWall(`/api/walls/${encodeURIComponent(username)}/`).catch(() => null);
    if (mine !== asking) return;
    // refresh() is for the same albums. An answer from before one was hung or taken back would undo that here.
    if (next && wall.contents.owner.username === username && albums(next) === albums(wall.contents)) await wall.refresh(next);
  }
}

/** On display, new favorites appear on the wall by themselves. */
function keepUp(wall: AlbumWall, askedStyle: string | undefined, paint: (style: string) => void) {
  const contents = (w: Wall) => JSON.stringify([w.setting, w.stacks.map((s) => s.albums.map((a) => a.id))]);
  const opened = Date.now();
  setInterval(async () => {
    if (page.dataset.mode === "wall") return;
    const { username } = wall.contents.owner;
    const next = await loadWall(`/api/walls/${encodeURIComponent(username)}/`).catch(() => null);
    if (!next || page.dataset.mode === "wall" || wall.contents.owner.username !== username) return;
    // Once a day the page starts fresh, which also brings in new versions of the site.
    if (alwaysOn && Date.now() - opened > 24 * 60 * 60_000) return location.reload();
    if (contents(next) === contents(wall.contents)) return wall.refresh(next);
    const style = askedStyle ?? (styles.some((s) => s.id === next.setting) ? next.setting! : styles[0].id);
    paint(style);
    await wall.show(next, style);
  }, 5 * 60_000);
}

/** The server opens this page by itself, to get the picture that link previews show. */
async function sendPicture(wall: AlbumWall, address: string) {
  const { setting } = wall.contents, style = styles.some((s) => s.id === setting) ? setting! : styles[0].id;
  page.dataset.style = style;
  const hung = wall.start(style);
  wall.pause();
  await hung;
  await fetch(address, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: await wall.picture(1200, 630) });
}

function say(text: string) {
  $("notice").textContent = text;
  page.classList.add("failed");
}

start();
