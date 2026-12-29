import "./critique.css";
import type { Album } from "../data";
import type { AlbumWall, Held } from "../wall";
import { change, load, send, takeOut, type Critique as Everything, type Draft, type Elsewhere, type Paper, type Spot } from "./api";
import type { Board } from "./board";
import { Cast } from "./cast";
import { Desk, noteWidth, type Action, type Leaf } from "./desk";
import { busy, carry, crush, el, place, type Target } from "./hands";
import { Furniture, Pinned } from "./room";
import { loadHands, sheetOf } from "./stationery";
import { asPage, Stuck, PAGES, type Page } from "./stuck";
import { finished, type Unfinished } from "./write";

/** What people and house critics think of this wall. documentation/critique.md describes how it works. */

interface Around {
  board: Board;
  /** Goes to someone's wall, and takes an album down there. */
  visit(username: string, album?: number): void;
  /** The name of whoever is looking, if they are logged in. */
  me: string | null;
  join: string;
}
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const nothing: Everything = { username: "", can_write: false, critics: [], papers: [], mail: { letters: [], count: 0 }, bin: [], elsewhere: {} };
const pick = <T,>(from: T[]) => from[Math.floor(Math.random() * from.length)];
const THROWN = ["Straight in.", "Didn't touch the rim.", "Harsh. Fair, but harsh.", "The critics will hear about this.", "It never happened."];
const STUCK = ["There. It's on the record now.", "Stuck. Bold of you.", "They'll love that.", "It's a bit crooked. Leave it."];
const POSTED = ["It's on the pile. Now we wait.", "Delivered. No going back.", "Sealed and dropped off."];

export class Critique {
  private all: Everything = nothing;
  private desk = new Desk();
  private stuck: Stuck;
  private furniture: Record<"mail" | "bin", Furniture>;
  private pinned: Pinned;
  private cast: Cast;
  /** How many papers of each critic were read here, so that the next one comes up. */
  private read = new Map<string, number>();
  private holding: Held | null = null;
  private turn = 0;
  private near = el(`<nav id="nearby" aria-label="In the room" hidden><p></p><div></div></nav>`);
  private status = el(`<p id="overheard" role="status"></p>`);
  private quiet = 0;
  private known = "";

