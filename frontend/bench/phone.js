/*
 * Runs in the page before anything else, and makes the browser behave like a phone that can be measured.
 *
 * Frames come from a steady 60 Hz clock kept here, because a browser without a screen has no reliable one. The page's
 * own code runs unchanged on it. While frames are timed, nothing is painted (every draw is cut down to one pixel):
 * a computer without a graphics card paints so slowly that nothing else could be seen. How long the phone would
 * take to paint is measured on its own, with frames drawn one at a time.
 */
(() => {
  const STEP = 1000 / 60;
  const phone = (window.phone = { frames: [], paint: false, uploaded: 0, uploadTime: 0, bytes: 0, peak: 0, calls: 0, drew: false, vsync: 0, STEP });

  // ---- The clock ---------------------------------------------------------------------------
  const start = performance.now(), channel = new MessageChannel();
  let waiting = new Map(), id = 0, next = 1, hold = false;
  window.requestAnimationFrame = (f) => { waiting.set(++id, f); return id; };
  window.cancelAnimationFrame = (n) => waiting.delete(n);
  channel.port1.onmessage = () => {
    const now = performance.now();
    if (!hold && now >= start + next * STEP) {
      // Like on a real screen, moments that were missed are gone.
      const at = Math.floor((now - start) / STEP), due = waiting;
      waiting = new Map();
      phone.drew = false;
      for (const f of due.values()) { try { f(start + at * STEP); } catch (e) { setTimeout(() => { throw e; }); } }
      const end = performance.now();
      phone.frames.push({ at, shown: Math.floor((end - start) / STEP) + 1, work: end - now, drew: phone.drew, uploaded: phone.uploaded });
      phone.uploaded = 0;
      next = Math.floor((end - start) / STEP) + 1;
      phone.vsync = at;
    }
    channel.port2.postMessage(0);
  };
  channel.port2.postMessage(0);
  /** Stops the clock, so that the test can step the wall by itself. */
  phone.hold = (on) => { hold = on; };
  phone.wait = (frames) => new Promise((done) => {
    const until = performance.now() + frames * STEP, look = () => (performance.now() >= until ? done() : setTimeout(look, 4));
    look();
  });

  // ---- The graphics chip -------------------------------------------------------------------
  const P = WebGL2RenderingContext.prototype, real = {};
  const wrap = (name, make) => { real[name] = P[name]; P[name] = make(P[name]); };
  let gl = null, screen = true;
  const pixel = new Uint8Array(4);
  phone.sync = () => { const fb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); real.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); real.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, fb); };

  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    const made = getContext.call(this, kind, options);
    if (kind === "webgl2" && made && !gl && this.isConnected) { gl = made; real.enable.call(gl, gl.SCISSOR_TEST); real.scissor.call(gl, 0, 0, 1, 1); }
    return made;
  };
  wrap("enable", (f) => function (what) { f.call(this, what); });
  wrap("disable", (f) => function (what) { if (what === this.SCISSOR_TEST && !phone.paint && this === gl) return; f.call(this, what); });
  wrap("scissor", (f) => function (...box) { if (!phone.paint && this === gl) return; f.apply(this, box); });
  phone.setPaint = (on) => { phone.paint = on; if (on) real.disable.call(gl, gl.SCISSOR_TEST); else { real.enable.call(gl, gl.SCISSOR_TEST); real.scissor.call(gl, 0, 0, 1, 1); } };
  wrap("bindFramebuffer", (f) => function (target, to) { if (target !== this.READ_FRAMEBUFFER) screen = !to; f.call(this, target, to); });
  for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"])
    wrap(name, (f) => function (...a) { phone.calls++; if (screen) phone.drew = true; f.apply(this, a); });

  // Without a graphics card the browser also copies the whole canvas to the page by itself, on the thread that is being
  // measured. A phone doesn't, so the canvas keeps its place but isn't shown.
  addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "canvas { visibility: hidden !important }" })));

  // Pictures sent to the chip: how much, and how long that took here, so that it isn't mistaken for painting.
  const timed = (count) => (f) => function (...a) {
    const bytes = count.call(this, a);
    phone.uploaded += bytes;
    if (!phone.paint || !bytes) return f.apply(this, a);
    phone.sync();
    const t = performance.now();
    f.apply(this, a);
    phone.sync();
    phone.uploadTime += performance.now() - t;
  };
  const size = (s) => (s ? (s.byteLength ?? (s.videoWidth ?? s.width ?? 0) * (s.videoHeight ?? s.height ?? 0) * 4) : 0);
  wrap("texImage2D", timed((a) => size(a[a.length - 1])));
  wrap("texSubImage2D", timed((a) => size(a[a.length - 1])));
  wrap("generateMipmap", timed(() => 0));

  // Memory, from the sizes that are asked for.
  const sizes = new Map(), bound = new Map();
  let unit = 0;
  const keep = (thing, bytes) => { if (!thing) return; phone.bytes += bytes - (sizes.get(thing) ?? 0); sizes.set(thing, bytes); phone.peak = Math.max(phone.peak, phone.bytes); };
  const forget = (thing) => { phone.bytes -= sizes.get(thing) ?? 0; sizes.delete(thing); };
  wrap("activeTexture", (f) => function (u) { unit = u; f.call(this, u); });
  wrap("bindTexture", (f) => function (target, t) { bound.set(`${unit} ${target}`, t); f.call(this, target, t); });
  const per = (gl, format) => ({ [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.R8]: 1, [gl.RG8]: 2, [gl.DEPTH_COMPONENT16]: 2 })[format] ?? 4;
  wrap("texStorage2D", (f) => function (target, levels, format, w, h) {
    keep(bound.get(`${unit} ${target}`), w * h * per(this, format) * (levels > 1 ? 4 / 3 : 1) * (target === this.TEXTURE_CUBE_MAP ? 6 : 1));
    f.call(this, target, levels, format, w, h);
  });
  let buffer = null;
  wrap("bindRenderbuffer", (f) => function (target, b) { buffer = b; f.call(this, target, b); });
  wrap("renderbufferStorage", (f) => function (t, format, w, h) { keep(buffer, w * h * 4); f.call(this, t, format, w, h); });
  wrap("renderbufferStorageMultisample", (f) => function (t, n, format, w, h) { keep(buffer, w * h * per(this, format) * Math.max(1, n)); f.call(this, t, n, format, w, h); });
  wrap("deleteTexture", (f) => function (t) { forget(t); f.call(this, t); });
  wrap("deleteRenderbuffer", (f) => function (b) { forget(b); f.call(this, b); });
})();
