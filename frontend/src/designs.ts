import { face } from "./fonts";
import { blend, fbm, parseColor, type Rng } from "./noise";

/**
 * Cover designs for the sample albums. Each paints a 1000 by 1000 square.
 * `c` is the album's colors: ground, then four inks, the last of which suits text.
 */
type G = CanvasRenderingContext2D;
export type Design = (g: G, c: string[], random: Rng, seed: number) => void;
export interface TitleSpot {
  /** Baseline of the title and of the artist, both from the top. */
  y: number; artistY: number;
  align: CanvasTextAlign;
  size: number; color: number; artistColor?: number;
  width?: number;
}

const TAU = Math.PI * 2;

export function fill(g: G, color: string) {
  g.fillStyle = color;
  g.fillRect(0, 0, 1000, 1000);
}
function vertical(g: G, stops: string[], y0 = 0, y1 = 1000) {
  const grad = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach((s, i) => grad.addColorStop(i / (stops.length - 1), s));
  return grad;
}
function disc(g: G, x: number, y: number, r: number, color: string | CanvasGradient) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}
function ridge(g: G, y: number, height: number, freq: number, seed: number, color: string | CanvasGradient, octaves = 4) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, 1000);
  for (let x = 0; x <= 1000; x += 5) g.lineTo(x, y - (fbm((x / 1000) * freq, 3.7, seed, octaves) - 0.5) * height);
  g.lineTo(1000, 1000);
  g.fill();
}

const dunes: Design = (g, c, _r, seed) => {
  g.fillStyle = vertical(g, [c[0], blend(c[0], c[1], 0.55), c[1]], 0, 640);
  g.fillRect(0, 0, 1000, 1000);
  disc(g, 660, 390, 190, vertical(g, [c[4], blend(c[4], c[1], 0.45)], 200, 580));
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const top = 470 + i * 88;
    const color = blend(t < 0.5 ? c[1] : c[2], t < 0.5 ? c[2] : c[3], t < 0.5 ? t * 2 : t * 2 - 1);
    ridge(g, top, 330 - i * 22, 1.5 + i * 0.25, seed + i * 9, vertical(g, [blend(color, c[4], 0.18), color], top - 120, top + 160), 2);
  }
};

const blot: Design = (g, c, _r, seed) => {
  fill(g, c[0]);
  const n = 460, layer = document.createElement("canvas");
  layer.width = layer.height = n;
  const lg = layer.getContext("2d")!, img = lg.createImageData(n, n);
  const ink = parseColor(c[1]), second = parseColor(c[2]);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = Math.abs(x / n - 0.5) * 2, v = y / n;
      const shape = 1 - Math.hypot(u * 1.25, (v - 0.47) * 2.1);
      const wisp = fbm(u * 5 + 2, v * 6, seed, 5) - 0.5;
      const a = shape * 0.85 + wisp * 1.75 - 0.16;
      const b = 0.75 - Math.hypot(u * 2.4, (v - 0.55) * 3) + (fbm(u * 7, v * 7, seed + 5) - 0.5) * 1.5;
      const col = b > 0.32 ? second : ink, i = (y * n + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2];
      img.data[i + 3] = Math.max(0, Math.min(1, a * 22)) * 255;
    }
  lg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = "high";
  g.drawImage(layer, 0, 0, 1000, 1000);
};

