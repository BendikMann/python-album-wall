/** Notes, reviews and letters as the server sends them. documentation/critique.md describes them. */

export type Kind = "note" | "review" | "letter";
export interface Look { paper: string; pen: string; hand: string }
export interface Spot { x: number; y: number; turn: number }
export interface Stroke { pen: string; size: number; /** x and y in turn, from 0 to 1000. */ line: number[] }
export interface Paper {
  id: number;
  kind: Kind;
  album: number | null;
  /** The page a note is stuck to, if it isn't on an album. */
  on: number | null;
  by: { name: string; is_you: boolean; /** What a made-up critic does for a living. Null for real people. */ house: string | null };
  title: string;
  text: string;
  look: Look;
  doodle: Stroke[];
  /** Its middle, from the middle of what it is on, in parts of that. y goes up. */
  spot: Spot;
  written_at: string;
  opened: boolean;
  pinned: boolean;
  yours_to_move: boolean;
}
/** A review that someone else keeps in their own copy of the album. */
export interface Elsewhere { id: number; username: string; album: number; title: string; text: string; look: Look; written_at: string }
/** One of the made-up people who review, and stand in the room. */
export interface Critic { key: string; name: string; job: string; /** The question they ask of every record. */ asks: string }
export interface Critique {
  username: string;
  can_write: boolean;
  critics: Critic[];
  papers: Paper[];
  mail: { letters: Paper[]; count: number };
  bin: Paper[];
  /** By release group. */
  elsewhere: Record<string, Elsewhere[]>;
}
export interface Draft { kind: Kind; text: string; title?: string; look: Look; doodle: Stroke[]; album?: number; on?: number; spot?: Spot }

async function ask<T>(address: string, method = "GET", body?: unknown): Promise<T> {
  const token = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1] ?? "";
  const response = await fetch(address, {
    method,
    headers: { Accept: "application/json", ...(method === "GET" ? {} : { "Content-Type": "application/json", "X-CSRFToken": token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (!response?.ok || !answer) throw new Error(answer?.error ?? "That didn't go through. Please try again.");
  return answer;
}

const wall = (username: string) => `/api/walls/${encodeURIComponent(username)}`;
export const load = (username: string) => ask<Critique>(`${wall(username)}/critique/`);
export const send = (username: string, draft: Draft) => ask<{ paper: Paper; answers: Paper[] }>(`${wall(username)}/papers/`, "POST", draft);
export const change = (id: number, what: { spot: Spot } | { binned: boolean } | { pinned: boolean } | { opened: true }) => ask<Paper>(`/api/papers/${id}/`, "PATCH", what);
export const takeOut = (username: string) => ask<{ gone: number }>(`${wall(username)}/bin/`, "DELETE");
