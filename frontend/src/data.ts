/** The wall data format. It is described in documentation/wall_api.md. */

export interface Picture {
  large: string;
  small: string;
  source: "scan" | "designed";
}
export interface Track {
  position: string;
  title: string;
  seconds: number | null;
}
export interface Side {
  name: string;
  tracks: Track[];
}
export interface Disc {
  number: number;
  sides: Side[];
  sleeve: Picture | null;
}
export interface Palette {
  background: string;
  ink: string;
  accent: string;
}
export interface Album {
  id: number;
  /** All editions of an album have the same one. The samples have none. */
  release_group?: string;
  title: string;
  artist: string;
  year: number;
  released: string;
  added_at: string;
  /** Only on your own wall, while the album can still be taken back. */
  undo_until?: string | null;
  gatefold: boolean;
  discs: Disc[];
  /** A picture that is null is painted in the browser instead, to match the rest. */
  art: {
    front: Picture | null;
    back: Picture | null;
    inside_left: Picture | null;
    inside_right: Picture | null;
  };
  palette: Palette;
  complete: boolean;
  /** Only on the sample albums: how to paint their cover. */
  paint?: Paint;
}
export interface Paint {
  design: string;
  font: string;
  colors: string[];
  vinyl?: string;
}
export interface Stack {
  id: string;
  year: number;
  /** The current favorite first, older ones behind it. */
  albums: Album[];
}
export interface Wall {
  version: number;
  owner: { username: string; is_you: boolean };
  /** The room the owner chose. Null, or a name this version doesn't know, means the default. */
  setting: string | null;
  stacks: Stack[];
  unplaced: number;
  /** How many letters hang beside the records. Missing on invented walls. */
  pinned_letters?: number;
}

/** Saves the owner's choice of room. */
export async function saveSetting(setting: string): Promise<boolean> {
  const token = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1] ?? "";
  const response = await fetch("/api/wall/", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-CSRFToken": token },
    body: JSON.stringify({ setting }),
  }).catch(() => null);
  return !!response?.ok;
}

/**
 * The page names its wall with <div id="wall" data-src="/api/walls/bendik/">.
 * Without an address the sample collection is shown.
 */
export async function loadWall(src: string | undefined): Promise<Wall> {
  if (!src) return (await import("./sample")).sampleWall();
  const response = await fetch(src, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`The wall could not be loaded (${response.status}).`);
  return response.json();
}