const pool: Design = (g, c, random, seed) => {
  fill(g, c[0]);
  g.lineCap = "round";
  // Ripples of light: a warped net.
  for (let k = 0; k < 2; k++) {
    g.strokeStyle = blend(c[0], c[1], 0.62 + k * 0.3);
    for (let i = -2; i < 17; i++)
      for (const flip of [0, 1]) {
        g.lineWidth = 11 - k * 7;
        g.beginPath();
        for (let t = 0; t <= 1000; t += 14) {
          const o = i * 66 + (fbm(t / 190, i * 0.9, seed + flip * 31, 2) - 0.5) * 230;
          flip ? g.lineTo(t, o + t * 0.12) : g.lineTo(o + t * 0.16, t);
        }
        g.stroke();
      }
  }
  // The far edge, a ladder, and one swimmer.
  g.fillStyle = c[1]; g.fillRect(0, 0, 1000, 210);
  g.fillStyle = blend(c[1], c[3], 0.25); g.fillRect(0, 196, 1000, 30);
  g.strokeStyle = c[3]; g.lineWidth = 15;
  for (const x of [770, 880]) { g.beginPath(); g.moveTo(x, 470); g.lineTo(x, 130); g.arc(x - 34, 130, 34, 0, Math.PI, true); g.stroke(); }
  g.lineWidth = 12;
  for (const y of [300, 380]) { g.beginPath(); g.moveTo(770, y); g.lineTo(880, y); g.stroke(); }
  g.save();
  g.translate(410, 610); g.rotate(-0.5 + random() * 0.2);
  g.fillStyle = blend(c[0], c[3], 0.6); g.beginPath(); g.ellipse(40, 66, 235, 44, 0, 0, TAU); g.fill();
  g.strokeStyle = c[2]; g.lineWidth = 46;
  const limb = (...p: number[]) => { g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(p[2], p[3], p[4], p[5]); g.stroke(); };
  limb(-20, 0, 90, -10, 200, -46); limb(-20, 6, 100, 30, 205, 40);
  g.lineWidth = 38; limb(-90, -12, -150, -120, -250, -110); limb(-90, 12, -140, 90, -60, 150);
  g.lineWidth = 86; limb(-90, 0, -50, 0, -10, 0);
  g.fillStyle = c[4]; g.fillRect(-40, -44, 62, 88);
  disc(g, -168, 0, 40, c[2]);
  g.restore();
};

const city: Design = (g, c, random) => {
  g.fillStyle = vertical(g, [c[0], c[3], c[2], c[1]], 0, 720);
  g.fillRect(0, 0, 1000, 1000);
  disc(g, 500, 560, 150, c[1]);
  for (let layer = 0; layer < 3; layer++) {
    const color = blend(blend(c[3], c[2], 0.35), c[0], [0.25, 0.62, 1][layer]);
    let x = -20;
    while (x < 1000) {
      const w = 52 + random() * 78;
      const middle = Math.abs(x + w / 2 - 500) / 500;
      const h = (90 + random() * 190) * (0.45 + middle) + layer * 26;
      const y = 700 - h + layer * 32;
      g.fillStyle = color; g.fillRect(x, y, w + 1, 400);
      if (layer)
        for (let wy = y + 16; wy < 745; wy += 20)
          for (let wx = x + 9; wx < x + w - 12; wx += 17)
            if (random() < 0.3) { g.fillStyle = random() < 0.75 ? c[1] : c[4]; g.fillRect(wx, wy, 8, 10); }
      x += w;
    }
  }
  // The road, and the trails the traffic leaves.
  g.fillStyle = c[0]; g.fillRect(0, 728, 1000, 272);
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1, spread = 40 + random() * 780;
    g.strokeStyle = side > 0 ? c[2] : c[4]; g.globalAlpha = 0.25 + random() * 0.65; g.lineWidth = 1.5 + random() * 5;
    g.beginPath(); g.moveTo(500 + side * 4, 730); g.quadraticCurveTo(500 + side * spread * 0.22, 800, 500 + side * spread, 1010); g.stroke();
  }
  g.globalAlpha = 1;
};

const leaves: Design = (g, c, random) => {
  fill(g, c[0]);
  const blocks = [[0, 0, 520, 440], [520, 0, 480, 640], [0, 440, 380, 560], [380, 640, 620, 360]];
  blocks.forEach((b, i) => {
    g.fillStyle = i % 2 ? c[(i % 4) + 1] : blend(c[0], c[(i % 4) + 1], i ? 0.9 : 0);
    g.fillRect(b[0], b[1], b[2], b[3]);
    const ink = [c[1], c[0], c[4], c[0]][i];
    g.save();
    g.beginPath(); g.rect(b[0], b[1], b[2], b[3]); g.clip();
    g.translate(b[0] + b[2] / 2, b[1] + b[3] * 0.92);
    g.rotate((random() - 0.5) * 0.5);
    const h = b[3] * 0.84, lobes = 6 + Math.floor(random() * 3);
    g.fillStyle = g.strokeStyle = ink; g.lineWidth = 20; g.lineCap = "round";
    g.beginPath(); g.moveTo(0, 10); g.quadraticCurveTo(22, -h / 2, 0, -h); g.stroke();
    for (let l = 0; l < lobes; l++)
      for (const s of [-1, 1]) {
        const t = (l + 0.6) / lobes, len = Math.sin(t * Math.PI * 0.82 + 0.4) * b[2] * 0.4;
        g.save(); g.translate(8, -t * h); g.rotate(s * (0.95 - t * 0.5));
        g.beginPath(); g.ellipse(0, -len / 2, 27 + random() * 9, len / 2 + 12, 0, 0, TAU); g.fill(); g.restore();
      }
    g.restore();
  });
};

