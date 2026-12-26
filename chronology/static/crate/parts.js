export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** el("p.note", { hidden: true }, "text", child) */
export function el(name, props = {}, ...children) {
  const [tag, ...classes] = name.split(".");
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(" ");
  for (const [key, value] of Object.entries(props)) {
    if (key in node && !key.startsWith("aria")) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

/** The front of a sleeve. The drawn cover shows at once, and the scan covers it if there is one. */
export function frontOf(record) {
  const face = el("span.crate-face", {}, el("img", { src: record.front, alt: "", draggable: false }));
  if (record.front_scan) layOver(face, record.front_scan);
  return face;
}

export function layOver(face, address) {
  const image = el("img.crate-scan", { alt: "", draggable: false });
  image.onload = () => image.classList.add("is-in");
  image.onerror = () => image.remove();
  image.src = address;
  face.append(image);
}

/** Resolves when the animation is over, also when the page is in the background or it was cancelled. */
export function move(node, frames, options) {
  if (calm()) options = { ...options, duration: 1 };
  const animation = node.animate(frames, { fill: "both", ...options });
  return Promise.race([
    animation.finished.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, (options.duration ?? 0) + (options.delay ?? 0) + 200)),
  ]).then(() => animation);
}

/** How far a sleeve leans in its stack. Always the same for the same album. */
export function lean(id) {
  let hash = 7;
  for (const character of String(id)) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return (hash % 1000) / 500 - 1;
}
