import * as THREE from "three";
import { room } from "./light";
import { clamp } from "./noise";

/** Numbers bent from glass tube, and the light they and the lit shelves throw on the wall, worked out once. */

type Point = [number, number];
const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number): Point[] =>
  Array.from({ length: 15 }, (_, i) => { const a = ((from + ((to - from) * i) / 14) * Math.PI) / 180; return [x + rx * Math.cos(a), y + ry * Math.sin(a)]; });
const six: Point[] = [[0.47, 0.98], [0.2, 0.76], [0.05, 0.48], ...arc(0.3, 0.29, 0.27, 0.29, 172, 520)];
/** One stroke for each digit, 0.6 wide and 1 high, the way a glass bender would make it. */
const digits: Point[][] = [
  arc(0.3, 0.5, 0.27, 0.5, 98, 442),
  [[0.1, 0.76], [0.34, 1], [0.34, 0]],
  [...arc(0.3, 0.71, 0.26, 0.29, 165, -38), [0.04, 0], [0.57, 0]],
  [...arc(0.28, 0.75, 0.25, 0.25, 150, -75), ...arc(0.28, 0.27, 0.29, 0.27, 75, -150)],
  [[0.43, 0], [0.43, 1], [0.02, 0.3], [0.59, 0.3]],
  [[0.53, 1], [0.12, 1], [0.07, 0.54], ...arc(0.28, 0.32, 0.29, 0.32, 125, -145)],
  six,
  [[0.03, 1], [0.56, 1], [0.2, 0]],
  Array.from({ length: 33 }, (_, i) => { const t = 0.16 + (i / 32) * (Math.PI * 2 - 0.2); return [0.3 + 0.28 * Math.sin(2 * t) * (Math.cos(t) > 0 ? 0.88 : 1), 0.5 + 0.5 * Math.cos(t)] as Point; }),
  six.map(([x, y]) => [0.6 - x, 1 - y] as Point),
];

/** Cuts corners, because glass can't be folded. */
function soften(points: Point[]): Point[] {
  const cut: Point[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]], k = Math.min(0.25, 0.09 / (Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6));
    cut.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], [b[0] + (a[0] - b[0]) * k, b[1] + (a[1] - b[1]) * k]);
  }
  return [...cut, points[points.length - 1]];
}

/** The strokes of a number, centered on a point. */
export function bend(text: string, x: number, y: number, height: number): Point[][] {
  const step = 0.8, from = -((text.length - 1) * step + 0.6) / 2;
  return [...text].filter((c) => /\d/.test(c)).map((c, i) =>
    soften(soften(digits[Number(c)])).map(([px, py]) => [x + (from + i * step + px) * height, y + (py - 0.5) * height]));
}

export function tube(stroke: Point[], radius: number, z: number) {
  const curve = new THREE.CatmullRomCurve3(stroke.map(([x, y]) => new THREE.Vector3(x, y, z)), false, "centripetal");
  return new THREE.TubeGeometry(curve, Math.min(48, stroke.length * 2), radius, 7);
}

/** Lit gas: nearly white where you look into the tube, and its own color toward the edges. */
export const gas = (edge = "#fb2963", core = "#ffd0ce") => new THREE.ShaderMaterial({
  uniforms: { uDim: room.uDim, uTime: room.uTime, uEdge: { value: new THREE.Color(edge) }, uCore: { value: new THREE.Color(core) } },
  vertexShader: /* glsl */ `varying vec3 vN, vV; varying float vX;
    void main(){ vec4 p = modelViewMatrix * vec4(position,1.); vN = normalMatrix * normal; vV = -p.xyz; vX = floor(position.x/1.42+.5); gl_Position = projectionMatrix * p; }`,
  fragmentShader: /* glsl */ `varying vec3 vN, vV; varying float vX; uniform float uDim, uTime; uniform vec3 uEdge, uCore;
    void main(){
      float f = clamp(dot(normalize(vN), normalize(vV)), 0., 1.);
      float hum = 1. - .05 * step(.93, sin(uTime * 9. + vX * 4.) * sin(uTime * 2.3 + vX));
      gl_FragColor = vec4(mix(uEdge, uCore, pow(f, 2.2)) * hum * (.35 + .65 * uDim), 1.);
      #include <colorspace_fragment>
    }`,
});

/** A soft patch of light, such as a lamp makes. */
export interface Pool { x: number; y: number; wide: number; high: number; color: [number, number, number] }
export interface Area { left: number; bottom: number; width: number; height: number }

/** Paints the light on the wall: red from the numbers, amber from under and over each shelf. Its square is used, for depth in the dark. */
export function* glow(area: Area, strokes: Point[][], shelves: { y: number; from: number; to: number }[], pools: Pool[] = []): Generator<void, { map: THREE.CanvasTexture; air: THREE.CanvasTexture }> {
  const scale = Math.min(40, 4096 / area.width), make = (part = 1) => {
    const c = document.createElement("canvas");
    c.width = Math.ceil(area.width * scale * part); c.height = Math.ceil(area.height * scale * part);
    return c;
  };
  const px = (x: number) => (x - area.left) * scale, py = (y: number) => (area.bottom + area.height - y) * scale;

  const halo = make(), h = halo.getContext("2d")!;
  h.globalCompositeOperation = "lighter";
  for (const [blur, color, width] of [[0.05, "rgb(255 60 90 / .62)", 0.05], [0.22, "rgb(255 40 84 / .55)", 0.09], [0.7, "rgb(255 26 72 / .62)", 0.16], [1.3, "rgb(255 20 66 / .55)", 0.3]] as const) {
    // A wide blur looks the same when it is painted small and enlarged, and takes far less time.
    const part = blur > 0.5 ? 0.25 : blur > 0.1 ? 0.5 : 1, small = part < 1 ? make(part) : halo, s = small.getContext("2d")!, aside = halo.width * 2;
    s.globalCompositeOperation = "lighter";
    s.lineCap = s.lineJoin = "round";
    s.shadowBlur = blur * scale * part; s.shadowColor = color; s.strokeStyle = color; s.lineWidth = width * scale * part;
    // Only the blur is wanted, so the stroke itself is drawn off to the side.
    s.shadowOffsetX = aside * part;
    for (const [n, stroke] of strokes.entries()) {
      s.beginPath();
      stroke.forEach(([x, y], i) => s[i ? "lineTo" : "moveTo"]((px(x) - aside) * part, py(y) * part));
      s.stroke();
      if (n % 24 === 23) yield;
    }
    if (small !== halo) h.drawImage(small, 0, 0, halo.width, halo.height);
    yield;
  }

  const wall = make(), g = wall.getContext("2d")!;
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
  const map = new THREE.CanvasTexture(wall), air = new THREE.CanvasTexture(halo);
  air.colorSpace = THREE.SRGBColorSpace;
  return { map, air };
}

/** How brightly the fire burns at a moment, around 1. */
export const flicker = (t: number) => clamp(1 + Math.sin(t * 7.3) * 0.03 + Math.sin(t * 11.7 + 1.3) * 0.022 + Math.sin(t * 2.1) * 0.05 + Math.sin(t * 0.73) * 0.05, 0.8, 1.16);
