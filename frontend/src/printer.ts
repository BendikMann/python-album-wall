import { pen } from "./canvas";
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

addEventListener("message", ({ data }: MessageEvent<Order>) => {
  if ("fonts" in data) {
    fonts = Promise.allSettled(Object.entries(data.fonts).map(async ([name, url]) => { desk.fonts.add(await new FontFace(name, `url(${url})`).load()); }));
    return;
  }
  if ("lights" in data) {
    line = line.then(async () => {
      try {
        const { wall, halo } = paintGlow(data.lights), bitmaps = await Promise.all([wall, halo].map((c) => createImageBitmap(c, { imageOrientation: "flipY", premultiplyAlpha: "none" })));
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
      // Graphics cards want their pictures upside down, and can't turn this kind by themselves.
      const from = (i: number) => Math.round((size * i) / strips), bitmaps = await Promise.all(Array.from({ length: strips }, (_, i) => createImageBitmap(canvas, 0, from(i), size, from(i + 1) - from(i), { imageOrientation: flip ? "flipY" : "from-image", premultiplyAlpha: flip ? "none" : "default" })));
      desk.postMessage({ id, bitmaps }, bitmaps);
    } catch {
      desk.postMessage({ id }); // the page prints it instead
    } finally {
      for (const [url] of pictures) given.delete(url);
    }
  });
});
