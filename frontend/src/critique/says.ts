/**
 * What the reviewers say when they turn up. critique/cast.py describes their voices. A line is about the moment, and never
 * claims to know something about the record or about who someone is.
 */
const pick = (from: string[]) => from[Math.floor(Math.random() * from.length)];

export const abel = ({ mine, count, sealed }: { mine: boolean; count: number; sealed: number }) => pick(
  !mine ? ["Do write. I find that a letter is quieter than a knock.", "I put mine under the door. The tray is more dignified.", "Please press lightly. One can hear a ballpoint from below."]
    : sealed ? ["I took these in for you. They arrived at ten past eight, as did the drums.", "I have not read them. I did hold one up to the lamp.", "Your post. I had meant to only leave it here, and then I stayed."]
      : count ? ["You have read them all. I heard you walk up and down.", "I read my own letters twice as well. The second time is quieter."]
        : ["Nothing today. I looked at noon, and again at four.", "No post. I could write to you myself, I suppose. I live downstairs."]);

export const gordon = (count: number) => pick(
  count > 1 ? [`${count} papers discarded. I have noted each of them.`, "Disposal carried out correctly. I would have looked over my shoulder first.", "Everything here had its chance. Most of it stalled."]
    : count ? ["One paper discarded. A minor fault. We need not discuss it.", "One. It went in cleanly. I put that on the form."]
      : ["Nothing in the bin. No faults observed.", "I will wait here. I have waited in worse places."]);

export const connie = (artist: string) => pick([
  "Good, the back. This is where they put the people who did the work.",
  "You're through to Connie. Who wrote these? I'll hold while you look.",
  "Read the small print. Somebody had to fight to get into it.",
  `${artist} got the front. Now find me everybody who didn't.`,
  "Everyone looks at the cover. Stay on the line.",
]);

export const roz = () => pick([
  "It's out! Somebody move the coffee table.",
  "Side one or side two, love? One of them has the dancing on it.",
  "Right. Who's getting up first?",
  "Hold it by the edges, love, like a stranger at a wedding.",
  "Go on, put it on. I'll watch the door.",
]);
