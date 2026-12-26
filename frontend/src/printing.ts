import { loadPicture, printPart, type Part } from "./art";
import type { Sheet } from "./canvas";
import type { Album, Picture } from "./data";
import { files } from "./fonts";
import type { Order, Print } from "./printer";
import Printer from "./printer?worker&inline";

/**
 * Printing an album takes a phone long enough to make the wall stutter, so a worker does it. A browser that can't
 * paint in a worker prints on the page instead.
 */
let worker: Worker | null | undefined, count = 0;
const waiting = new Map<number, (bitmap?: ImageBitmap) => void>();

function start(): Worker | null {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return null;
  try {
    const made = new Printer();
    made.onmessage = ({ data }: MessageEvent<Print>) => { waiting.get(data.id)?.(data.bitmap); waiting.delete(data.id); };
    made.onerror = () => { worker = null; for (const done of waiting.values()) done(); waiting.clear(); };
    // The address of a font may be relative to the page, which a worker doesn't know.
    made.postMessage({ fonts: Object.fromEntries(Object.entries(files).map(([name, url]) => [name, new URL(url, location.href).href])) } satisfies Order);
    return made;
  } catch { return null; }
}

const whole = (p: Picture | null) => p && { ...p, large: new URL(p.large, location.href).href, small: new URL(p.small, location.href).href };

/** A printed part, either a canvas or a picture that is ready for the graphics card, and then upside down if `flip` is set. */
export async function print(album: Album, part: Part, size: number, disc = 0, flip = false): Promise<Sheet | ImageBitmap> {
  worker ??= start();
  if (worker) {
    const a = album.art, art = { front: whole(a.front), back: whole(a.back), inside_left: whole(a.inside_left), inside_right: whole(a.inside_right) };
    const copy: Album = { ...album, art, discs: album.discs.map((d) => ({ ...d, sleeve: whole(d.sleeve) })) };
    // Only a page can read an SVG, so those are sent along as pictures.
    const own = part === "label" ? null : part === "sleeve" ? copy.discs[disc]?.sleeve : art[part], pictures: [string, ImageBitmap][] = [];
    if (own?.source === "designed") {
      const image = await loadPicture(own, size);
      if (image) pictures.push([size > 640 ? own.large : own.small, await createImageBitmap(image, { resizeWidth: size, resizeHeight: size })]);
    }
    if (worker) {
      const id = ++count, reply = new Promise<ImageBitmap | undefined>((done) => waiting.set(id, done));
      worker.postMessage({ id, album: copy, part, size, disc, flip, pictures } satisfies Order, pictures.map(([, p]) => p));
      const bitmap = await reply;
      if (bitmap) return bitmap;
    }
  }
  return printPart(album, part, size, disc);
}
