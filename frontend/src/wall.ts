import * as THREE from "three";
import type { Album, Stack, Wall } from "./data";
import { reflections, room } from "./light";
import { clamp } from "./noise";
import { finish, frame } from "./picture";
import { flicker } from "./neon";
import { disposeRoom, styles, texturesIn, type Layout, type RoomStyle } from "./rooms";
import { atOnce, bitByBit, type Steps } from "./surfaces";
import { asTexture, printFor, rehearsal, setCloseUp, Sleeve, uploadSlowly } from "./sleeve";

export type Mode = "wall" | "display" | "still";
export interface Held { album: Album; place: number; count: number; next?: Album; open: boolean; pulled: boolean; /** Its back is in front. */ turned: boolean }
/** Something else in the room, such as postcards pinned beside the stacks. */
export interface Extension {
  /** Stands somewhere in the room, so x and y are the same as on the wall. It is built last, and `width` isn't used. */
  inRoom?: boolean;
  /** Room it needs to the right of the stacks, in sleeves, when a sleeve is this many pixels on the page and the wall is this high. */
  width(sleeve: number, height: number): number;
  /**
   * Builds its objects, with x = 0 where that room begins. Called again when the shape of the wall changes. Something that
   * stands in the room is built once for each setting, in small steps, so that nobody notices.
   */
  build(space: { height: number; style: RoomStyle; layout: Layout }): THREE.Object3D | Steps<THREE.Object3D>;
  /** A click on one of its objects. */
  click(object: THREE.Object3D): void;
  update?(dt: number): void;
}
interface Extended {
  it: Extension;
  /** What is on show now. */
  root?: THREE.Object3D;
  /** What it built, by setting if it stands in the room, and for which plan. */
  made: Map<string, { plan: string; root: THREE.Object3D }>;
  /** To be thrown away once something newer is on show. */
  old?: THREE.Object3D[];
  turn?: number;
}
/** What happens to the papers that are stuck to an album in someone's hands. A paper is known by its number. */
export interface Papers {
  tap(paper: number): void;
  /** Someone begins to drag a paper. Says whether they may, and then the rest of the gesture is not the wall's. */
  grab(paper: number, e: PointerEvent): boolean;
}
/** Where the camera stands to look at something closely, and how far it looks down. */
export interface Viewpoint { at: THREE.Vector3; down: number }
export interface WallEvents {
  /** Stacks were added, removed or replaced. */
  changed(): void;
  held(held: Held | null): void;
  exitDisplay(): void;
  /** Someone clicked away from what they had gone up to. */
  left(): void;
}
interface Stack3D { id: string; year: number; sleeves: Sleeve[]; x: number; y: number; /** What its sleeves were last arranged for. */ pose?: string }

/** A furnished room, what it was built for, and how it is lit. */
interface Room { plan: string; group: THREE.Group; lights: [{ value: unknown }, unknown][]; ready?: Promise<unknown> }

/** Only an edge is seen of the records behind the first one, so they are printed smaller. */
const BEHIND = 320;
const meshesIn = (group: THREE.Object3D) => { const all: THREE.Mesh[] = []; group.traverse((o) => { if (o instanceof THREE.Mesh) all.push(o); }); return all; };
/** Waits until the next frame is drawn, so that a piece of work gets all the time there is until the one after it. */
const breath = () => new Promise<void>((done) => {
  const late = setTimeout(done, 50); // some pages have no frames, or very slow ones
  requestAnimationFrame(() => { clearTimeout(late); setTimeout(done); });
});
/** Where something else may begin, past the newest stack. */
const BESIDE = 1.1;
const PITCH = 1.42, FOV = 34, TAN = Math.tan(((FOV / 2) * Math.PI) / 180);

/** How the room is lit now, in values that later changes don't touch. */
const lighting = (): Room["lights"] => Object.values(room as Record<string, { value: unknown }>).map((u) => {
  const v = u.value as { clone?(): unknown } | number | null;
  return [u, v && typeof v === "object" && v.clone && !(v instanceof THREE.Texture) ? v.clone() : v];
});

