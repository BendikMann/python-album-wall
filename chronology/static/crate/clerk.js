/** The person behind the counter, who has an opinion about everything you hang. No DOM in here, so it is easy to test. */

// Each one is about the record, the year or the wall. Never about who someone is.
const ANYTHING = [
  "Are you sure it's that great?",
  "Derivative. Seriously?",
  "This one? Out of all of them?",
  "Bold. Not good. But bold.",
  "I've sold that to people I don't speak to any more.",
  "Did you like it, or did a magazine like it?",
  "The cover's nice. That's all I'm going to say.",
  "Have you actually heard side two?",
  "Hm.",
  "I'm not laughing. This is just my face.",
  "And you'd say that out loud? To people?",
  "It's fine. It's a perfectly fine record. Is that what this wall is for?",
  "Somebody had to like it, I suppose.",
  "You flipped past better ones. I watched you.",
  "Sure. If we're counting the singles.",
  "My cousin likes that one. Think about that.",
  "People are going to see this, you know.",
  "The drummer deserved better.",
  "Is this a favorite, or is it just loud?",
  "I'd have gone with the first pressing of literally anything else.",
];

const YES = ["It's that great.", "Hang it.", "I said what I said.", "Yes. Forever."];
const NO = ["…put it back", "Fine. Back in the crate", "Let me think about it"];

const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;

/** What can be said about this record on this wall, the most specific first. */
function specifics(record, wall, today) {
  const stack = wall.stacks.find((s) => s.year === record.year)?.albums ?? [];
  const others = wall.stacks.flatMap((s) => s.albums).filter((a) => a.release_group !== record.release_group);
  const previous = stack[0];
  const { title, artist, year } = record;
  const lines = [];

  if (stack.some((a) => a.release_group === record.release_group)) {
    lines.push(
      `You took ${title} down for ${previous.title}. And now you're back. No, no. Come in.`,
      `${title}. Again. How was the rest of music?`,
    );
  } else if (previous) {
    lines.push(
      `So ${previous.title} meant nothing to you.`,
      `${previous.title} has been up there minding its own business, and you do this.`,
      `Better than ${previous.title}? In this economy?`,
    );
    if (stack.length > 2) lines.push(`That's number ${stack.length + 1} for ${year}. Do you even have a type?`);
  }

  const byArtist = others.filter((a) => same(a.artist, artist)).length;
  if (byArtist >= 2) lines.push(`${artist} again. That's ${byArtist + 1}. Blink twice if they're in the room.`);
  else if (byArtist === 1) lines.push(`More ${artist}. There are other bands. We have crates of them.`);

  const days = Math.floor((today - new Date(`${record.released}T00:00:00`)) / 864e5);
  const age = today.getFullYear() - year;
  // Without a known day, the first of January is only a guess.
  if (days >= 0 && days < 45 && !record.released.endsWith("-01-01")) {
    lines.push("It's been out for five minutes. Let it cool down.", "The ink on the sleeve is still wet.");
  } else if (age === 0) lines.push(`${year} isn't even over and you're calling it?`);
  if (days < 0) lines.push("It isn't out yet. Your favorite record is a rumor?");
  if (age >= 50) lines.push(`${year}. That record is old enough to complain about its knees.`);
  else if (age >= 25) lines.push(`${year}? They play that in dentists' waiting rooms now.`);

  const kinds = record.kinds ?? [];
  if (kinds.includes("compilation")) lines.push("A compilation. So your favorite album is a list.", "Greatest hits. Bravest choice.");
  if (kinds.includes("live")) lines.push("A live album. You weren't there, were you?");
  if (kinds.includes("soundtrack")) lines.push("A soundtrack. Did you like the record, or the popcorn?");
  if (kinds.includes("remix")) lines.push("The remixes. The actual record was too much, was it?");
  if (kinds.includes("ep")) lines.push("That's an EP. We're rounding up now?");
  if (same(title, artist)) lines.push("They ran out of ideas at the title. And you picked that one.");
  if (title.length > 60) lines.push("By the time you've read out the title, the record's over.");
  if (wall.stacks.length === 0) lines.push("Your first record. The one everybody will judge you by. And it's this?");
  return lines;
}

/**
 * @param recent remarks that were used lately, so the clerk doesn't repeat them
 * @returns {{ remark: string, yes: string | null, no: string }} `yes` is null when there is nothing to hang
 */
export function judge(record, wall, { recent = [], today = new Date(), random = Math.random } = {}) {
  const pick = (lines) => lines[Math.floor(random() * lines.length)];
  const front = wall.stacks.find((s) => s.year === record.year)?.albums[0];
  if (front?.release_group === record.release_group) {
    return { remark: "It's already up there. Right there. In front.", yes: null, no: "So it is. Put it back" };
  }
  const fresh = (lines) => lines.filter((line) => !recent.includes(line));
  const about = fresh(specifics(record, wall, today));
  const anything = fresh(ANYTHING);
  const remark = pick(about.length && (random() < 0.75 || !anything.length) ? about : anything.length ? anything : ANYTHING);
  return { remark, yes: pick(YES), no: pick(NO) };
}

export const HUNG = [
  "There. It's up. Happy?",
  "Straight enough. Don't touch it.",
  "It does look good up there. Don't tell anyone I said that.",
  "Well. Now everybody knows.",
];
export const TAKEN_BACK = [
  "I'm not saying I told you so.",
  "We'll never speak of it again.",
  "Growth. I respect that.",
];
