import { given, printPart, type Part } from "./art";
import type { Album } from "./data";

/** Prints parts of albums away from the page, so that nothing on it has to wait. See printing.ts. */

export type Order = { fonts: Record<string, string> } | { id: number; album: Album; part: Part; size: number; disc: number; flip: boolean; pictures: [string, ImageBitmap][] };
export type Print = { id: number; bitmap?: ImageBitmap };

const desk = self as unknown as { fonts: FontFaceSet; postMessage(m: Print, moved?: Transferable[]): void };
let fonts: Promise<unknown> = Promise.resolve(), line: Promise<unknown> = Promise.resolve();

addEventListener("message", ({ data }: MessageEvent<Order>) => {
  if ("fonts" in data) {
    fonts = Promise.allSettled(Object.entries(data.fonts).map(async ([name, url]) => { desk.fonts.add(await new FontFace(name, `url(${url})`).load()); }));
    return;
  }
  const { id, album, part, size, disc, flip, pictures } = data;
  line = line.then(async () => {
    try {
      await fonts;
      for (const [url, picture] of pictures) given.set(url, picture);
      const canvas = await printPart(album, part, size, disc);
      // Graphics cards want their pictures upside down, and can't turn this kind by themselves.
      const bitmap = await createImageBitmap(canvas, { imageOrientation: flip ? "flipY" : "from-image", premultiplyAlpha: flip ? "none" : "default" });
      desk.postMessage({ id, bitmap }, [bitmap]);
    } catch {
      desk.postMessage({ id }); // the page prints it instead
    } finally {
      for (const [url, picture] of pictures) { given.delete(url); picture.close(); }
    }
  });
});