export class AlbumWall {
  stacks: Stack3D[] = [];
  mode: Mode = "wall";
  steppedBack = false;
  /** Set before start() on the home page: a note hangs beside the stacks, and the wall opens there. */
  welcoming = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);
  private key = new THREE.DirectionalLight();
  private style: RoomStyle = styles[0];
  private layout!: Layout;
  private extensions: Extended[] = [];
  papers?: Papers;
  private viewpoint: Viewpoint | null = null;
  /** How far to the right of the album in hand someone looks, and where that album ends. Both are slopes from the camera. */
  private aside = 0;
  private edge = 0;
  private down = 0;
  private visit = 0;
  private arriving: (() => void) | null = null;
  private roomGroup?: THREE.Group;
  /** Every style's room for the present wall, so that changing between them takes no work. */
  private rooms = new Map<string, Room>();
  private mirrors = new Map<string, THREE.Texture>();
  private preparing = 0;
  /** Getting the other rooms ready. A frame that comes late then shows less when there are more of them. */
  private busy = false;
  private rehearsing = false;
  private hanging = false;
  private paused = false;
  private dust: THREE.Points;
  private scroll = 0;
  private scrollGoal = 0;
  private velocity = 0;
  private range: [number, number] = [0, 0];
  private back = 0;
  private hover = -1;
  private held: { stack: number; at: number } | null = null;
  private yaw = 0;
  private yawGoal = 0;
  private pitch = 0;
  private pointer = new THREE.Vector2();
  private look = new THREE.Vector2();
  private drag: { x: number; y: number; moved: number; yaw: number; time: number; paper?: number } | null = null;
  private dim = 0;
  private pendingStyle: RoomStyle | null = null;
  private time = 0;
  private lastFrame = 0;
  private lastTouch = 0;
  private tour = { step: 0, wait: 8, direction: -1, last: -1 };
  private slow = 0;
  /** How tall the held album's caption is, in CSS pixels. */
  captionHeight = 0;
  private ray = new THREE.Raycaster();
  private calm = matchMedia("(prefers-reduced-motion: reduce)");
  private frame = 0;
  /** When something last changed that takes a moment to settle. */
  private stirred = 0;

  constructor(private canvas: HTMLCanvasElement, private data: Wall, private on: WallEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Asking whether a shader is all right makes the page wait until it is ready.
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Records hang still most of the time, so their shadows are only drawn again when one moves.
    this.renderer.shadowMap.autoUpdate = false;
    // On the small, dense screen of a phone nobody sees the difference, and there it saves a seventh of the painting.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1.85 : 2));
    printFor(this.renderer);

    this.key.castShadow = true;
    this.key.shadow.radius = 2;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.006;
    this.scene.add(this.key, this.key.target);

    this.stacks = data.stacks.map((s) => this.makeStack(s));

    const n = 130, spots = new Float32Array(n * 3);
    for (let i = 0; i < spots.length; i++) spots[i] = Math.random();
    const motes = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(spots, 3));
    const mote = new THREE.PointsMaterial({ size: 0.011, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
    mote.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = room.uTime;
      shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace("#include <begin_vertex>",
        "vec3 transformed = fract(position + uTime * vec3(.0016 + position.z * .002, -.002 - position.x * .004, 0.));");
    };
    this.dust = new THREE.Points(motes, mote);
    this.dust.scale.set(9, 5, 1.8);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
    this.listen();
  }

  // ---- Setting up -------------------------------------------------------------------------

  private makeStack({ id, year, albums }: Stack): Stack3D {
    const sleeves = albums.map((album, place) => new Sleeve(album, place));
    // Until its cover is printed, a sleeve waits off the wall.
    for (const s of sleeves) { s.root.visible = false; this.scene.add(s.root); }
    return { id, year, sleeves, x: 0, y: 0 };
  }

  /** Builds the room and hangs the sleeves, the ones in view first. It says when there is something to see. */
  async start(styleId: string, opened = () => {}) {
    this.style = styles.find((s) => s.id === styleId) ?? styles[0];
    if (this.welcoming) this.dim = 1; // it takes over from a picture, so the lights are already on
    this.resize();
    // The lights only come up once the room is ready, so that they do so smoothly.
    this.hanging = true;
    await this.warm(this.rooms.get(this.style.id)!);
    // The first picture has a record in it that nobody gets to see, because drawing the first one takes a while.
    const one = this.stacks.find((s) => s.sleeves.length)?.sleeves[0].root;
    if (one) {
      await this.renderer.compileAsync(one, this.camera, this.scene).catch(() => {});
      await this.learn();
      one.visible = true;
    }
    const hung = this.hang();
    this.advance(0);
    if (one) one.visible = false;
    await breath();
    opened();
    this.lastFrame = performance.now();
    if (!this.paused) this.frame = requestAnimationFrame(this.tick);
    await hung;
    this.rehearsing = true;
    const ready = this.rehearse().finally(() => { this.rehearsing = false; });
    // A device that draws very slowly needs long for this. Then a record that the address asks for comes first.
    await Promise.race([ready, new Promise((r) => setTimeout(r, 2500))]);
  }

  /** Gets everything ready that the first album in someone's hands will need. */
  private async rehearse() {
    const made = (await bitByBit(rehearsal(), async () => { await breath(); return true; }))!;
    for (const o of [...made.group.children]) { await breath(); await this.renderer.compileAsync(o, this.camera, this.scene).catch(() => {}); }
    await this.learn();
    for (const texture of made.textures) await uploadSlowly(texture, breath);
  }

  /** Asks each shader what it takes. The first time that is slow, so it is done for one at a time. */
  private async learn() {
    for (const program of this.renderer.info.programs ?? []) {
      if (this.learned.has(program)) continue;
      this.learned.add(program);
      await breath();
      program.getUniforms(); program.getAttributes();
    }
  }
  private learned = new WeakSet<object>();

  /** Gets the shaders and pictures of a room to the graphics card, one by one. */
  private async warm(built: Room) {
    await this.compile(built);
    await this.learn();
    for (const texture of texturesIn(built.group)) {
      if (![...this.rooms.values()].includes(built)) return; // it was thrown away in the meantime
      await uploadSlowly(texture, breath);
    }
  }

  /** Leaves this wall for another one: the lights go down, and come up over there. */
  async show(data: Wall, styleId: string) {
    this.stir();
    this.putBack();
    this.setMode(this.mode);
    this.visit++;
    this.pendingStyle = null;
    await new Promise<void>((resolve) => (this.arriving = resolve));
    for (const s of this.stacks) for (const sleeve of s.sleeves) sleeve.dispose();
    this.data = data;
    this.style = styles.find((s) => s.id === styleId) ?? styles[0];
    this.stacks = data.stacks.map((s) => this.makeStack(s));
    this.arrange();
    this.resize();
    this.on.changed();
    await this.hang();
  }

  private async hang() {
    const visit = ++this.visit;
    this.hanging = true;
    // Open on the newest stacks, with room to walk on to the owner's name.
    const half = this.wallDistance() * TAN * this.camera.aspect;
    this.scroll = this.scrollGoal = this.welcoming ? this.range[1] : clamp(this.layout.right + 0.8 - Math.max(0.8, half), ...this.range);
    this.placeCamera(0);
    const order = this.stacks.flatMap((s) => s.sleeves.map((sleeve) => ({ s, sleeve })))
      .sort((a, b) => Math.abs(a.s.x - this.scroll) + a.sleeve.place * 1.5 - Math.abs(b.s.x - this.scroll) - b.sleeve.place * 1.5);
    let unseen = 0;
    for (const { s, sleeve } of order) {
      await sleeve.printFront(sleeve.place ? BEHIND : 640);
      if (visit !== this.visit) return;
      this.wallPose(s, sleeve);
      const seen = this.near(s.x);
      sleeve.root.position.copy(sleeve.goal.position);
      if (seen) sleeve.root.position.add(new THREE.Vector3(0, 0.22, 0.5));
      sleeve.root.quaternion.copy(sleeve.goal.quaternion);
      sleeve.root.visible = true;
      // Redrawing all shadows for every record that nobody sees arrive would slow down everything else.
      if (!seen && ++unseen % 12 === 0) this.renderer.shadowMap.needsUpdate = true;
      this.stir();
      await breath();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.hanging = false;
  }

  /** Whether a place on the wall is in view, or nearly. */
  private near(x: number) { return this.steppedBack || !!this.viewpoint || this.back > 0.01 || Math.abs(x - this.scroll) < this.wallDistance() * TAN * this.camera.aspect + 1.2; }

  get styleId() { return (this.pendingStyle ?? this.style).id; }
  setStyle(id: string) {
    this.stir();
    const next = styles.find((s) => s.id === id);
    if (next && next !== this.style) this.pendingStyle = next; // the lights go down first
    else this.pendingStyle = null;
  }

  /** Takes a newer copy of the same wall, for covers that arrived after it was first drawn. */
  async refresh(data: Wall) {
    this.data = data;
    const fresh = new Map(data.stacks.flatMap((s) => s.albums).map((a) => [a.id, a]));
    for (const sleeve of this.stacks.flatMap((s) => s.sleeves)) {
      const album = fresh.get(sleeve.album.id), before = sleeve.album.art.front?.small;
      if (!album || sleeve.inHand) continue;
      sleeve.album = album;
      if (album.art.front?.small === before) continue;
      await sleeve.printFront(sleeve.place ? BEHIND : 640);
      this.stir();
    }
  }

  private arrange() {
    this.layout = this.place(this.stacks, undefined, 0); // what is beside the records is sized by where they hang
    this.placeExtensions(false);
    this.layout = this.place(this.stacks);
    this.placeExtensions(true);
    // Rooms that were built for other records, or for a screen of another shape, are no longer of use.
    const old = [...this.rooms].filter(([id, room]) => room.plan !== JSON.stringify(this.plan(styles.find((s) => s.id === id)!, this.stacks)));
    for (const [id] of old) this.rooms.delete(id);
    const { group, lights } = this.roomFor(this.style, this.layout);
    if (this.roomGroup) this.scene.remove(this.roomGroup);
    this.roomGroup = group;
    this.scene.add(group);
    for (const [uniform, value] of lights) uniform.value = value;

    this.scene.environment = this.mirror(this.style);
    this.scene.environmentIntensity = this.style.id === "loft" ? 0.75 : 0.8;
    this.scene.background = new THREE.Color(this.style.ambient);
    this.key.color.set(this.style.key.color);
    this.key.intensity = this.style.key.power;
    room.uSpotColor.value.setRGB(...this.style.spot);
    this.renderer.toneMappingExposure = this.style.exposure;
    (this.dust.material as THREE.PointsMaterial).color.set(this.style.dust);
    for (const s of this.stacks) { s.pose = undefined; for (const sleeve of s.sleeves) this.wallPose(s, sleeve); }
    this.aimLamp(this.layout);
    const compiled = this.compile(this.rooms.get(this.style.id)!);
    // The new room shares most shaders with the old one, so the old one goes last.
    for (const [, room] of old) void Promise.all([room.ready, compiled]).then(breath).then(breath).then(() => disposeRoom(room.group));
    void this.prepare();
  }

  /** Builds the room for a layout. Nothing in it moves, so its places are worked out only once. */
  private furnish(style: RoomStyle, layout: Layout): Room {
    return atOnce(this.building(style, layout));
  }
  private *building(style: RoomStyle, layout: Layout): Steps<Room> {
    // It sets up its light in copies, so the room that is on show keeps its own.
    const uniforms: { value: unknown }[] = Object.values(room), steps = style.build(layout, this.renderer);
    let own = lighting().map(([, copy]) => copy);
    for (;;) {
      const before = uniforms.map((u) => u.value);
      uniforms.forEach((u, i) => { u.value = own[i]; });
      const { done, value: group } = steps.next();
      own = uniforms.map((u) => u.value);
      uniforms.forEach((u, i) => { u.value = before[i]; });
      if (done) {
        group.updateMatrixWorld(true);
        group.matrixWorldAutoUpdate = false;
        return { plan: JSON.stringify(layout), group, lights: uniforms.map((u, i) => [u, own[i]]) };
      }
      yield group;
    }
  }
  private roomFor(style: RoomStyle, layout: Layout) {
    const longer = this.longer?.plan === JSON.stringify(layout) ? this.longer : undefined;
    this.longer = undefined;
    const built = this.rooms.get(style.id) ?? longer ?? this.furnish(style, layout);
    this.rooms.set(style.id, built);
    return built;
  }
  private compile(room: Room) { return (room.ready ??= this.renderer.compileAsync(room.group, this.camera, this.scene).catch(() => {})); }
  private mirror(style: RoomStyle) {
    if (!this.mirrors.has(style.id)) this.mirrors.set(style.id, reflections(this.renderer, style.panels, style.ambient));
    return this.mirrors.get(style.id)!;
  }

  /** Gets the other rooms ready while nobody is doing anything, one small step at a time. */
  private async prepare() {
    this.unseen = undefined;
    const turn = ++this.preparing;
    const quiet = async () => {
      await breath();
      while (turn === this.preparing && (this.mode !== "wall" || document.hidden || this.hanging || this.rehearsing || this.held || this.drag || this.pendingStyle || this.arriving || this.restless
        || this.dim < 0.98 || Math.abs(this.scroll - this.scrollGoal) > 0.01 || performance.now() - this.lastTouch < 700)) { this.busy = false; await new Promise((r) => setTimeout(r, 100)); }
      if (turn !== this.preparing) return false;
      return (this.busy = true);
    };
    for (const style of styles) {
      if (style === this.style) continue;
      if (!this.rooms.has(style.id)) {
        if (!(await quiet())) return;
        this.mirror(style);
        const built = await bitByBit(this.building(style, this.plan(style, this.stacks)), quiet);
        if (!built) return;
        this.rooms.set(style.id, built);
        await this.warm(built);
        for (const part of meshesIn(built.group)) { if (!(await quiet())) return; await this.glimpse(built, part); }
      }
      for (const one of this.extensions) if (one.it.inRoom && !(await this.make(one, style, quiet))) return;
    }
    this.busy = false;
  }

  /** Draws a part of a room once where nobody sees it, because the first time takes a graphics card the longest. */
  private glimpse(built: Room, part: THREE.Object3D) {
    // It goes right before the next frame, which then covers it.
    return new Promise<void>((done) => { this.unseen = () => { this.unseen = undefined; this.drawUnseen(built, part); done(); }; });
  }
  private unseen: (() => void) | undefined;
  private drawUnseen({ group, lights }: Room, part: THREE.Object3D) {
    const now = this.roomGroup!, before = lighting(), { shadowMap } = this.renderer, shadows = shadowMap.needsUpdate;
    const parts = meshesIn(group), only = (part?: THREE.Object3D) => { for (const p of parts) { p.visible = !part || p === part; p.frustumCulled = !part; } };
    shadowMap.needsUpdate = false;
    this.scene.remove(now);
    this.scene.add(group);
    for (const [uniform, value] of lights) uniform.value = value;
    only(part);
    this.renderer.render(this.scene, this.camera);
    only();
    for (const [uniform, value] of before) uniform.value = value;
    this.scene.remove(group);
    this.scene.add(now);
    shadowMap.needsUpdate = shadows;
  }

  /** How many ledges a style needs for this many stacks. */
  private rows(style: RoomStyle, n: number) {
    const usual = this.camera.aspect < 1 ? style.portraitRows : style.landscapeRows;
    // A very long wall gets one more ledge, so that it still fits a room.
    return Math.min(n > usual * 12 + 4 ? usual + 1 : usual, Math.max(style.leastRows, n));
  }

  /** Works out where everything goes in a room, column by column. */
  private plan(style: RoomStyle, stacks: Stack3D[], rows = this.rows(style, stacks.length), beside = this.beside(this.sleeveSize(style, rows), rows)): Layout {
    const columns = Math.max(style.leastColumns, Math.ceil(stacks.length / rows));
    const ledges = Array.from({ length: rows }, (_, r) => ((rows - 1) / 2 - r) * style.pitchY - 0.5);
    const right = Math.max(0, columns - 1) * PITCH, { before, after, below, above } = style.around;
    const from = -before, to = right + Math.max(after, beside && beside + after - 0.8), spare = Math.max(0, 10.5 - (to - from)) / 2;
    return {
      columns, pitch: PITCH, ledges, left: 0, right, places: stacks.map(({ year }, i) => ({ year, x: Math.floor(i / rows) * PITCH, y: ledges[i % rows] })),
      space: { left: from - spare, right: to + spare, floor: ledges[rows - 1] - below, ceiling: ledges[0] + above },
    };
  }

  /** Gives stacks their places in the present room. */
  private place(stacks: Stack3D[], rows?: number, beside?: number) {
    const layout = this.plan(this.style, stacks, rows, beside);
    layout.places.forEach(({ x, y }, i) => { stacks[i].x = x; stacks[i].y = y; });
    return layout;
  }

  /** Adds something else to the room, side by side past the newest stack. Asked again, it makes the room for it anew. */
  async extend(extension: Extension) {
    let one = this.extensions.find(({ it }) => it === extension);
    if (!one) this.extensions.push((one = { it: extension, made: new Map() }));
    if (!this.roomGroup) return; // start() places it
    if (extension.inRoom) return this.rebuild(extension);
    this.forget(one);
    this.placeExtensions(false); // now it knows how much room it needs
    this.stir();
    // The room may have to be longer. Until that one is ready, the old one stays.
    const turn = ++this.growing, { style } = this, plan = () => this.plan(style, this.stacks), wanted = JSON.stringify(plan()), current = () => turn === this.growing && style === this.style && wanted === JSON.stringify(plan());
    if (wanted !== this.rooms.get(style.id)?.plan) {
      const quiet = async () => { do await breath(); while (current() && this.held); return current(); };
      const built = await bitByBit(this.building(style, plan()), quiet);
      if (!built) return;
      await this.warm(built);
      for (const part of meshesIn(built.group)) { if (!(await quiet())) return disposeRoom(built.group); await this.glimpse(built, part); }
      if (!current()) return disposeRoom(built.group);
      this.longer = built;
    }
    this.arrange();
    this.limit();
  }
  private growing = 0;
  private longer?: Room;
  /** Builds one that stands in the room again, because it changed. The old one stays until the new one is ready. */
  async rebuild(extension: Extension) {
    const one = this.extensions.find(({ it }) => it === extension);
    if (!one || !this.roomGroup) return;
    this.forget(one);
    this.preparing++; // what is being built for the other settings is out of date too
    await this.placeInRoom(one);
    void this.prepare();
  }
  private placeExtensions(inRoom: boolean) {
    let x = this.layout.right + BESIDE;
    for (const one of this.extensions) if (!!one.it.inRoom === inRoom) {
      if (inRoom) { void this.placeInRoom(one); continue; }
      const height = this.layout.ledges.length * PITCH, plan = `${height} ${this.contents.owner.username}`;
      let made = one.made.get("");
      if (made?.plan !== plan) { this.forget(one); one.made.set("", (made = { plan, root: one.it.build({ height, style: this.style, layout: this.layout }) as THREE.Object3D })); }
      made.root.position.x = x;
      this.showExtension(one, made.root);
      x += one.it.width(this.sleeveSize(), height);
    }
  }
  private showExtension(one: Extended, root: THREE.Object3D) {
    if (one.root && one.root !== root) this.scene.remove(one.root);
    this.scene.add(root);
    one.root = root;
    root.visible = this.mode === "wall";
    for (const old of one.old ?? []) if (old !== root) disposeRoom(old);
    one.old = [];
  }
  /** What it built is out of date, but is shown until there is something newer. */
  private forget(one: Extended) {
    (one.old ??= []).push(...[...one.made.values()].map(({ root }) => root));
    one.made.clear();
  }
  private async placeInRoom(one: Extended) {
    const { style } = this, turn = (one.turn = (one.turn ?? 0) + 1);
    const plan = JSON.stringify(this.layout), had = one.made.get(style.id);
    if (had?.plan !== plan && one.root && !one.old?.includes(one.root)) { this.scene.remove(one.root); one.root = undefined; } // it stands in another room
    const root = await this.make(one, style, async () => { await breath(); return turn === one.turn; });
    if (!root || turn !== one.turn || style !== this.style) return;
    this.showExtension(one, root);
    this.renderer.shadowMap.needsUpdate = true;
    this.stir();
  }
  /** Builds one for a setting, unless that was done already. */
  private make(one: Extended, style: RoomStyle, quiet: () => Promise<boolean>): THREE.Object3D | Promise<THREE.Object3D | undefined> {
    const layout = style === this.style ? this.layout : this.plan(style, this.stacks), plan = JSON.stringify(layout), had = one.made.get(style.id);
    if (had?.plan === plan) return had.root;
    const made = one.it.build({ height: layout.ledges.length * PITCH, style, layout }), { made: all } = one;
    if (made instanceof THREE.Object3D) { all.set(style.id, { plan, root: made }); return made; }
    return bitByBit(made, quiet).then((root) => {
      if (!root) return undefined;
      const before = one.made.get(style.id);
      if (before) (one.old ??= []).push(before.root);
      one.made.set(style.id, { plan, root });
      return root;
    });
  }
  /** The setting on show and where everything is in it. */
  get standing() { return { style: this.style, layout: this.layout }; }
  /** How far beyond the newest stack the wall goes on, for what hangs there. */
  private beside(sleeve = this.sleeveSize(), rows = this.layout.ledges.length) {
    const there = this.extensions.filter(({ it }) => !it.inRoom);
    return there.length ? there.reduce((sum, { it }) => sum + it.width(sleeve, rows * PITCH), BESIDE) : 0;
  }

  /** Gets the shaders of something ready before it is shown. */
  async warmUp(object: THREE.Object3D) { await this.renderer.compileAsync(object, this.camera, this.scene).catch(() => {}); await this.learn(); }

  /** From how far away something this large fills the view. */
  distanceFor(width: number, height: number) { return Math.max(height, width / this.camera.aspect) / 2 / TAN; }
  get looksClosely() { return !!this.viewpoint; }
  /** Where somebody stands who looks along at the album in hand: past its right edge, and a few steps behind it. */
  besideHeld(away = 4.6) { return { x: this.scroll + this.edge * away + 0.4, z: this.heldFrom - away }; }
  private heldFrom = 0;
  /** Turns to whoever stands there, or back to the album. */
  lookAside(to: { x: number; z: number } | null) { this.aside = to ? (to.x - this.scroll) / (this.heldFrom - to.z) : 0; }
  get looksAside() { return !!this.held && !!this.aside; }
  /** Goes up to something in the room, or back to the records. */
  approach(viewpoint: Viewpoint | null) {
    this.putBack();
    this.stir();
    this.lastTouch = performance.now();
    this.velocity = 0;
    this.viewpoint = viewpoint;
  }

  resize() {
    this.stir();
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const wasPortrait = this.camera.aspect < 1, first = !this.roomGroup;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    setCloseUp(Math.min(w, h) * this.renderer.getPixelRatio());
    if (first || wasPortrait !== this.camera.aspect < 1) this.arrange();
    this.limit();
  }
  /** How far someone can walk. */
  private limit() {
    const half = this.wallDistance() * TAN * this.camera.aspect;
    const low = this.layout.left - 0.95 + half, high = this.layout.right + ((this.mode === "wall" && this.beside()) || BESIDE) - half;
    const mid = (low + high) / 2;
    this.range = low < high ? [low, high] : [mid, mid];
    this.scrollGoal = clamp(this.scrollGoal, ...this.range);
  }

  // ---- What people can do -----------------------------------------------------------------

  /** Walks to a stack without taking it down. */
  lookAt(stack: number) {
    this.hover = stack;
    if (!this.steppedBack) this.scrollGoal = clamp(this.stacks[stack].x, ...this.range);
    this.velocity = 0;
  }
  walk(columns: number) { this.velocity = 0; this.scrollGoal = clamp(this.scrollGoal + columns * PITCH, ...this.range); }

  take(stack: number, at = 0) {
    if (!this.stacks[stack]?.sleeves[at]) return;
    this.viewpoint = null;
    if (this.held && this.held.stack !== stack) this.putBack();
    this.held = { stack, at };
    this.hover = -1;
    this.yaw = this.yawGoal = this.pitch = 0;
    this.stacks[stack].sleeves[at].pickUp();
    this.tell();
  }
  putBack() {
    if (!this.held) return;
    for (const s of this.stacks[this.held.stack].sleeves) s.putDown();
    this.held = null;
    this.aside = 0;
    this.tell();
  }
  /** Flips through the stack: 1 is one older, -1 one newer. */
  flip(step: number) {
    if (!this.held) return;
    const { stack, at } = this.held, to = at + step;
    if (!this.stacks[stack].sleeves[to]) return;
    this.stacks[stack].sleeves[at].putDown();
    this.take(stack, to);
  }
  turnOver() { this.yawGoal += Math.PI; this.tell(); }
  toggleOpen() {
    const s = this.current();
    if (!s?.album.gatefold) return;
    s.open = !s.open;
    this.faceFront();
    this.tell();
  }
  toggleRecord() {
    const s = this.current();
    if (!s) return;
    s.pulled = !s.pulled;
    this.tell();
  }
  /** Takes down one album, wherever it is in its stack. */
  async open(id: number) {
    const stack = this.stacks.findIndex((s) => s.sleeves.some((sleeve) => sleeve.album.id === id));
    if (stack < 0) return;
    this.lookAt(stack);
    await new Promise((r) => setTimeout(r, 900));
    if (this.mode === "wall" && !this.held) this.take(stack, this.stacks[stack]?.sleeves.findIndex((s) => s.album.id === id));
  }
  setMode(mode: Mode) {
    this.stir();
    this.putBack();
    this.mode = mode;
    this.viewpoint = null;
    // On display, the wall is only its owner's records.
    for (const { root } of this.extensions) if (root) root.visible = mode === "wall";
    for (const { sleeves } of this.stacks) for (const s of sleeves) if (s.stuck) s.stuck.visible = mode === "wall";
    this.resize();
    this.hover = -1;
    this.steppedBack = false;
    this.tour = { step: 0, wait: 6, direction: this.scroll > (this.range[0] + this.range[1]) / 2 ? -1 : 1, last: -1 };
  }
  /** Shows the front of the album in hand, closed, so that something can be stuck to it. */
  showFront() {
    const s = this.current();
    if (!s) return;
    s.open = s.pulled = false;
    this.pitch = 0;
    this.faceFront();
    this.tell();
  }
  /** Where a place on the front of the album in hand is on the page: its middle, how large a sleeve is there, and how it is turned. */
  coverOnPage(x = 0, y = 0): { left: number; top: number; size: number; turn: number } | null {
    const s = this.current();
    if (!s) return null;
    this.camera.updateMatrixWorld();
    s.root.updateMatrixWorld(true);
    const page = this.canvas.getBoundingClientRect();
    const [a, b] = [x - 0.05, x + 0.05].map((x) => {
      const p = s.front3D.localToWorld(new THREE.Vector3(x, y, 0)).project(this.camera);
      return { left: page.left + ((p.x + 1) / 2) * page.width, top: page.top + ((1 - p.y) / 2) * page.height };
    });
    return { left: (a.left + b.left) / 2, top: (a.top + b.top) / 2, size: Math.hypot(b.left - a.left, b.top - a.top) * 10, turn: Math.atan2(b.top - a.top, b.left - a.left) };
  }
  /** The place on that front that is behind a point on the page, from its middle. */
  coverAt(left: number, top: number): { x: number; y: number } | null {
    const s = this.current();
    if (!s) return null;
    const page = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((left - page.left) / page.width) * 2 - 1, 1 - ((top - page.top) / page.height) * 2), this.camera);
    const front = s.front3D, plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1).transformDirection(front.matrixWorld), front.getWorldPosition(new THREE.Vector3()));
    const hit = this.ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const { x, y } = front.worldToLocal(hit);
    return { x, y };
  }
  /** Draws the shadows again, after something was stuck to an album or taken off it. */
  touched() { this.renderer.shadowMap.needsUpdate = true; this.stir(); }

  private faceFront() { this.yawGoal = Math.round(this.yawGoal / (Math.PI * 2)) * Math.PI * 2; }
  private current() { return this.held && this.stacks[this.held.stack].sleeves[this.held.at]; }
  private tell() {
    const s = this.current();
    if (!s || !this.held) return this.on.held(null);
    const { sleeves } = this.stacks[this.held.stack];
    this.on.held({ album: s.album, place: s.place, count: sleeves.length, next: sleeves[s.place - 1]?.album, open: s.open, pulled: s.pulled, turned: Math.round(this.yawGoal / Math.PI) % 2 !== 0 });
  }

  // ---- Adding and taking back albums -------------------------------------------------------

  /** The wall as it stands now. */
  get contents() { return this.data; }

  /** How large one sleeve is on the page when nobody has stepped back, in CSS pixels. */
  sleeveSize(style = this.style, rows = this.layout.ledges.length) { return this.canvas.clientHeight / 2 / TAN / this.wallDistance(style, rows); }

  /** Where a point on the wall is on the page, in CSS pixels, and how much smaller things are there after stepping back. */
  onPage(x: number, y: number): { left: number; top: number; scale: number } {
    this.camera.updateMatrixWorld(); // it may have moved since the last picture was drawn
    const page = this.canvas.getBoundingClientRect(), p = new THREE.Vector3(x, y, 0).project(this.camera);
    return {
      left: page.left + ((p.x + 1) / 2) * page.width,
      top: page.top + ((1 - p.y) / 2) * page.height,
      scale: this.wallDistance() / this.camera.position.z,
    };
  }

  /** Walks to where a year's front cover is, or will be, and says where that is on the page. */
  async slot(year: number): Promise<{ left: number; top: number; width: number; height: number }> {
    this.putBack();
    this.steppedBack = false;
    let i = this.stacks.findIndex((s) => s.year === year);
    if (i < 0) {
      const at = this.stacks.findIndex((s) => s.year > year);
      i = at < 0 ? this.stacks.length : at;
      this.stacks.splice(i, 0, { id: String(year), year, sleeves: [], x: 0, y: 0 });
      this.arrange();
      this.resize();
    }
    const stack = this.stacks[i];
    this.scrollGoal = clamp(stack.x, ...this.range);
    this.velocity = 0;
    const began = performance.now();
    while (performance.now() - began < 2500 && (Math.abs(this.scroll - this.scrollGoal) > 0.004 || Math.abs(this.camera.position.x - this.scroll) > 0.24 || this.back > 0.004))
      await new Promise((r) => setTimeout(r, 40));
    const page = this.canvas.getBoundingClientRect(), xs: number[] = [], ys: number[] = [];
    for (const [x, y, z] of [[-0.5, 0, 0.19], [0.5, 0, 0.19], [-0.5, 1, 0.09], [0.5, 1, 0.09]]) {
      const p = new THREE.Vector3(stack.x + x, stack.y + y, z).project(this.camera);
      xs.push(page.left + ((p.x + 1) / 2) * page.width);
      ys.push(page.top + ((1 - p.y) / 2) * page.height);
    }
    const left = Math.min(...xs), top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  /** Hangs a new favorite in front of its year. */
  async add(album: Album) {
    const sleeve = new Sleeve(album, 0);
    sleeve.root.visible = false;
    await sleeve.printFront(640);
    let i = this.stacks.findIndex((s) => s.year === album.year);
    if (i < 0) { await this.slot(album.year); i = this.stacks.findIndex((s) => s.year === album.year); }
    const stack = this.stacks[i];
    let saved = this.data.stacks.find((s) => s.year === album.year);
    if (!saved) {
      saved = { id: stack.id, year: album.year, albums: [] };
      this.data.stacks.push(saved);
      this.data.stacks.sort((a, b) => a.year - b.year);
    }
    saved.albums.unshift(album);
    for (const s of stack.sleeves) s.place++;
    stack.sleeves.unshift(sleeve);
    stack.pose = undefined;
    this.wallPose(stack, sleeve);
    sleeve.root.position.copy(sleeve.goal.position).add(new THREE.Vector3(0, 0.015, 0.07));
    sleeve.root.quaternion.copy(sleeve.goal.quaternion);
    sleeve.root.visible = true;
    this.scene.add(sleeve.root);
    this.stir();
    this.on.changed();
    await new Promise((r) => setTimeout(r, 900));
  }

  /** Takes back an album its owner regrets, showing the one behind it. */
  async remove(id: number) {
    const stack = this.stacks.find((s) => s.sleeves.some((sleeve) => sleeve.album.id === id));
    if (!stack) return;
    if (this.held && this.stacks[this.held.stack] === stack) this.putBack();
    const sleeve = stack.sleeves.find((s) => s.album.id === id)!;
    stack.sleeves = stack.sleeves.filter((s) => s !== sleeve);
    stack.sleeves.forEach((s, i) => (s.place = i));
    stack.sleeves[0]?.printFront(640).then(() => this.stir());
    stack.pose = undefined;
    for (const s of this.data.stacks) s.albums = s.albums.filter((a) => a.id !== id);
    this.data.stacks = this.data.stacks.filter((s) => s.albums.length);
    sleeve.goal.position.add(new THREE.Vector3(0.1, 0.5, 1.4));
    this.leaving.add(sleeve);
    this.stir();
    this.on.changed();
    await new Promise((r) => setTimeout(r, 700));
    this.leaving.delete(sleeve);
    sleeve.dispose();
    if (!stack.sleeves.length) {
      // An album that was taken down in the meantime is found by the number of its stack, which may change here.
      const inHand = this.held && this.stacks[this.held.stack];
      this.stacks = this.stacks.filter((s) => s !== stack);
      if (this.held && inHand) this.held.stack = this.stacks.indexOf(inHand);
      this.arrange();
      this.resize();
    }
  }
  private leaving = new Set<Sleeve>();

  // ---- Pointer ----------------------------------------------------------------------------

  private listen() {
    const c = this.canvas;
    const at = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    };
    c.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      at(e);
      if (this.mode !== "wall") return this.on.exitDisplay();
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, yaw: this.yawGoal, time: performance.now(), paper: this.pickPaper() };
      this.velocity = 0;
      this.lastTouch = performance.now();
    });
    c.addEventListener("pointermove", (e) => {
      at(e);
      this.lastTouch = performance.now();
      if (this.mode !== "wall") return;
      const d = this.drag;
      if (!d) {
        if (e.pointerType === "mouse") {
          const hit = this.pick();
          if (!this.held) this.hover = hit && !this.viewpoint ? this.stackOf(hit) : -1;
          c.style.cursor = (hit && !this.viewpoint) || this.pickExtension() ? "pointer" : this.held ? "default" : "grab";
        }
        return;
      }
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > 6 && !this.viewpoint) {
        if (d.paper !== undefined) {
          const { paper } = d;
          d.paper = undefined;
          if (this.papers?.grab(paper, e)) {
            this.drag = null;
            if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
            return;
          }
        }
        if (this.held) {
          this.yawGoal += dx * 0.0085;
          this.pitch = clamp(this.pitch + dy * 0.006, -0.75, 0.75);
        } else {
          const units = (2 * this.camera.position.z * TAN * this.camera.aspect) / c.clientWidth, now = performance.now();
          this.scrollGoal = clamp(this.scrollGoal - dx * units, ...this.range);
          this.velocity = (-dx * units) / Math.max(0.008, (now - d.time) / 1000);
          d.time = now;
          this.hover = -1;
        }
      }
      d.x = e.clientX; d.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      const d = this.drag;
      this.drag = null;
      if (!d) return;
      if (d.moved > 6) {
        if (this.held) { // A good push turns it over; a nudge falls back.
          const turned = (this.yawGoal - d.yaw) / Math.PI;
          this.yawGoal = d.yaw + Math.sign(turned) * Math.floor(Math.abs(turned) + 0.78) * Math.PI; this.pitch = 0; this.tell(); }
        else if (performance.now() - d.time > 90) this.velocity = 0;
        return;
      }
      if (e.type === "pointercancel") return;
      if (d.paper !== undefined) return this.papers?.tap(d.paper);
      const hit = this.viewpoint ? null : this.pick();
      if (!this.held) {
        const other = hit ? null : this.pickExtension();
        if (hit) this.take(this.stackOf(hit));
        else if (other) other.it.click(other.object);
        else if (this.viewpoint) this.on.left();
        return;
      }
      if (this.aside) this.on.left();
      else if (!hit || this.stackOf(hit) !== this.held.stack) this.putBack();
      else if (hit === this.current()) this.turnOver();
      else this.flip(hit.place > this.held.at ? 1 : -1);
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => { if (!this.held) this.hover = -1; });
    let settled = 0;
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (this.mode !== "wall") return;
      const amount = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (this.held) {
        if (performance.now() - settled < 420 || Math.abs(amount) < 8) return;
        settled = performance.now();
        this.flip(amount > 0 ? 1 : -1);
      } else if (!this.viewpoint) { this.velocity = 0; this.scrollGoal = clamp(this.scrollGoal + amount * 0.0042, ...this.range); }
    }, { passive: false });
  }

  private pick(): Sleeve | null {
    this.ray.setFromCamera(this.pointer, this.camera);
    const roots = this.held ? this.stacks[this.held.stack].sleeves : this.stacks.flatMap((s) => s.sleeves);
    const hit = this.ray.intersectObjects(roots.filter((s) => s.root.visible).map((s) => s.root), true).find((h) => {
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (!o.visible) return false;
      return true;
    });
    for (let o = hit?.object ?? null; o; o = o.parent) if (o.userData.sleeve) return o.userData.sleeve;
    return null;
  }
  private pickExtension(): { it: Extension; object: THREE.Object3D } | null {
    if (this.held) return null;
    this.ray.setFromCamera(this.pointer, this.camera);
    const hits = this.extensions.flatMap(({ it, root }) => (root ? this.ray.intersectObject(root, true).slice(0, 1).map(({ object, distance }) => ({ it, object, distance })) : []));
    return hits.sort((a, b) => a.distance - b.distance)[0] ?? null;
  }
  /** The paper under the pointer on the album in hand, unless something is in front of it. */
  private pickPaper(): number | undefined {
    const stuck = this.current()?.stuck;
    if (!stuck || !this.papers) return;
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObject(this.current()!.root, true).find((h) => { for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (!o.visible) return false; return true; });
    const papers: number[] | undefined = hit?.object.userData.papers;
    return papers?.[Math.floor((hit!.faceIndex ?? 0) / (hit!.object.userData.faces as number))];
  }
  private stackOf(sleeve: Sleeve) { return this.stacks.findIndex((s) => s.sleeves.includes(sleeve)); }

  // ---- Each frame -------------------------------------------------------------------------

  private wallDistance(style = this.style, rows = this.layout.ledges.length) {
    const height = rows * style.pitchY + style.margin + (this.camera.aspect < 1 ? 0.45 : 0);
    return height / 2 / TAN;
  }
  private wallDrift() { return this.style.drift - (this.camera.aspect < 1 ? 0.18 : 0); } // upright screens have controls at the bottom

  /** The part of the view a held album may fill, leaving room for its caption. */
  private frameFor() {
    const wide = this.camera.aspect >= 1.15;
    if (this.mode !== "wall") return { x: [-0.9, 0.9], y: [-0.72, 0.86] };
    if (wide) return { x: [-0.34, 0.95], y: [-0.86, 0.88] };
    // On upright screens the caption stands below. On a short one it reaches higher, and the album makes room for it.
    const caption = (2 * this.captionHeight) / (this.canvas.clientHeight || innerHeight) - 1;
    return { x: [-0.93, 0.93], y: [clamp(caption, -0.36, 0.4), caption > -0.36 ? 0.97 : 0.9] };
  }

  private wallPose(stack: Stack3D, sleeve: Sleeve) {
    const i = sleeve.place, raised = this.stacks[this.hover] === stack && !this.held;
    const lean = 0.1 + i * 0.004;
    const aside = i ? (i % 2 ? 1 : -1) * (0.045 + Math.ceil(i / 2) * 0.035) + sleeve.jitter * 0.012 : sleeve.jitter * 0.01;
    const fan = raised ? 1.55 : 1;
    const q = sleeve.goal.quaternion.setFromEuler(new THREE.Euler(-lean + (raised && !i ? 0.055 : 0), 0, sleeve.jitter * (i ? 0.022 : 0.006) - (i ? aside * 0.1 : 0)));
    sleeve.goal.position.set(0, 0.5, 0).applyQuaternion(q)
      .add(new THREE.Vector3(stack.x + aside * fan, stack.y + (raised && !i ? 0.02 : 0), Math.max(0.035, 0.175 - i * 0.026) + (raised && !i ? 0.05 : 0)));
    sleeve.speed = 6;
  }

  private placeHeld() {
    const { stack, at } = this.held!, { sleeves } = this.stacks[stack], active = sleeves[at];
    const f = this.frameFor(), a = this.camera.aspect, e = active.extent();
    // Older ones show above the album. On upright screens the last one takes their room, because there is little of it.
    const tall = active.open || sleeves.length === 1 || (a < 1.15 && at === sleeves.length - 1) ? 1.14 : 1.36;
    const D = Math.max(tall / ((f.y[1] - f.y[0]) * TAN), (e.width * 1.1) / ((f.x[1] - f.x[0]) * a * TAN));
    const z = Math.max(this.wallDistance(), D + 1.9);
    const center = new THREE.Vector3(
      this.scroll + ((f.x[0] + f.x[1]) / 2) * TAN * a * D,
      this.wallDrift() + ((f.y[0] + f.y[1]) / 2) * TAN * D - (tall > 1.2 ? 0.09 : 0),
      z - D,
    );
    this.edge = (center.x + e.width / 2 - this.scroll) / D;
    this.heldFrom = z;
    const below = this.wallDrift() - TAN * D - 0.4; // under the bottom edge of the view
    const sway = this.calm.matches ? 0 : 1, away = Math.abs(Math.sin(this.yaw));
    sleeves.forEach((s, i) => {
      const d = i - at;
      if (d === 0) {
        const q = s.goal.quaternion.setFromEuler(new THREE.Euler(this.pitch - this.look.y * 0.06 * sway, this.yaw + this.look.x * 0.13 * sway, 0, "XYZ"));
        s.goal.position.set(-e.center, 0, 0).applyQuaternion(q).add(center);
        s.speed = 9;
      } else if (d > 0) {
        // Older ones stand behind, stepping up and back.
        s.goal.quaternion.setFromEuler(new THREE.Euler(-0.1, 0, s.jitter * 0.025));
        s.goal.position.copy(center).add(new THREE.Vector3(s.jitter * 0.04 + d * 0.015, 0.13 * d + 0.05, -0.28 - d * 0.17 - away * 0.35));
        s.speed = 7;
      } else {
        // Newer ones have been tipped forward, like flipping through a crate, and out of view: on upright screens the caption is there.
        s.goal.quaternion.setFromEuler(new THREE.Euler(1.32, 0, s.jitter * 0.05));
        s.goal.position.copy(center).add(new THREE.Vector3(s.jitter * 0.05, Math.min(-0.74, below - center.y) + d * 0.02, 0.32 + d * 0.03));
        s.speed = 6;
      }
    });
    return z;
  }

  private placeCamera(dt: number) {
    const c = this.camera, { left, right, space } = this.layout, near = this.wallDistance();
    // Stepping back shows the room from wall to wall. Upright screens fit the records, and the rest is a short walk away.
    const from = space.left + 0.3, to = c.aspect < 1 ? right + 1.1 : space.right - 0.3;
    const across = c.aspect < 1 ? Math.min(right - left + 2.2, 8) : Math.min(to - from, 26);
    const whole = Math.max(near, across / 2 / (TAN * c.aspect), (space.ceiling - space.floor) / 2 / TAN);
    const z = this.held ? this.placeHeld() : THREE.MathUtils.lerp(near, whole, this.back);
    // A room too long to see at once can still be walked along from there.
    const half = whole * TAN * c.aspect, middle = from + half < to - half ? clamp(this.scroll, from + half, to - half) : (from + to) / 2;
    const x = THREE.MathUtils.lerp(this.scroll, middle, this.held ? 0 : this.back);
    const y = THREE.MathUtils.lerp(this.wallDrift(), (space.floor + space.ceiling) / 2, this.held ? 0 : this.back);
    const sway = this.calm.matches || this.mode === "still" ? 0 : this.held ? 0.25 : 1, ease = dt ? 1 - Math.exp(-5 * dt) : 1;
    const v = this.held ? null : this.viewpoint;
    if (v) c.position.lerp(this.step.set(v.at.x + this.look.x * 0.06 * sway, v.at.y + this.look.y * 0.04 * sway, v.at.z), dt ? 1 - Math.exp(-3.4 * dt) : 1);
    else c.position.lerp(this.step.set(x + this.look.x * 0.2 * sway, y + this.look.y * 0.1 * sway, z), ease);
    this.down = dt ? THREE.MathUtils.damp(this.down, v?.down ?? 0, 3.8, dt) : v?.down ?? 0;
    const turn = this.held ? -Math.atan(this.aside) * 0.78 : v ? 0 : clamp((this.scrollGoal - this.scroll) * -0.05, -0.12, 0.12) + this.look.x * 0.03 * sway;
    c.rotation.set(-this.look.y * 0.018 * sway - (this.held ? 0 : this.back * 0.03) - this.down, THREE.MathUtils.lerp(c.rotation.y, turn, ease), 0);
  }
  private step = new THREE.Vector3();

  /** One lamp casts all shadows on the wall. It covers the whole wall at once, so walking along costs nothing. */
  private aimLamp({ space, ledges }: Layout) {
    const wide = (space.right - space.left) / 2 + 0.6, low = ledges[ledges.length - 1] - 1.2, high = ledges[0] + 2.4, tall = (high - low) / 2 + 0.6;
    const { shadow, target, position } = this.key, s = shadow.camera, most = this.renderer.capabilities.maxTextureSize;
    s.left = -wide; s.right = wide; s.top = tall; s.bottom = -tall; s.near = 1; s.far = 40;
    s.updateProjectionMatrix();
    const w = Math.min(4096, most, Math.ceil(wide * 2 * 200)), h = Math.min(2048, most, Math.ceil(tall * 2 * 200));
    if (shadow.mapSize.x !== w || shadow.mapSize.y !== h) { shadow.mapSize.set(w, h); shadow.map?.dispose(); shadow.map = null; }
    target.position.set((space.left + space.right) / 2, (low + high) / 2, 0);
    position.set(...this.style.key.from).normalize().multiplyScalar(18).add(target.position);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** The fire never burns the same for long. */
  private light() { room.uFire.value.x = this.style.id === "cabin" && !this.calm.matches ? flicker(this.time) : 1; }

  /** Display mode: walk slowly, and now and then take a record down to look at it. */
  private runTour(dt: number) {
    const t = this.tour, s = this.current();
    t.wait -= dt;
    if (!this.held) {
      this.scrollGoal += t.direction * dt * 0.075;
      if (this.scrollGoal <= this.range[0] || this.scrollGoal >= this.range[1]) t.direction = this.scrollGoal <= this.range[0] ? 1 : -1;
      this.scrollGoal = clamp(this.scrollGoal, ...this.range);
    }
    if (t.wait > 0) return;
    if (!s) {
      // Not the same one twice in a row, unless it is the only one on the wall.
      const near = this.stacks.map((_, i) => i).filter((i) => (i !== t.last || this.stacks.length === 1) && this.stacks[i].sleeves.length > 0 && Math.abs(this.stacks[i].x - this.scroll) < 2.6);
      if (!near.length) { t.wait = 5; return; }
      t.last = near[Math.floor(Math.random() * near.length)];
      this.take(t.last);
      t.step = 0; t.wait = 7;
      return;
    }
    const steps: (() => void)[] = [() => this.turnOver(), () => this.turnOver()];
    if (s.album.gatefold) steps.push(() => this.toggleOpen());
    steps.push(() => this.toggleRecord(), () => { s.putDown(); this.tell(); });
    const next = steps[t.step++];
    if (next) { next(); t.wait = t.step === 2 ? 2.5 : t.step === steps.length ? 2 : 6; }
    else { this.putBack(); t.wait = 16; }
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const moving = !!this.held || !!this.drag || this.dim < 0.98 || Math.abs(this.scroll - this.scrollGoal) > 0.003 || Math.abs(this.back - +this.steppedBack) > 0.003 || this.restless;
    // A frame's time can be from before the wall was built, and time must not run backwards.
    const gap = Math.max(0, now - this.lastFrame);
    // The crate for adding records covers most of the wall, so behind it only what moves is drawn.
    // Now and then it looks again, for pictures that arrived in the meantime.
    if (!moving && gap < 500 && now - this.stirred > 1000 && document.querySelector("dialog[open]")) return;
    // At rest, half the frames look the same and use half the power.
    const resting = !moving && !this.busy && now - this.lastTouch > 4000 && Math.abs(this.scroll - this.scrollGoal) < 0.2;
    // A still view costs nothing once everything hangs in its place.
    if (this.mode === "still" && now - this.stirred > 5000) { this.lastFrame = now; return; }
    if (resting && gap < 30) return;
    this.lastFrame = now;
    this.advance(Math.min(0.05, gap / 1000));
    this.watchSpeed(resting ? 0 : gap, moving);
  };

  /** Draws fewer pixels when a device can't keep up. It waits for a quiet moment, because the change itself takes a while. */
  private watchSpeed(gap: number, moving: boolean) {
    this.slow = gap > 24 && gap < 400 ? this.slow + 1 : Math.max(0, this.slow - 1);
    const ratio = this.renderer.getPixelRatio();
    if (this.slow > 45 && ratio > 0.8 && !moving) { this.slow = 0; this.renderer.setPixelRatio(ratio * 0.8); }
  }

  advance(dt: number, draw = true) {
    this.time += dt;
    room.uTime.value = this.calm.matches ? 0 : this.time;
    if (this.mode === "display") this.runTour(dt);
    if (this.pendingStyle && this.dim < 0.03) {
      this.style = this.pendingStyle;
      this.pendingStyle = null;
      this.arrange();
      this.resize();
    }
    if (this.arriving && this.dim < 0.03) { this.arriving(); this.arriving = null; }
    const dark = !!(this.pendingStyle || this.arriving);
    const target = dark ? 0 : this.held ? 0.22 : 1;
    this.dim = THREE.MathUtils.damp(this.dim, target, dark ? 11 : 4, dt);
    room.uDim.value = this.dim;
    if (!this.drag && Math.abs(this.velocity) > 0.02) {
      this.scrollGoal = clamp(this.scrollGoal + this.velocity * dt, ...this.range);
      this.velocity *= Math.exp(-3.2 * dt);
    }
    this.scroll = THREE.MathUtils.damp(this.scroll, this.scrollGoal, 7, dt);
    this.back = THREE.MathUtils.damp(this.back, this.steppedBack ? 1 : 0, 3.5, dt);
    this.yaw = THREE.MathUtils.damp(this.yaw, this.yawGoal, this.drag ? 22 : 6, dt);
    this.look.lerp(this.mode === "wall" ? this.pointer : new THREE.Vector2(Math.sin(this.time * 0.11) * 0.7, 0), 1 - Math.exp(-3 * dt));

    this.placeCamera(dt);
    this.light();
    let moved = false, shadows = false;
    const pace = this.calm.matches ? dt * 2.5 : dt;
    this.stacks.forEach((s, i) => {
      const isHeld = this.held?.stack === i;
      const pose = isHeld ? "held" : `${s.x} ${s.y} ${s.sleeves.length} ${this.hover === i && !this.held}`;
      if (pose !== s.pose || isHeld) {
        for (const sleeve of s.sleeves) { if (!isHeld) this.wallPose(s, sleeve); sleeve.shades = !isHeld; }
        if (pose !== s.pose) moved = shadows = true;
        s.pose = pose;
      }
      for (const sleeve of s.sleeves) {
        // On its way back an album casts no shadow until it hangs again, so until then the others' needn't be redrawn.
        const wasOut = sleeve.inHand;
        if (!sleeve.update(pace, isHeld && this.held!.at === sleeve.place) || isHeld) continue;
        if (this.hanging && !this.near(s.x)) continue;
        moved = true;
        shadows ||= !wasOut || !sleeve.inHand;
      }
    });
    for (const sleeve of this.leaving) { sleeve.update(dt, false); moved = shadows = true; }
    this.restless = moved;
    // While the first records arrive there is a lot to do, so then every other frame keeps the shadows of the one before.
    this.unshaded ||= shadows;
    if (this.unshaded && !(this.hanging && this.shaded)) { this.renderer.shadowMap.needsUpdate = true; this.unshaded = false; this.shaded = true; }
    else this.shaded = false;
    for (const { it } of this.extensions) it.update?.(dt);
    this.dust.visible = !this.calm.matches && !this.held && this.mode !== "still";
    this.dust.position.set(this.scroll - 4.5, -2.5, 0.4);
    if (draw) { this.unseen?.(); this.renderer.render(this.scene, this.camera); }
  }
  private unshaded = false;
  private shaded = false;
  /** Whether a sleeve was moving in the last frame. */
  private restless = false;

  private stir() { this.stirred = performance.now(); }

  // ---- Pictures ---------------------------------------------------------------------------

  /** Renders the wall as an image of any size, hung again to fit its shape. */
  async picture(width: number, height: number): Promise<Blob> {
    this.putBack();
    const waited = performance.now();
    const busy = () => this.pendingStyle || this.arriving || this.stacks.some((s) => s.sleeves.some((sleeve) => sleeve.inHand));
    while (busy() && performance.now() - waited < 4000) await new Promise((r) => setTimeout(r, 50));

    const visit = this.visit;
    const plan = frame(width / height, this.stacks.length, { pitch: PITCH, pitchY: this.style.pitchY, margin: this.style.margin, drift: this.style.drift, neat: this.style.id === "bar" });
    const shown = this.stacks.slice(-plan.rows * plan.columns);
    // Covers that will be larger than on the wall are printed again, sharper.
    const size = Math.min(1200, Math.ceil(height / plan.height)), sharp = new Map<Sleeve, THREE.Texture>();
    if (size > 640) for (const { sleeves } of shown) if (sleeves[0]) sharp.set(sleeves[0], asTexture(await sleeves[0].print(size)));
    if (visit !== this.visit) { for (const t of sharp.values()) t.dispose(); throw new Error("The wall changed. Please try again."); }

    // From here on nothing waits, so the page never shows the rearranged wall.
    const { renderer, scene, canvas, layout, hover } = this, ratio = renderer.getPixelRatio();
    const uniforms = lighting();
    const places = this.stacks.map((s) => [s, s.x, s.y] as const);
    const poses = this.stacks.flatMap((s) => s.sleeves).map((s) => [s.root, s.root.visible, s.root.position.clone(), s.root.quaternion.clone()] as const);
    const papers = this.stacks.flatMap((s) => s.sleeves.map((sleeve) => sleeve.stuck));
    const away = [this.roomGroup, ...this.extensions.map(({ root }) => root), ...papers, this.dust].filter((o): o is THREE.Group => !!o && o.visible);
    let blob: Promise<Blob>, set: Room | undefined;
    try {
      this.hover = -1;
      for (const o of away) o.visible = false;
      for (const [root] of poses) root.visible = false;
      set = this.furnish(this.style, (this.layout = this.place(shown, plan.rows, 0)));
      scene.add(set.group);
      for (const [uniform, value] of set.lights) uniform.value = value;
      room.uDim.value = 1;
      for (const s of shown) for (const sleeve of s.sleeves) {
        this.wallPose(s, sleeve);
        sleeve.root.position.copy(sleeve.goal.position);
        sleeve.root.quaternion.copy(sleeve.goal.quaternion);
        sleeve.root.visible = true;
        sleeve.root.matrixWorldAutoUpdate = true; // even if it was at rest
      }
      for (const [sleeve, map] of sharp) sharp.set(sleeve, sleeve.swapFront(map)!);
      const camera = new THREE.PerspectiveCamera(FOV, width / height, 0.1, 80);
      // The middle of the records, which is not the middle of a room that is wider than they need.
      const across = shown.length ? Math.max(...shown.map((s) => s.x)) : this.layout.right;
      camera.position.set((this.layout.left + across) / 2 + plan.x, plan.y, plan.height / 2 / TAN);
      this.aimLamp(this.layout);
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.render(scene, camera);
      blob = finish(canvas, width, height, this.style.id === "loft" ? 0.15 : 0.5);
    } finally {
      for (const [sleeve, map] of sharp) sleeve.swapFront(map)?.dispose();
      for (const [uniform, value] of uniforms) uniform.value = value;
      for (const [s, x, y] of places) { s.x = x; s.y = y; s.pose = undefined; } // hung for the picture, so to be hung again
      for (const [root, visible, position, quaternion] of poses) { root.visible = visible; root.position.copy(position); root.quaternion.copy(quaternion); root.matrixWorldAutoUpdate = true; }
      if (set) { scene.remove(set.group); disposeRoom(set.group); }
      for (const o of away) o.visible = true;
      this.layout = layout;
      this.aimLamp(layout);
      this.hover = hover;
      renderer.setPixelRatio(ratio);
      this.resize();
      this.advance(0);
    }
    return blob;
  }

  /** Stops the clock, so tests can step it with advance(). */
  pause() { this.paused = true; cancelAnimationFrame(this.frame); }
}