const blocks: Design = (g, c, random) => {
  fill(g, c[0]);
  const n = 4, s = 250;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (y === 0 && x < 3) continue; // left clear for the title
      const pick = () => c[1 + Math.floor(random() * 4)];
      g.save(); g.translate(x * s + s / 2, y * s + s / 2); g.rotate(Math.floor(random() * 4) * Math.PI / 2);
      g.fillStyle = random() < 0.45 ? c[0] : pick(); g.fillRect(-s / 2, -s / 2, s + 1, s + 1);
      g.fillStyle = pick();
      const kind = random();
      g.beginPath();
      if (kind < 0.4) { g.moveTo(-s / 2, -s / 2); g.arc(-s / 2, -s / 2, s, 0, Math.PI / 2); g.fill(); }
      else if (kind < 0.62) { g.arc(0, -s / 2, s / 2, 0, Math.PI); g.fill(); g.beginPath(); g.fillStyle = pick(); g.arc(0, 0, s / 2, 0, Math.PI); g.fill(); }
      else if (kind < 0.82) { for (let i = 0; i < 5; i++) g.fillRect(-s / 2, -s / 2 + i * 50, s, 25); }
      else { g.arc(0, 0, s * 0.4, 0, TAU); g.fill(); g.beginPath(); g.fillStyle = c[0]; g.arc(0, 0, s * 0.16, 0, TAU); g.fill(); }
      g.restore();
    }
};

const halftone: Design = (g, c, _r, seed) => {
  fill(g, c[0]);
  disc(g, 560, 470, 372, c[2]);
  g.save(); g.translate(500, 500); g.rotate(0.35);
  g.fillStyle = c[1];
  g.beginPath();
  const step = 17;
  for (let y = -720; y < 720; y += step)
    for (let x = -720; x < 720; x += step) {
      const wx = x * Math.cos(0.35) - y * Math.sin(0.35) + 500, wy = x * Math.sin(0.35) + y * Math.cos(0.35) + 500;
      const d = Math.hypot(wx - 500, wy - 500) / 350;
      let v = 0;
      if (d < 1) {
        const lit = ((wx - 500) * -0.62 + (wy - 500) * -0.5) / 350 + Math.sqrt(1 - d * d) * 0.6;
        v = lit * (0.55 + fbm(wx / 120, wy / 120, seed) * 0.95);
      }
      const r = Math.sqrt(Math.max(0, Math.min(1, v))) * step * 0.66;
      if (r > 0.9) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
    }
  g.fill();
  g.restore();
};

const waves: Design = (g, c) => {
  fill(g, c[4]);
  disc(g, 690, 300, 165, c[2]);
  const r = 104;
  for (let row = 0; row < 13; row++) {
    const y = 455 + row * 50;
    for (let col = -1; col < 6; col++) {
      const x = col * r * 2 + (row % 2) * r;
      for (let k = 0; k < 5; k++) disc(g, x, y + r, r * (1 - k * 0.2), k % 2 ? c[1] : row % 3 === 1 ? c[3] : c[0]);
    }
  }
  // A small boat.
  g.fillStyle = c[2]; g.beginPath(); g.moveTo(205, 455); g.quadraticCurveTo(320, 540, 445, 450); g.fill();
  g.fillStyle = c[0]; g.beginPath(); g.moveTo(318, 440); g.lineTo(318, 215); g.quadraticCurveTo(430, 330, 418, 440); g.fill();
  g.fillStyle = c[3]; g.beginPath(); g.moveTo(302, 440); g.lineTo(302, 265); g.lineTo(226, 440); g.fill();
};