  constructor(private wall: AlbumWall, private around: Around) {
    this.stuck = new Stuck(wall);
    const on = { mail: () => this.goTo("mail"), letter: (id: number) => this.open(id), bin: () => (wall.looksClosely ? this.rummage() : this.goTo("bin")) };
    this.furniture = { mail: new Furniture("mail", wall, on), bin: new Furniture("bin", wall, on) };
    this.furniture.mail.update = (dt) => this.stuck.update(dt);
    this.cast = new Cast(wall, (key) => this.meet(key));
    this.pinned = new Pinned(around.board, (id) => this.open(id));
    wall.papers = { tap: (id) => (id === PAGES ? this.lookInside() : this.tapNote(id)), grab: (id, e) => this.grab(id, e) };
    document.body.append(this.near, this.status);
    this.desk.onNote = (note) => this.readNote(note, true);
    this.desk.onGrab = (note, node, e) => void this.grabOnPage(note, node, e);
    byId("mail").onclick = () => this.goTo("mail");
    byId("bin").onclick = () => this.goTo("bin");
    byId("critics").onclick = () => this.meet(this.cast.critics[0].key);
    byId("stick").onclick = () => this.writeNote();
    byId("inside").onclick = () => this.lookInside();
    byId("review").onclick = () => this.writeReview();
    // With one of them already in hand, the keys belong to it.
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !wall.looksClosely || this.desk.isOpen) return;
      e.stopImmediatePropagation(); e.preventDefault();
      this.leave();
    }, { capture: true });
  }

  async begin() {
    await loadHands();
    await this.fetch(0, true);
    for (const id of ["mail", "bin"]) byId(id).hidden = false;
    byId("critics").hidden = !this.cast.critics.length;
    if (this.holding) this.held(this.holding);
  }

  /** Another wall was opened, or an album was hung or taken back. */
  changed() {
    const { owner, stacks } = this.wall.contents, now = `${owner.username} ${stacks.flatMap((s) => s.albums.map((a) => a.id)).sort().join()}`;
    if (now === this.known) return;
    const moved = owner.username !== this.all.username;
    this.known = now;
    if (moved) { this.leave(); this.all = nothing; this.read.clear(); this.furnish(); }
    // A critic needs a moment to look at something new.
    void this.fetch(moved ? 0 : 2500);
  }

  private async fetch(wait = 0, first = false) {
    const turn = ++this.turn;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (turn !== this.turn) return;
    const { username } = this.wall.contents.owner, all = await load(username).catch(() => null);
    if (turn !== this.turn || !all || this.wall.contents.owner.username !== username) return;
    this.all = all;
    if (all.critics?.length) this.cast.critics = all.critics; // the same ones come to every wall
    this.known ||= `${username} ${this.wall.contents.stacks.flatMap((s) => s.albums.map((a) => a.id)).sort().join()}`;
    const furnished = this.furnish();
    if (!first) await furnished; // the buttons don't have to wait for it
  }

  // ---- Showing everything where it is ---------------------------------------------------------

  private get owner() { return this.wall.contents.owner.username; }
  private get mine() { return this.wall.contents.owner.is_you; }
  private notesOn(what: { album?: number | null; on?: number }) { return this.all.papers.filter((p) => p.kind === "note" && (what.on !== undefined ? p.on === what.on : p.album === what.album && p.on === null)); }
  private albums() { return this.wall.contents.stacks.flatMap((s) => s.albums); }
  private album(id: number | null) { return this.albums().find((a) => a.id === id); }
  /** What is tucked inside a sleeve: what its owner wrote, then what others left in their copies, then what was cut out of a magazine. */
  private inside(album: Album): { own?: Paper; found: Elsewhere[]; cut: Paper[] } {
    const here = this.all.papers.filter((p) => p.kind === "review" && p.album === album.id);
    return { own: here.find((p) => !p.by.house), found: this.all.elsewhere[album.release_group ?? ""] ?? [], cut: here.filter((p) => p.by.house) };
  }

  private async furnish(only?: "room" | "albums") {
    if (only !== "albums") {
      for (const it of Object.values(this.furniture)) Object.assign(it, { owner: this.owner, letters: this.all.mail.letters, count: this.all.mail.count, rubbish: this.all.bin });
      const sealed = this.all.mail.letters.filter((l) => !l.opened).length;
      byId("mail").textContent = this.mine ? (sealed ? `Mail (${sealed} new)` : "Mail") : "Leave a letter";
      byId("bin").textContent = this.all.bin.length ? `Bin (${this.all.bin.length})` : "Bin";
      const { at } = this.near.dataset;
      if (!this.near.hidden) { if (at === "mail" || at === "bin") this.goTo(at); else this.meet(at!, false); }
    }
    if (this.holding) this.held(this.holding);
    if (only !== "room") await this.hang();
    if (only !== "albums") await this.stand();
  }
  private async hang() {
    const notes = new Map<number, Paper[]>(), pages = new Map<number, Page[]>();
    for (const p of this.all.papers) if (p.kind === "note" && p.album !== null && p.on === null) notes.set(p.album, [...(notes.get(p.album) ?? []), p]);
    for (const album of this.albums()) {
      const { own, found, cut } = this.inside(album), all = [...(own ? [own] : []), ...found.map(asPage), ...cut];
      if (all.length) pages.set(album.id, all.map((paper) => ({ paper })));
    }
    await this.stuck.hang(notes, pages);
  }

  /** The mail, the bin and what is pinned up. One after the other, so that there is little to do in each frame. */
  private async stand() {
    for (const it of Object.values(this.furniture)) if (it.isOld) await this.wall.extend(it);
    if (this.cast.isOld) await this.wall.extend(this.cast);
    const letters = this.all.papers.filter((p) => p.kind === "letter"), now = letters.map((l) => l.id).join();
    if (now === this.pinning) return;
    this.pinning = now;
    const tidy = await this.pinned.bring(letters);
    if (now !== this.pinning) return;
    this.pinned.letters = letters;
    this.wall.contents.pinned_letters = letters.length;
    await this.wall.extend(this.around.board);
    tidy();
  }
  private pinning = "";

  held(held: Held | null) {
    this.holding = held;
    this.stuck.held(held?.album.id ?? null, !!held && (held.open || held.pulled));
    if (!held) return;
    const { own, found, cut } = this.inside(held.album), count = +!!own + found.length + cut.length;
    byId("stick").hidden = !this.all.username;
    byId("inside").hidden = !count;
    byId("inside").textContent = count === 1 ? "Read what's inside" : `Read what's inside (${count})`;
    byId("review").hidden = !this.mine || !!own || !this.all.username;
    const list = byId("notes");
    list.replaceChildren(...this.notesOn({ album: held.album.id }).map((note) => {
      const item = document.createElement("li"), button = document.createElement("button");
      button.textContent = `Note from ${note.by.name}: ${note.text || "a drawing"}`;
      button.onclick = () => this.readNote(note);
      item.append(button);
      return item;
    }));
  }

  private say(text: string) {
    this.status.textContent = text;
    if (this.desk.isOpen) this.desk.dialog.append(this.status); else document.body.append(this.status);
    this.status.classList.add("heard");
    clearTimeout(this.quiet);
    this.quiet = window.setTimeout(() => this.status.classList.remove("heard"), 3800);
  }
  /** Tries something on the server, and says what went wrong. */
  private async tried<T>(work: Promise<T>): Promise<T | null> {
    try { return await work; } catch (error) { this.say(error instanceof Error ? error.message : "That didn't work."); return null; }
  }
  private replace(paper: Paper) { this.all.papers = this.all.papers.map((p) => (p.id === paper.id ? paper : p)); }

  /** Only people with a name can write. Everyone else is shown the door, kindly. */
  private canWrite() {
    if (this.all.can_write) return true;
    this.desk.say("Critics sign their work", "So you need a name first. It takes a minute, and you get a wall of your own for others to be rude about.", [
      { text: "Make an account", run: () => location.assign(this.around.join) },
      { text: "Log in", quiet: true, run: () => location.assign(`/accounts/login/?next=${encodeURIComponent(location.pathname + location.search)}`) },
    ]);
    return false;
  }

  // ---- Notes on albums ------------------------------------------------------------------------

  private cover: Target = {
    width: (paper) => (this.wall.coverOnPage()?.size ?? 400) * sheetOf(paper).width,
    turn: () => this.wall.coverOnPage()?.turn ?? 0,
    at: (left, top) => this.wall.coverAt(left, top),
    middle: () => this.wall.coverOnPage() ?? { left: innerWidth / 2, top: innerHeight / 2 },
  };
  private onCover(note: Paper) {
    const at = this.wall.coverOnPage(note.spot.x, note.spot.y)!;
    return { left: at.left, top: at.top, width: at.size * sheetOf(note.look.paper).width, turn: at.turn - note.spot.turn };
  }
  private find(id: number) { return this.all.papers.find((p) => p.id === id); }

  private grab(id: number, e: PointerEvent) {
    const note = this.find(id);
    if (!note?.yours_to_move || busy) return false;
    this.stuck.lifted = id;
    this.stuck.show();
    void carry(note, this.onCover(note), e, this.cover).then(({ outcome, done }) => this.settle(note, outcome, done));
    return true;
  }
  /** After a note was let go: saves where it is, and shows it there. */
  private async settle(note: Paper, outcome: { spot: Spot } | "bin" | null, done: () => void) {
    if (outcome === "bin") await this.bin(note);
    else if (outcome) {
      const before = note.spot;
      this.replace({ ...note, spot: outcome.spot }); // shown there at once
      const saved = await this.tried(change(note.id, outcome));
      this.replace(saved ?? { ...note, spot: before });
    }
    this.stuck.lifted = null;
    await this.furnish("albums");
    done();
  }

  private tapNote(id: number) {
    const note = this.find(id);
    if (!note) return;
    const { left, top, width } = this.onCover(note);
    this.readNote(note, false, new DOMRect(left - width / 2, top - width / 2, width, width));
  }

  private readNote(note: Paper, onPage = false, from?: DOMRect) {
    const actions: Action[] = [], page = onPage ? this.find(note.on!) ?? null : null, back = () => { if (page) this.open(page.id); else this.desk.close(); };
    if (page) actions.push({ text: "Back to the page", quiet: true, run: back });
    actions.push({ text: "Answer it", run: () => { this.desk.close(); this.writeNote(page ?? undefined, note); } });
    if (note.yours_to_move) actions.push(
      { text: "Move it", run: () => { if (page) { this.open(page.id); void this.moveOnPage(note); } else { this.desk.close(); void this.move(note); } } },
      { text: "Throw it away", run: async (node) => { await Promise.all([crush(node, note), this.bin(note)]); back(); await this.furnish("albums"); } },
    );
    if (!note.by.house && !note.by.is_you) actions.push({ text: `See ${note.by.name}’s wall`, quiet: true, run: () => { this.desk.close(); this.around.visit(note.by.name); } });
    this.desk.note(note, actions, from);
  }

  private async move(note: Paper) {
    this.wall.showFront();
    await this.turned();
    this.stuck.lifted = note.id;
    this.stuck.show();
    const { outcome, done } = await place(note, this.onCover(note), this.cover);
    await this.settle(note, outcome, done);
  }
  /** Waits until the album shows its front. */
  private turned() { return new Promise((r) => setTimeout(r, 650)); }

  /** Writes a note, for the album in hand or for a page. */
  private writeNote(page?: Paper, answering?: Paper) {
    if (!this.canWrite()) return;
    const album = this.holding?.album;
    if (!page && !album) return;
    const about = page ? (page.kind === "letter" ? `${page.by.name}’s letter` : page.title || "this review") : album!.title, key = `note ${page ? `on ${page.id}` : album!.id}`;
    this.desk.write({
      kind: "note", key, me: this.around.me ?? "you", button: "Peel it off", hint: "Then you choose where it goes. Everyone can read it.",
      heading: answering ? `An answer to ${answering.by.name}` : `A note about ${about}`,
    }, async (written, paper) => {
      const r = paper.getBoundingClientRect(), from = { left: r.left + r.width / 2, top: r.top + r.height / 2, width: r.width, turn: 0 };
      const draft: Draft = { kind: "note", text: written.text, look: written.look, doodle: written.doodle, ...(page ? { on: page.id } : { album: album!.id }) };
      const shown = { ...written, by: { name: this.around.me ?? "you", house: null } };
      let node: HTMLElement | undefined;
      if (page) node = this.open(page.id); else { this.desk.close(); this.wall.showFront(); }
      const { outcome, done } = await place(shown, from, page ? this.pageTarget(node!) : this.cover);
      if (!outcome || outcome === "bin") { this.writeNote(page, answering); return; }
      const saved = await this.tried(send(this.owner, { ...draft, spot: outcome.spot }));
      if (!saved) { done(); this.writeNote(page, answering); return; }
      finished(key);
      this.all.papers.push(saved.paper);
      if (page) this.open(page.id); else await this.furnish("albums");
      done();
      this.say(pick(STUCK));
    });
  }

  // ---- Notes on pages -------------------------------------------------------------------------

  private pageTarget(page: HTMLElement): Target {
    return {
      width: noteWidth, turn: () => 0,
      at: (left, top) => { const r = page.getBoundingClientRect(); return { x: (left - r.left) / r.width - 0.5, y: 0.5 - (top - r.top) / r.height }; },
      middle: () => { const r = page.getBoundingClientRect(), y = Math.max(r.top, 90) + 120; return { left: Math.min(r.right - 40, innerWidth - 90), top: Math.min(y, innerHeight - 220) }; },
    };
  }
  private async grabOnPage(note: Paper, node: HTMLElement, e: PointerEvent) {
    const page = node.closest<HTMLElement>(".page")!, r = node.getBoundingClientRect();
    node.style.visibility = "hidden";
    const { outcome, done } = await carry(note, { left: r.left + r.width / 2, top: r.top + r.height / 2, width: noteWidth(note.look.paper), turn: -note.spot.turn }, e, this.pageTarget(page));
    await this.settleOnPage(note, outcome, done);
  }
  private async moveOnPage(note: Paper) {
    const node = [...document.querySelectorAll<HTMLElement>(".desk .on-page")][this.notesOn({ on: note.on! }).findIndex((n) => n.id === note.id)], page = node?.closest<HTMLElement>(".page");
    if (!page) return;
    await new Promise((r) => setTimeout(r, 380)); // until the page lies still
    const r = node.getBoundingClientRect();
    node.style.visibility = "hidden";
    const { outcome, done } = await place(note, { left: r.left + r.width / 2, top: r.top + r.height / 2, width: noteWidth(note.look.paper), turn: -note.spot.turn }, this.pageTarget(page));
    await this.settleOnPage(note, outcome, done);
  }
  private async settleOnPage(note: Paper, outcome: { spot: Spot } | "bin" | null, done: () => void) {
    if (outcome === "bin") await this.bin(note);
    else if (outcome) this.replace((await this.tried(change(note.id, outcome))) ?? note);
    if (this.desk.isOpen) this.redraw(note.on!);
    done();
  }
  /** Shows the notes of the open page anew, without moving the page. */
  private redraw(id: number) {
    const page = this.desk.dialog.querySelector<HTMLElement>(".page");
    if (!page) return;
    for (const old of page.querySelectorAll(".on-page")) old.remove();
    page.append(...this.notesOn({ on: id }).map((n) => this.desk.stuck(n)));
  }

  // ---- Pages ----------------------------------------------------------------------------------

  private lookInside(at?: number) {
    const album = this.holding?.album;
    if (!album) return undefined;
    const leaves = this.leaves(album);
    if (!leaves.length) return undefined;
    return this.desk.read(leaves, Math.max(0, at === undefined ? 0 : leaves.findIndex(({ paper }) => paper.id === at)));
  }
  private leaves(album: Album): Leaf[] {
    const { own, found, cut } = this.inside(album), leaf = (paper: Paper, heading: string, actions: Action[]): Leaf => ({ paper, heading, notes: this.notesOn({ on: paper.id }), actions });
    const stick = (paper: Paper): Action => ({ text: "Stick a note on it", run: () => this.writeNote(paper) });
    return [
      ...(own ? [leaf(own, this.mine ? `What you wrote about ${album.title}` : `${this.owner} wrote this about ${album.title}`, [
        stick(own), ...(this.mine ? [{ text: "Write it again", run: () => this.writeReview(own) }, this.throwing(own)] : []),
      ])] : []),
      ...found.map((e): Leaf => ({
        paper: { ...e, kind: "review" }, notes: [], heading: `Left inside ${album.title} by someone who had it before`,
        actions: [{ text: `Follow it to ${e.username}’s wall`, run: () => { this.desk.close(); this.around.visit(e.username, e.album); } }],
      })),
      ...cut.map((paper) => leaf(paper, `A page, folded into ${album.title}`, [stick(paper), ...(this.mine ? [this.throwing(paper)] : [])])),
    ];
  }
  private throwing(paper: Paper): Action {
    return { text: "Throw it away", run: async (node) => {
      await Promise.all([crush(node, paper), this.bin(paper)]);
      this.desk.close();
      await this.furnish("albums");
    } };
  }

  private writeReview(before?: Paper) {
    const album = this.holding?.album;
    if (!album || !this.canWrite()) return;
    const key = `review ${album.id}`;
    this.desk.write({
      kind: "review", key, me: this.around.me ?? "you", heading: `Your review of ${album.title}`, button: "Tuck it into the sleeve",
      hint: "Anyone who opens this album can read it, here or in their own copy.",
      before: before && { text: before.text, title: before.title, look: before.look, doodle: before.doodle },
    }, async (written, paper) => {
      const saved = await this.tried(send(this.owner, { ...written, kind: "review", album: album.id } satisfies Draft & Unfinished));
      if (!saved) return;
      finished(key);
      await this.slide(paper);
      this.desk.close();
      await this.fetch(); // the page before is in the bin now, and its notes moved
      this.say(saved.answers.length ? "Tucked in. Somebody has already read it." : "Tucked in.");
    });
  }
  /** A page goes where it belongs, out of view. */
  private async slide(paper: HTMLElement) {
    await paper.animate([{ transform: "none" }, { transform: "translateY(-18px) rotate(-1deg)", offset: 0.25 }, { transform: "translateY(110vh) rotate(3deg)" }], { duration: 480, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
  }

  // ---- Mail -----------------------------------------------------------------------------------

  /** Opens a page or a letter, wherever it is. */
  private open(id: number): HTMLElement | undefined {
    const paper = this.find(id) ?? this.all.mail.letters.find((l) => l.id === id);
    if (!paper) return;
    if (paper.kind === "review") return this.lookInside(id);
    if (!paper.opened) { void this.unseal(paper); return; }
    const actions: Action[] = [];
    if (paper.pinned) actions.push({ text: "Stick a note on it", run: () => this.writeNote(paper) });
    if (this.mine) {
      actions.push(paper.pinned ? { text: "Take it down", run: () => this.pin(paper, false) } : { text: "Pin it up for everyone", run: () => this.pin(paper, true) }, {
        text: "Throw it away", run: async (node) => { await Promise.all([crush(node, paper), this.bin(paper)]); this.desk.close(); },
      });
      if (!paper.by.house) actions.push({ text: `See ${paper.by.name}’s wall`, quiet: true, run: () => { this.desk.close(); this.around.visit(paper.by.name); } });
    }
    return this.desk.read([{ paper, notes: this.notesOn({ on: paper.id }), heading: paper.pinned ? `A letter to ${this.owner}, pinned up for everyone` : "Only you can read this", actions }]);
  }
  private async unseal(letter: Paper) {
    const opened = await this.desk.unseal(letter, this.owner, () => {
      void this.tried(change(letter.id, { opened: true }));
      letter.opened = true;
    });
    if (letter.opened) void this.furnish("room");
    if (opened) this.open(letter.id);
  }
  private async pin(letter: Paper, up: boolean) {
    const saved = await this.tried(change(letter.id, { pinned: up }));
    if (!saved) return;
    this.desk.close();
    this.say(up ? "Pinned up. Now everybody knows." : "Back on the pile.");
    if (up) { this.leave(); this.wall.walk(99); }
    await this.fetch();
    if (up && !this.holding && this.near.hidden) this.wall.walk(99); // there is more room now
  }
  private writeLetter() {
    if (!this.canWrite()) return;
    const { owner } = this, key = `letter ${owner}`;
    this.desk.write({
      kind: "letter", key, me: this.around.me ?? "you", heading: `A letter to ${owner}`, button: "Seal it and leave it here",
      hint: `Only ${owner} can open it. They may pin it up for everyone.`,
    }, async (written, paper) => {
      const saved = await this.tried(send(owner, { kind: "letter", text: written.text, look: written.look, doodle: written.doodle }));
      if (!saved) return;
      finished(key);
      await this.slide(paper);
      this.desk.close();
      this.all.mail.count++;
      await this.furnish("room");
      this.say(pick(POSTED));
    });
  }

  // ---- In the room ----------------------------------------------------------------------------

  private goTo(thing: "mail" | "bin") {
    this.wall.approach(this.furniture[thing].viewpoint());
    document.body.classList.add("up-close");
    const { letters, count } = this.all.mail, sealed = letters.filter((l) => !l.opened).length, buttons: Action[] = [];
    let words: string;
    if (thing === "mail") {
      words = this.mine ? (!count ? "No mail. Critics are busy people." : sealed ? `${sealed === 1 ? "One letter" : `${sealed} letters`} you haven't opened. Pick one up.` : "All opened. Pick one up to read it again.")
        : `${count ? `${count === 1 ? "One letter" : `${count} letters`} for ${this.owner}.` : `Nobody has written to ${this.owner} yet.`} They're private, so hands off. You can add one.`;
      if (this.mine) { const next = letters.find((l) => !l.opened) ?? letters.at(-1); if (next) buttons.push({ text: sealed ? "Open the next one" : "Read the last one", run: () => this.open(next.id) }); }
      else buttons.push({ text: "Write a letter", run: () => this.writeLetter() });
    } else {
      words = this.all.bin.length ? `${this.all.bin.length === 1 ? "One paper" : `${this.all.bin.length} papers`} you threw away.` : this.mine ? "Empty. Pull a note off a record and throw it in." : "Empty. Your own notes can go in here, if you regret them.";
      if (this.all.bin.length) buttons.push({ text: "Dig through it", run: () => this.rummage() });
    }
    buttons.push({ text: "Back to the records", quiet: true, run: () => this.leave() });
    this.offer(thing, words, buttons);
  }
  /** What there is to say and do at something in the room. */
  private offer(at: string, words: string, buttons: Action[]) {
    this.near.dataset.at = at;
    this.near.querySelector("p")!.textContent = words;
    this.near.querySelector("div")!.replaceChildren(...buttons.map(({ text, run }) => { const b = document.createElement("button"); b.textContent = text; b.onclick = () => run(b); return b; }));
    this.near.hidden = false;
  }

  /** Goes up to one of the critics, who has something to say about the records here. */
  private meet(key: string, greet = true) {
    const { critics } = this.cast, i = critics.findIndex((c) => c.key === key), at = this.cast.viewpoint(key);
    if (!at) return;
    this.wall.approach(at);
    if (greet) this.cast.greet(key);
    document.body.classList.add("up-close");
    const { name, job, asks } = critics[i], next = critics[(i + 1) % critics.length], theirs = this.by(name), notes = theirs.filter((p) => p.kind === "note").length, reviews = theirs.length - notes;
    const some = (n: number, what: string) => (n ? [n === 1 ? `one ${what}` : `${n} ${what}s`] : []), left = [...some(notes, "note"), ...some(reviews, "review")].join(" and ");
    const buttons: Action[] = [], paper = theirs[(this.read.get(key) ?? 0) % theirs.length];
    if (paper) {
      const { title } = this.album(paper.album)!;
      buttons.push({ text: `Read the ${paper.kind} on ${title.length > 34 ? `${title.slice(0, 32).trimEnd()}…` : title}`, run: () => { this.read.set(key, (this.read.get(key) ?? 0) + 1); void this.readAt(paper); } });
    }
    buttons.push({ text: `Meet ${next.name}`, quiet: true, run: () => this.meet(next.key) }, { text: "Back to the records", quiet: true, run: () => this.leave() });
    this.offer(key, `${name}, ${job}. Asks of every record: “${asks}” ${left ? `Left ${left} here.` : "Hasn’t written anything here yet."}`, buttons);
  }
  /** What a critic wrote about the albums on this wall, the newest first. */
  private by(name: string) { return this.all.papers.filter((p) => p.by.house && p.by.name === name && p.kind !== "letter" && this.album(p.album)).sort((a, b) => b.id - a.id); }
  /** Takes down the album that a paper is about, and shows the paper. */
  private async readAt(paper: Paper) {
    this.leave();
    await this.wall.open(paper.album!);
    if (this.holding?.album.id !== paper.album) return; // someone did something else in the meantime
    if (paper.kind === "review") this.open(paper.id); else this.readNote(paper);
  }
  /** Back to the records from whatever someone went up to. */
  leave() {
    if (this.near.hidden) return;
    this.near.hidden = true;
    document.body.classList.remove("up-close");
    if (this.wall.looksClosely) this.wall.approach(null);
  }

  private async bin(paper: Paper) {
    const saved = await this.tried(change(paper.id, { binned: true }));
    if (!saved) return false;
    this.all.papers = this.all.papers.filter((p) => p.id !== paper.id);
    if (this.all.mail.letters.some((l) => l.id === paper.id)) this.all.mail.count--;
    this.all.mail.letters = this.all.mail.letters.filter((l) => l.id !== paper.id);
    this.all.bin.push(paper);
    void this.furnish("room");
    this.say(pick(THROWN));
    return true;
  }
  private rummage() {
    const where = (p: Paper) => { const album = this.album(p.album); return p.kind === "letter" ? `letter from ${p.by.name}` : `${p.kind} by ${p.by.is_you ? "you" : p.by.name}${album ? `, from ${album.title}` : ", from a page"}`; };
    let changed = false;
    this.desk.rummage(this.all.bin, {
      label: where,
      restore: async (paper) => { const saved = await this.tried(change(paper.id, { binned: false })); if (saved) { changed = true; this.all.bin = this.all.bin.filter((p) => p.id !== paper.id); this.say("Fished out, and back where it was."); } return !!saved; },
      empty: async () => { const gone = await this.tried(takeOut(this.owner)); if (gone) { changed = true; this.all.bin = []; } return !!gone; },
    }, () => { if (changed) void this.fetch(); });
  }
}

export async function begin(wall: AlbumWall, around: Around) {
  const critique = new Critique(wall, around);
  await critique.begin();
  return critique;
}
