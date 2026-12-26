/** What painting needs, on the page as well as in the worker that paints beside it. */

export type Sheet = HTMLCanvasElement | OffscreenCanvas;
export type G = CanvasRenderingContext2D;

export function sheet(width: number, height = width): Sheet {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  return canvas;
}
/** Both kinds of canvas are painted in the same way. */
export const pen = (canvas: Sheet) => canvas.getContext("2d") as G;

export const face = (name: string) => `"${name}", Georgia, serif`;