const warp: Design = (g, c) => {
  fill(g, c[0]);
  g.fillStyle = c[1];
  const n = 27, bulge = (x: number, y: number) => {
    const dx = x - 560, dy = y - 560, d = Math.hypot(dx, dy) / 400;
    const k = d < 1 ? 1 + 0.95 * (1 - d * d) ** 1.4 : 1;
    return [560 + dx * k, 560 + dy * k + Math.sin(x / 110) * 16];
  };
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * 1100 - 50, w = 21;
    g.fillStyle = i === 14 || i === 15 ? c[2] : c[1];
    g.beginPath();
    for (let y = -40; y <= 1040; y += 14) { const p = bulge(x0, y); g.lineTo(p[0], p[1]); }
    for (let y = 1040; y >= -40; y -= 14) { const p = bulge(x0 + w, y); g.lineTo(p[0], p[1]); }
    g.fill();
  }
  g.fillStyle = c[0]; g.fillRect(0, 0, 1000, 190);
};

const forest: Design = (g, c, random) => {
  g.fillStyle = vertical(g, [blend(c[0], c[4], 0.5), c[0]], 0, 800); g.fillRect(0, 0, 1000, 1000);
  disc(g, 300, 330, 92, c[4]);
  for (let layer = 0; layer < 5; layer++) {
    const t = layer / 4, base = 520 + layer * 112;
    const color = t < 0.5 ? blend(c[0], c[2], 0.3 + t) : blend(c[2], c[3], t * 2 - 1);
    const trees = 26 - layer * 4;
    ridge(g, base + 40, 90, 2, 40 + layer, color, 2);
    g.fillStyle = color;
    for (let i = 0; i < trees; i++) {
      const x = ((i + random()) / trees) * 1060 - 30, h = (120 + random() * 130) * (0.75 + layer * 0.32), w = h * 0.2;
      g.beginPath(); g.moveTo(x, base - h + 60);
      const tiers = 9;
      for (const s of [1, -1])
        for (let k = 0; k <= tiers; k++) {
          const q = s > 0 ? k / tiers : 1 - k / tiers, yy = base - h + 60 + q * h;
          g.lineTo(x + s * w * q * (0.85 + random() * 0.5), yy);
          g.lineTo(x + s * w * q * 0.55, yy - h * 0.012);
        }
      g.fill();
    }
    if (layer < 4) {
      const y = base + 90, mist = g.createLinearGradient(0, y - 130, 0, y + 30), rgb = parseColor(c[0]).join(",");
      mist.addColorStop(0, `rgba(${rgb},0)`); mist.addColorStop(1, `rgba(${rgb},${0.55 - layer * 0.1})`);
      g.fillStyle = mist; g.fillRect(0, y - 130, 1000, 160);
    }
  }
};

const marble: Design = (g, c, _r, seed) => {
  const n = 420, layer = document.createElement("canvas");
  layer.width = layer.height = n;
  const lg = layer.getContext("2d")!, img = lg.createImageData(n, n);
  const inks = [c[0], c[1], c[2], c[0], c[3], c[4], c[1]].map(parseColor);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x / n) * 2.4, v = (y / n) * 2.4;
      const a = fbm(u, v, seed, 3), b = fbm(u + 5, v + 2, seed + 3, 3);
      const f = fbm(u + a * 3.4, v + b * 3.4, seed + 7, 3);
      const p = ((f * 15 + a * 3) % inks.length + inks.length) % inks.length;
      const i0 = Math.floor(p), t = Math.min(1, (p - i0) * 9), i = (y * n + x) * 4;
      const from = inks[(i0 + inks.length - 1) % inks.length], to = inks[i0];
      for (let k = 0; k < 3; k++) img.data[i + k] = from[k] + (to[k] - from[k]) * t;
      img.data[i + 3] = 255;
    }
  lg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = "high";
  g.drawImage(layer, 0, 0, 1000, 1000);
};

