/**
 * Ottoline Reeve, the music librarian, who stands by the crate while you look for an album. The clerk only speaks up once you
 * pull one out. critique/cast.py describes her. No DOM in here, so it is easy to test.
 */
export const NAME = "Ottoline Reeve", JOB = "music librarian";

const ARRIVED = [
  "Name one you love. I'll find its cousin.",
  "It's all related. It's only a question of which drawer.",
  "Looking for one thing? You'll leave with four.",
];
const FOUND = [
  "Oh, that one belongs in two drawers.",
  "Keep flipping. See also: the one behind it.",
  "Lovely. That reminds me of… no, you go on.",
  "Nobody files these the same way twice.",
];
const NOTHING = [
  "Not in my drawers. Try the band's name?",
  "No card for that. Fewer words, perhaps.",
];

/** @param found how many albums turned up, or null when nobody asked for anything yet */
export function remark(found, { before = "", random = Math.random } = {}) {
  const lines = (found === null ? ARRIVED : found ? FOUND : NOTHING).filter((line) => line !== before);
  return lines[Math.floor(random() * lines.length)];
}
