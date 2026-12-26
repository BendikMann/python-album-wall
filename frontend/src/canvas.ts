/** What painting needs, on the page as well as in the worker that paints beside it. */

export type Sheet = HTMLCanvasElement | OffscreenCanvas;
export type G = CanvasRenderingContext2D;

export function sheet(width: number, height = width): Sheet {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  return canvas;
}
/**
 * Paints on a canvas of either kind, without the graphics card. Painting there would make the wall wait, even from a
 * worker, because both use the same card. So this is the only place that asks for a 2D context (tests/js/canvas.test.mjs).
 */
export const pen = (canvas: Sheet) => canvas.getContext("2d", { willReadFrequently: true }) as G;

export const face = (name: string) => `"${name}", Georgia, serif`;