const letter: Design = (g, c) => {
  fill(g, c[0]);
  // One huge form, cropped by the sleeve: a bolt built from slabs.
  g.save(); g.translate(500, 540); g.rotate(-0.2);
  for (let i = 5; i >= 0; i--) {
    g.fillStyle = i ? blend(c[3], c[0], i / 7) : c[1];
    g.beginPath();
    const o = i * 34;
    [[-60, -620], [330, -620], [70, -90], [360, -90], [-210, 640], [-40, 60], [-330, 60]].forEach(([x, y], k) =>
      k ? g.lineTo(x + o, y + o) : g.moveTo(x + o, y + o));
    g.fill();
  }
  g.restore();
};

const room: Design = (g, c) => {
  fill(g, c[1]);
  g.fillStyle = c[0]; g.fillRect(0, 720, 1000, 280);
  g.fillStyle = blend(c[1], c[3], 0.35); g.fillRect(0, 706, 1000, 22);
  // Window, with an evening outside.
  g.fillStyle = c[4]; g.fillRect(520, 150, 350, 430);
  g.fillStyle = vertical(g, [c[2], c[0]], 170, 560); g.fillRect(540, 170, 310, 390);
  disc(g, 730, 420, 62, c[4]);
  g.fillStyle = blend(c[1], c[3], 0.6); g.beginPath(); g.moveTo(540, 560); g.quadraticCurveTo(640, 420, 750, 500); g.quadraticCurveTo(810, 450, 850, 480); g.lineTo(850, 560); g.fill();
  g.fillStyle = c[4]; g.fillRect(686, 170, 16, 390); g.fillRect(540, 350, 310, 14);
  // Its light across the floor.
  g.globalAlpha = 0.6; g.fillStyle = blend(c[2], c[4], 0.5);
  g.beginPath(); g.moveTo(420, 1000); g.lineTo(545, 728); g.lineTo(690, 728); g.lineTo(610, 1000); g.fill();
  g.beginPath(); g.moveTo(650, 1000); g.lineTo(715, 728); g.lineTo(860, 728); g.lineTo(845, 1000); g.fill(); g.globalAlpha = 1;
  // An armchair and a plant.
  g.fillStyle = c[3];
  g.beginPath(); g.roundRect(90, 440, 300, 330, [130, 130, 20, 20]); g.fill();
  g.fillStyle = blend(c[3], c[2], 0.35);
  g.beginPath(); g.roundRect(60, 640, 90, 190, 40); g.fill(); g.beginPath(); g.roundRect(330, 640, 90, 190, 40); g.fill();
  g.beginPath(); g.roundRect(130, 690, 220, 120, 26); g.fill();
  g.fillStyle = c[3]; g.fillRect(95, 825, 20, 60); g.fillRect(365, 825, 20, 60);
  g.strokeStyle = blend(c[1], c[3], 0.75); g.lineWidth = 22; g.lineCap = "round";
  for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(935, 760); g.quadraticCurveTo(935 + i * 14, 560, 935 + i * 52, 500 + Math.abs(i) * 44); g.stroke(); }
  g.fillStyle = c[2]; g.beginPath(); g.moveTo(870, 750); g.lineTo(1000, 750); g.lineTo(982, 890); g.lineTo(888, 890); g.fill();
};

const startrails: Design = (g, c, random, seed) => {
  g.fillStyle = vertical(g, [c[0], blend(c[0], c[3], 0.8), c[3], blend(c[3], c[1], 0.6)], 0, 860); g.fillRect(0, 0, 1000, 1000);
  g.lineCap = "round";
  for (let i = 0; i < 170; i++) {
    const r = 14 + i * 6.3 + random() * 5, start = random() * TAU, len = 0.35 + random() * 0.75;
    g.strokeStyle = random() < 0.25 ? c[2] : random() < 0.4 ? c[1] : c[4];
    g.globalAlpha = 0.25 + random() * 0.7; g.lineWidth = 1 + random() * 3.2;
    g.beginPath(); g.arc(420, 400, r, start, start + len); g.stroke();
  }
  g.globalAlpha = 1;
  ridge(g, 850, 210, 2.5, seed, blend(c[0], c[3], 0.35)); ridge(g, 910, 100, 2, seed + 4, blend(c[0], "#000000", 0.35), 3);
  // One lit cabin.
  g.fillStyle = blend(c[0], "#000000", 0.5);
  g.beginPath(); g.moveTo(640, 900); g.lineTo(640, 820); g.lineTo(700, 772); g.lineTo(760, 820); g.lineTo(760, 900); g.fill();
  g.fillStyle = c[2]; g.fillRect(662, 832, 28, 30); g.fillRect(708, 832, 28, 30);
};

