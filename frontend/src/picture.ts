/** How the wall is framed in a picture, such as a wallpaper or a link preview. */

export interface PictureOptions {
  /** Whether the owner's name is in the picture. */
  sign?: boolean;
}
interface Room { pitch: number; pitchY: number; bar: boolean }
/** Sizes are in sleeves. x and y move the view away from the middle of the stacks. */
export interface Frame { rows: number; columns: number; height: number; x: number; y: number }

/** Chooses how many rows and columns to hang: as many years as stay easy to recognize, as large as they fit. */
export function frame(aspect: number, stacks: number, { sign, pitch, pitchY, bar }: PictureOptions & Room): Frame {
  const portrait = aspect < 1;
  const most = bar ? 4 : portrait ? 5 : 4;
  const widest = sign ? 10.5 : portrait ? Math.max(3.7, aspect * 5.5) : 13;
  // Phones show the time at the top.
  const clear = portrait ? 0.17 : 0;
  const margins = 1.7 + (sign ? pitch * 1.22 : 0);
  let best: (Frame & { shown: number }) | undefined;
  for (let rows = 1; rows <= Math.min(most, Math.max(1, stacks)); rows++) {
    const columns = Math.min(Math.max(1, Math.ceil(stacks / rows)), Math.max(1, Math.floor((widest - margins) / pitch) + 1));
    const height = Math.max((rows * pitchY + (bar ? 0.72 : 0.86)) / (1 - clear), ((columns - 1) * pitch + margins) / aspect);
    if (rows > 1 && height * aspect > widest * 1.02) continue;
    const shown = Math.min(stacks, rows * columns);
    if (!best || shown > best.shown || (shown === best.shown && height < best.height))
      best = { rows, columns, height, shown, x: sign ? pitch * 0.61 : 0, y: (bar ? 0.2 : 0) + (height * clear) / 2 };
  }
  return best!;
}

/** Adds the soft edge that the page has, and packs the picture as a JPEG. The canvas is read before this returns. */
export function finish(view: HTMLCanvasElement, width: number, height: number, edge: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.drawImage(view, 0, 0, width, height);
  const shade = getComputedStyle(document.body).getPropertyValue("--shade").trim() || "20 12 7";
  g.setTransform(width, 0, 0, height, 0, 0);
  const fade = g.createRadialGradient(0.5, 0.45, 0, 0.5, 0.45, 0.76);
  fade.addColorStop(0.55, `rgb(${shade} / 0)`);
  fade.addColorStop(1, `rgb(${shade} / ${edge})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 1, 1);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This browser could not make the picture."))), "image/jpeg", 0.92));
}
