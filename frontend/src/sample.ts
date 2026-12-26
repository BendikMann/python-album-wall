import type { Album, Side, Wall } from "./data";
import { hash, rng } from "./noise";

/** An invented record collection, so the wall can be tried without any accounts or scans. */

type Row = [
  year: number, added: string, title: string, artist: string,
  design: string, font: string, colors: string, discs?: number, gatefold?: boolean, vinyl?: string,
];

// Within a year the newest addition comes first. Colors: ground, then four inks.
const rows: Row[] = [
  [2012, "2024-03-02", "Low Country Radio", "The Pale Orchards", "dunes", "Abril", "#e9b872 #c4552d #7d2e2a #2c1f2e #f7e6c4", 2, true, "#c4552d"],
  [2012, "2021-08-19", "Ferrous", "Ironmonger", "blot", "Fraktur", "#0f0e10 #d8d2c4 #8f1d1d #3b3536 #ece6d8"],
  [2013, "2022-01-11", "Swimming Lessons", "Clara Voss", "pool", "Bowlby", "#35b3c4 #f4efe2 #f06a4d #0f5f7a #ffd45c", 1, false, "#35b3c4"],
  [2014, "2025-06-30", "Night Bus to Tarn", "Orrin Vale", "city", "Barlow", "#141a3a #f2a65a #e4572e #2c3570 #f6e7cb", 1, true],
  [2014, "2023-04-08", "Paper Lungs", "Hollis & Wren", "leaves", "Serif", "#f1e4cd #e2603f #2f6f62 #1e2c4c #eeb33d"],
  [2014, "2020-11-23", "Third Rail Gospel", "Deacon Bright", "blocks", "Anton", "#e8dfc9 #1f4fa3 #111317 #e2402b #f3c33c"],
  [2015, "2021-02-14", "Moon Over Mercer", "Lottie Abara Quartet", "halftone", "Limelight", "#1a1626 #efe3c2 #e77c4f #5a3f7a #f2c56b"],
  [2016, "2024-10-05", "Tidal", "Kestrel Kestrel", "waves", "Syne", "#0e3b4a #e9dcc0 #e0563a #1f7a83 #f3b64a", 2, true, "#1f7a83"],
  [2016, "2022-07-17", "Soft Machinery", "Unit Nine", "warp", "Rubik", "#f3eee2 #14120f #ff5a36 #8a8578 #ffffff"],
  [2017, "2023-12-01", "The Long Winter Room", "Ansel Rue", "forest", "Serif", "#c9d3d1 #7f9896 #3d5655 #16201f #f4f1e6"],
  [2018, "2026-02-21", "Marmalade Sky Club", "Fig & The Honeys", "marble", "Monoton", "#f28f3b #c8553d #f7d08a #588b8b #fff5e1", 2, true, "#f28f3b"],
  [2018, "2024-05-09", "Common Birds", "Ida Thorne", "leaves", "Caveat", "#23395b #f2e8cf #d1495b #edae49 #66a182"],
  [2018, "2022-09-30", "Voltage", "SABLE", "letter", "Anton", "#e63322 #f6efe0 #1a1413 #f1b51c #ffffff"],
  [2018, "2020-12-12", "Quiet Engines", "Marrow Coast", "room", "Barlow", "#d9b99b #5c7a6b #e8a04a #3a2d28 #f7ecd9"],
  [2019, "2021-05-27", "Everything North", "Skerry", "startrails", "Syne", "#0a1530 #cfe0ea #f0b46a #27406e #f6f1e3", 1, true],
  [2020, "2025-01-15", "Kitchen Dances", "Mabel Oyelaran", "blocks", "Bowlby", "#f6d8cf #d63f5c #26547c #f2b134 #1b1a2e"],
  [2020, "2021-03-03", "Isolation Hymns", "Brother Fen", "halftone", "Fraktur", "#d8d0bf #15130f #a5381f #6d6657 #f1ebdc"],
  [2021, "2023-08-22", "Glasshouse", "Vera Lindqvist", "room", "Abril", "#8fb7a8 #e4633a #f3d9a4 #203a37 #fbf3e2", 1, true],
  [2022, "2026-04-12", "Desert Telephone", "Los Faros", "dunes", "Monoton", "#f3a0a0 #e0567a #7a2f63 #2b1a45 #ffe7b8", 2, true, "#e0567a"],
  [2022, "2024-01-06", "Analog Weather", "Pilot Light", "warp", "Syne", "#ecb61e #1d1b19 #e84a27 #7a5b10 #fff7de"],
  [2022, "2022-12-31", "Harbour Lights", "The Pale Orchards", "city", "Limelight", "#26190f #f0b56a #c96a34 #5c3a21 #fbe9c8"],
  [2023, "2025-09-14", "Ghost Orchid", "Noor Halden", "bloom", "Serif", "#12241f #f0c7c2 #d65a6f #3b6b57 #f5eee0", 1, true, "#f0c7c2"],
  [2023, "2024-02-28", "Big Slow River", "Amos Tull", "waves", "Rokkitt", "#e7d8b5 #3a4f41 #b5492a #7f8f6a #2a2119"],
  [2024, "2026-07-03", "Red Clay, Blue Smoke", "June Attaway", "marble", "Abril", "#a63a24 #274b7a #e9d2ac #5b1f1a #fbf1dc", 2, true, "#a63a24"],
  [2024, "2025-11-20", "Small Hours", "Teo Marchetti Trio", "blocks", "Barlow", "#101f3c #eadfca #d9822b #39639b #f5efe0"],
  [2024, "2025-03-18", "Bloom / Decay", "Hexwife", "blot", "Rubik", "#efe6d6 #20222b #c2314a #b9ad98 #20222b"],
  [2025, "2026-08-16", "Halogen", "Mina Sato", "letter", "Syne", "#f4f0e6 #ff4d2e #1c1c1c #ffb8a6 #1c1c1c"],
  [2025, "2025-12-02", "Songs for a Leaving Train", "Hollis & Wren", "forest", "Caveat", "#f0c9a0 #c98a6b #6b4a52 #241a2a #fff2dc"],
  [2026, "2026-12-10", "Constellation Motel", "Orrin Vale", "startrails", "Limelight", "#2a0f3a #ff9d5c #ffd9a0 #7a2a6a #fff0d6", 2, true, "#7a2a6a"],
  [2026, "2026-06-01", "Bright Animals", "Clara Voss", "bloom", "Bowlby", "#ffcf4a #e8432e #2456a6 #f28ab2 #1d1a2b"],
  [2026, "2026-02-08", "Undertow", "Skerry", "pool", "Anton", "#1a3f6b #e6ecec #f2c14e #0c2442 #f7f3e8"],
];