const bloom: Design = (g, c, random) => {
  fill(g, c[0]);
  const flower = (x: number, y: number, r: number, petals: number, colors: string[]) => {
    colors.forEach((color, ring) => {
      const rr = r * (1 - ring * 0.24);
      for (let i = 0; i < petals; i++) {
        g.save(); g.translate(x, y); g.rotate(((i + ring * 0.5) / petals) * TAU);
        const grad = g.createLinearGradient(0, 0, 0, -rr);
        grad.addColorStop(0, blend(color, c[0], 0.55)); grad.addColorStop(0.75, color); grad.addColorStop(1, blend(color, "#ffffff", 0.18));
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-rr * 0.48, -rr * 0.45, -rr * 0.3, -rr * 1.02, 0, -rr); g.bezierCurveTo(rr * 0.3, -rr * 1.02, rr * 0.48, -rr * 0.45, 0, 0); g.fill();
        g.restore();
      }
    });
    disc(g, x, y, r * 0.13, c[4]);
    for (let i = 0; i < 26; i++) { const a = random() * TAU, d = r * (0.1 + random() * 0.14); disc(g, x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.016, c[1]); }
  };
  g.strokeStyle = c[3]; g.lineWidth = 26; g.lineCap = "round";
  for (const [x0, y0, x1] of [[560, 540, 470], [215, 800, 330], [850, 860, 700]]) { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0, 900, x1, 1040); g.stroke(); }
  flower(560, 530, 385, 9, [c[1], c[2], c[3]]);
  flower(205, 800, 200, 7, [c[2], c[1]]);
  flower(850, 850, 165, 8, [c[3], c[2]]);
};

/** The pattern noise uses the seed so that two albums with one design still differ. */
export const designs: Record<string, Design> = {
  dunes, blot, pool, city, leaves, blocks, halftone, waves, warp, forest, marble, letter, room, startrails, bloom,
};

export const titleSpots: Record<string, TitleSpot> = {
  dunes: { y: 175, artistY: 235, align: "left", size: 124, color: 3 },
  blot: { y: 945, artistY: 82, align: "center", size: 130, color: 4 },
  pool: { y: 132, artistY: 178, align: "left", size: 92, color: 3, width: 640 },
  city: { y: 150, artistY: 208, align: "left", size: 128, color: 4 },
  leaves: { y: 120, artistY: 960, align: "left", size: 104, color: 4, artistColor: 4 },
  blocks: { y: 140, artistY: 205, align: "left", size: 116, color: 4, width: 660 },
  halftone: { y: 945, artistY: 78, align: "center", size: 112, color: 4 },
  waves: { y: 120, artistY: 175, align: "left", size: 118, color: 0 },
  warp: { y: 112, artistY: 162, align: "left", size: 86, color: 1 },
  forest: { y: 132, artistY: 190, align: "left", size: 98, color: 3 },
  marble: { y: 500, artistY: 580, align: "center", size: 120, color: 4 },
  letter: { y: 905, artistY: 955, align: "left", size: 170, color: 2 },
  room: { y: 98, artistY: 960, align: "left", size: 98, color: 4, artistColor: 3 },
  startrails: { y: 125, artistY: 180, align: "center", size: 100, color: 4 },
  bloom: { y: 118, artistY: 965, align: "left", size: 122, color: 4 },
};

/** Text shrunk to fit a width. Returns the size used. */
export function type(g: G, text: string, font: string, size: number, x: number, y: number, width: number, align: CanvasTextAlign = "left") {
  g.font = `${size}px ${face(font)}`;
  const w = g.measureText(text).width;
  if (w > width) size *= width / w;
  g.font = `${size}px ${face(font)}`;
  g.textAlign = align;
  g.fillText(text, x, y);
  return size;
}

