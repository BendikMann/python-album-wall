import { pen, sheet, type Sheet } from "./canvas";
import { given, printPart, type Part } from "./art";
import type { Album } from "./data";
import { paintGlow, type Lights } from "./glow";

/** Prints parts of albums away from the page, so that nothing on it has to wait. See printing.ts. */

export type Order = { fonts: Record<string, string> } | { id: number; lights: Lights } | { id: number; album: Album; part: Part; size: number; disc: number; flip: boolean; strips: number; pictures: [url: string, strips: ImageBitmap[]][] };
export type Print = { id: number; bitmaps?: ImageBitmap[] };

const desk = self as unknown as { fonts: FontFaceSet; postMessage(m: Print, moved?: Transferable[]): void };
let fonts: Promise<unknown> = Promise.resolve(), line: Promise<unknown> = Promise.resolve();

function joined(strips: ImageBitmap[]) {
  const canvas = new OffscreenCanvas(strips[0].width, strips.reduce((sum, s) => sum + s.height, 0)), g = pen(canvas);
  let y = 0;
  for (const strip of strips) { g.drawImage(strip, 0, y); y += strip.height; strip.close(); }
  return canvas;
}

/** The rows of a picture from one height to another. */
function cut(canvas: Sheet, from: number, to: number) {
  if (to - from === canvas.height) return canvas;
  const strip = sheet(canvas.width, to - from);
  pen(strip).drawImage(canvas, 0, -from);
  return strip;
}

/**
 * Graphics cards want their pictures upside down, and can't turn this kind by themselves. It always packs a whole canvas:
 * Safari on iPhones turns a picture before it cuts a piece out, so a strip from the top came from the bottom.
 */
const packed = (canvas: Sheet, flip: boolean) => createImageBitmap(canvas, { imageOrientation: flip ? "flipY" : "from-image", premultiplyAlpha: flip ? "none" : "default" });

addEventListener("message", ({ data }: MessageEvent<Order>) => {
  if ("fonts" in data) {
    fonts = Promise.allSettled(Object.entries(data.fonts).map(async ([name, url]) => { desk.fonts.add(await new FontFace(name, `url(${url})`).load()); }));
    return;
  }
  if ("lights" in data) {
    line = line.then(async () => {
      try {
        const { wall, halo } = paintGlow(data.lights), bitmaps = await Promise.all([wall, halo].map((c) => packed(c, true)));
        desk.postMessage({ id: data.id, bitmaps }, bitmaps);
      } catch { desk.postMessage({ id: data.id }); }
    });
    return;
  }
  const { id, album, part, size, disc, flip, strips, pictures } = data;
  line = line.then(async () => {
    try {
      await fonts;
      for (const [url, parts] of pictures) given.set(url, joined(parts));
      const canvas = await printPart(album, part, size, disc);
      const from = (i: number) => Math.round((size * i) / strips), bitmaps = await Promise.all(Array.from({ length: strips }, (_, i) => packed(cut(canvas, from(i), from(i + 1)), flip)));
      desk.postMessage({ id, bitmaps }, bitmaps);
    } catch {
      desk.postMessage({ id }); // the page prints it instead
    } finally {
      for (const [url] of pictures) given.delete(url);
    }
  });
});
