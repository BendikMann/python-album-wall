import { loadPicture, printPart, type Part } from "./art";
import type { Sheet } from "./canvas";
import type { Album, Picture } from "./data";
import { files } from "./fonts";
import type { Lights } from "./glow";
import type { Order, Print } from "./printer";
import Printer from "./printer?worker&inline";

/**
 * Printing an album takes a phone long enough to make the wall stutter, so a worker does it. A browser that can't
 * paint in a worker prints on the page instead.
 */
let worker: Worker | null | undefined, count = 0;
const waiting = new Map<number, (bitmaps?: ImageBitmap[]) => void>();

function start(): Worker | null {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return null;
  try {
    const made = new Printer();
    made.onmessage = ({ data }: MessageEvent<Print>) => { waiting.get(data.id)?.(data.bitmaps); waiting.delete(data.id); };
    made.onerror = () => { worker = null; for (const done of waiting.values()) done(); waiting.clear(); };
    // The address of a font may be relative to the page, which a worker doesn't know.
    made.postMessage({ fonts: Object.fromEntries(Object.entries(files).map(([name, url]) => [name, new URL(url, location.href).href])) } satisfies Order);
    return made;
  } catch { return null; }
}

function ask(order: Order & { id: number }, moved: Transferable[] = []) {
  const reply = new Promise<ImageBitmap[] | undefined>((done) => waiting.set(order.id, done));
  worker!.postMessage(order, moved);
  return reply;
}

/** The light on a wall and in the air before it, or nothing if the page has to paint it. */
export async function printGlow(lights: Lights) {
  worker ??= start();
  return worker ? ask({ id: ++count, lights }) : undefined;
}

const whole = (p: Picture | null) => p && { ...p, large: new URL(p.large, location.href).href, small: new URL(p.small, location.href).href };

/** Copies a drawing in four strips, with time for a frame in between. */
async function inStrips(image: HTMLImageElement, size: number) {
  const strips: ImageBitmap[] = [], w = image.naturalWidth || size, h = image.naturalHeight || size;
  for (let i = 0; i < 4; i++) {
    const from = Math.round((size * i) / 4), to = Math.round((size * (i + 1)) / 4);
    strips.push(await createImageBitmap(image, 0, (from / size) * h, w, ((to - from) / size) * h, { resizeWidth: size, resizeHeight: to - from }));
    await new Promise((r) => setTimeout(r, 20));
  }
  return strips;
}

/** A printed part, either a canvas or a picture that is ready for the graphics card, and then upside down if `flip` is set. */
export async function print(album: Album, part: Part, size: number, disc = 0, flip = false): Promise<Sheet | ImageBitmap> {
  return (await printStrips(album, part, size, disc, flip, 1))[0];
}

/** The same in strips from top to bottom, because sending a large picture to the graphics card in one go takes too long. */
export async function printStrips(album: Album, part: Part, size: number, disc: number, flip: boolean, strips: number): Promise<[Sheet] | ImageBitmap[]> {
  worker ??= start();
  if (worker) {
    const a = album.art, art = { front: whole(a.front), back: whole(a.back), inside_left: whole(a.inside_left), inside_right: whole(a.inside_right) };
    const copy: Album = { ...album, art, discs: album.discs.map((d) => ({ ...d, sleeve: whole(d.sleeve) })) };
    // Only a page can read an SVG, so those are sent along as pictures.
    const own = part === "label" ? null : part === "sleeve" ? copy.discs[disc]?.sleeve : art[part], pictures: [string, ImageBitmap[]][] = [];
    if (own?.source === "designed") {
      const image = await loadPicture(own, size);
      if (image instanceof HTMLImageElement) pictures.push([size > 640 ? own.large : own.small, await inStrips(image, size)]);
    }
    if (worker) {
      const bitmaps = await ask({ id: ++count, album: copy, part, size, disc, flip, strips, pictures }, pictures.flatMap(([, parts]) => parts));
      if (bitmaps) return bitmaps;
    }
  }
  return [await printPart(album, part, size, disc)];
}