const words = `Slow Return|Copper Wire|The Ferryman|Left at the Lights|Hundred Acre|Windowsill|Half a Mile|Cinder|
Salt on the Road|Borrowed Coat|Evergreen Avenue|Static|Mother Tongue|Weathervane|Kindling|Last Orders|Blue Hour|
Two Rooms|Telegraph Hill|Hymn for the Night Shift|Loose Change|Undercurrent|Paper Boats|Honey, Not Tonight|
Seventh Street|Satellite|Drift|Old Friend|Wildfire Season|Before the Rain|Lanterns|Marigold|Overpass|Tin Roof|
Good Bones|Magnolia|The Quiet Part|Signal Fire|Homeward|Ribbon|Afterglow|Ashes, Ashes|Postcard|Longshore|
Heavy Water|Ordinary Saints|Sleepwalker|North of Here`.replace(/\n/g, "").split("|");

function sides(seed: number, disc: number): Side[] {
  const random = rng(seed);
  const start = Math.floor(random() * words.length);
  let n = disc * 10;
  return [0, 1].map((s) => {
    const name = "ABCD"[disc * 2 + s];
    const count = 4 + Math.floor(random() * 2);
    return {
      name,
      tracks: Array.from({ length: count }, (_, i) => ({
        position: `${name}${i + 1}`,
        title: words[(start + n++ * 7) % words.length],
        seconds: 150 + Math.floor(random() * 190),
      })),
    };
  });
}

export function sampleWall(): Wall {
  const stacks = new Map<number, Album[]>();
  rows.forEach((row, index) => {
    const [year, added, title, artist, design, font, list, discs = 1, gatefold = false, vinyl] = row;
    const colors = list.split(" ");
    const album: Album = {
      id: index + 1, title, artist, year, released: `${year}`, added_at: `${added}T12:00:00Z`, gatefold,
      discs: Array.from({ length: discs }, (_, d) => ({
        number: d + 1, sides: sides(hash(title), d), sleeve: null,
      })),
      art: { front: null, back: null, inside_left: null, inside_right: null },
      palette: { background: colors[0], ink: colors[4], accent: colors[2] },
      complete: true,
      paint: { design, font, colors, vinyl },
    };
    stacks.set(year, [...(stacks.get(year) ?? []), album]);
  });
  return {
    version: 1,
    owner: { username: "Sample", is_you: false },
    setting: null,
    stacks: [...stacks].map(([year, albums]) => ({ id: String(year), year, albums })),
    unplaced: 0,
  };
}
