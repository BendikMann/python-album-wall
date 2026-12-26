import { pen, sheet, type Sheet } from "./canvas";

/** The light that neon, lit shelves and lamps throw on a wall. A worker can paint it, so nothing here needs the page. */

export type Point = [x: number, y: number];
/** A soft patch of light, such as a lamp makes. */
export interface Pool { x: number; y: number; wide: number; high: number; color: [number, number, number] }
export interface Area { left: number; bottom: number; width: number; height: number }

export interface Lights { area: Area; strokes: Point[][]; shelves: { y: number; from: number; to: number }[]; pools: Pool[] }

/** Paints the light on the wall: red from the numbers, amber from under and over each shelf. Its square is used, for depth in the dark. */
export function paintGlow({ area, strokes, shelves, pools }: Lights): { wall: Sheet; halo: Sheet } {
  const scale = Math.min(40, 4096 / area.width), make = (part = 1) => sheet(Math.ceil(area.width * scale * part), Math.ceil(area.height * scale * part));
  const px = (x: number) => (x - area.left) * scale, py = (y: number) => (area.bottom + area.height - y) * scale;

  const halo = make(), h = pen(halo);
  h.globalCompositeOperation = "lighter";
  for (const [blur, color, width] of [[0.05, "rgb(255 60 90 / .62)", 0.05], [0.22, "rgb(255 40 84 / .55)", 0.09], [0.7, "rgb(255 26 72 / .62)", 0.16], [1.3, "rgb(255 20 66 / .55)", 0.3]] as const) {
    // A wide blur looks the same when it is painted small and enlarged, and takes far less time.
    const part = blur > 0.5 ? 0.25 : blur > 0.1 ? 0.5 : 1, small = part < 1 ? make(part) : halo, s = pen(small), aside = halo.width * 2;
    s.globalCompositeOperation = "lighter";
    s.lineCap = s.lineJoin = "round";
    s.shadowBlur = blur * scale * part; s.shadowColor = color; s.strokeStyle = color; s.lineWidth = width * scale * part;
    // Only the blur is wanted, so the stroke itself is drawn off to the side.
    s.shadowOffsetX = aside * part;
    for (const stroke of strokes) {
      s.beginPath();
      stroke.forEach(([x, y], i) => s[i ? "lineTo" : "moveTo"]((px(x) - aside) * part, py(y) * part));
      s.stroke();
    }
    if (small !== halo) h.drawImage(small, 0, 0, halo.width, halo.height);
  }

  const wall = make(), g = pen(wall);
  g.fillStyle = "#000"; g.fillRect(0, 0, wall.width, wall.height);
  g.globalCompositeOperation = "lighter";
  for (const { y, from, to } of shelves) {
    const paint = (reach: number, power: number, up: 1 | -1) => {
      const fade = g.createLinearGradient(0, py(y), 0, py(y + reach * up));
      for (let i = 0; i <= 8; i++) fade.addColorStop(i / 8, `rgb(255 222 196 / ${(power * Math.exp((-i / 8) * 2.6) * (1 - i / 8)).toFixed(3)})`);
      g.fillStyle = fade;
      g.fillRect(px(from), Math.min(py(y), py(y + reach * up)), (to - from) * scale, reach * scale);
    };
    paint(1.5, 0.98, 1);
    paint(0.95, 0.72, -1);
    // The strips end before the wall does.
    for (const [x, side] of [[from, 1], [to, -1]] as const) {
      const fade = g.createLinearGradient(px(x), 0, px(x + side * 0.7), 0);
      fade.addColorStop(0, "rgb(0 0 0 / .8)"); fade.addColorStop(1, "rgb(0 0 0 / 0)");
      g.globalCompositeOperation = "source-over"; g.fillStyle = fade;
      g.fillRect(Math.min(px(x), px(x + side * 0.7)), 0, 0.7 * scale, wall.height);
      g.globalCompositeOperation = "lighter";
    }
  }
  for (const { x, y, wide, high, color } of pools) {
    g.save();
    g.translate(px(x), py(y)); g.scale(wide * scale, high * scale);
    const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (let i = 0; i <= 8; i++) fade.addColorStop(i / 8, `rgb(${color.join(" ")} / ${((1 - i / 8) ** 1.6).toFixed(3)})`);
    g.fillStyle = fade; g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  g.drawImage(halo, 0, 0);
  return { wall, halo };
}
