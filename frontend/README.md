# The 3D wall

The wall people see: TypeScript and [Three.js](https://threejs.org), built with Vite.

```
npm install
npm run dev      # sample collection, reloads as you edit
npm run build    # type-checks, writes dist/, and copies it to chronology/static/wall/
```

The built files in `chronology/static/wall/` are committed, so running the site needs no Node. Build and
commit them after every change here.

`index.html` shows the sample collection. To show a real wall, give the page its address:

```html
<main id="wall" data-src="/api/walls/bendik/">
```

| File | Has |
| --- | --- |
| `main.ts`, `page.ts` | The controls, and the rest of the page |
| `data.ts` | The wall data format and requests |
| `wall.ts` | The camera, stacks, taking albums down, and the display tour |
| `sleeve.ts` | One album: cover, gatefold, paper sleeves and records |
| `rooms.ts` | The settings: cabin, loft and lounge |
| `scenery.ts` | The rest of the room, seen on stepping back: floor, record player, speakers, jukebox |
| `surfaces.ts` | Wood, brick and tiles, and joining many shapes into few |
| `neon.ts` | Glass tube numbers, and the light on the wall |
| `light.ts` | How light falls in each setting |
| `postcards.ts` | The postcards from other walls |
| `critique/` | Notes, reviews, letters, the bin and the reviewers who stand in the room, described in [critique.md](../documentation/critique.md) |
| `welcome.ts` | Keeps the note on the home page in its place on the wall |
| `printing.ts`, `printer.ts` | Printing albums in a worker, beside the page |
| `art.ts`, `designs.ts` | Painted covers, used when a picture is missing and for the samples |

**To add a setting,** write another `RoomStyle` in `rooms.ts` and put it in `styles`. It says how many
rows it has, its colors and light, and builds its wall, ledges and room from the layout it is given. The pages around the
wall need it too: its colors in `chronology/static/site/site.css`, a button in `templates/registration/signup.html`,
and its pictures, which `pictures.mjs` takes. Run that again after changing how a room looks.

**The home page** shows the sample collection with the note from `templates/chronology/home.html`. While the wall
loads, and without 3D, there is a picture of it. Phones keep the picture until someone taps "Look around in 3D", because
starting the wall could keep them too busy to answer a tap on the note's buttons.

**Backgrounds.** The address picks a setting and a view: `#bar-display` walks along the wall and takes
records down, and `#cabin-still` stays put. Both hide every control.

`/tv/<username>/` opens the display for good: clicks and Escape don't end it, and it waits for the server when that
is off. Every display looks for new favorites every 5 minutes. A still view stops drawing once nothing moves.

**Smoothness.** The goal is 60 frames a second on a mid-priced phone, whatever someone does. `npm run bench` checks it:

```
npm run bench                                 # every room, fifteen to thirty minutes
npm run bench -- cabin                        # one room, five to ten
npm run bench -- --first                      # only the first seconds after loading
npm run bench -- cabin --why                  # also says what the page was busy with
npm run bench -- --browser=msedge --card      # paints on this computer's graphics card
npm run bench -- --json=results.json
```

It opens the built wall in an emulated phone with 45 years of records and covers as large as the site's, plays
everything that people do, and ends with an error if something misses the goal. Close other programs first. It uses Edge
on Windows and Chrome elsewhere.

The phone is a Samsung Galaxy A54:

| Limit | Value | Why |
| --- | --- | --- |
| Screen | 412 × 785 at 2.625 | Its screen, less Chrome's bars |
| Processor | Index 400 | [Lighthouse](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md) puts mid-priced phones at 125 to 800. The computer is measured before every round and slowed to match |
| Graphics | 150 billion sums a second | A guess: half of what its Mali-G68 MP5 can do on paper |
| Pictures sent | 1 GB a second | A guess, on the low side |
| Graphics memory | 384 MB | What the wall may use at most |

What the columns mean:

- `fps`, `slowest`, `missed`: how often a new frame was ready in time, with the page's own work slowed down. The goal is
  57 or more, and no frame later than 34 ms. Everything runs three times, or up to
  seven if something misses, and the middle result counts.
- `late`: how many frames came later than 34 ms. This is the measure for the first 15 seconds after loading, when the wall
  arrives and the other rooms are built. Each time that is a browser that has never seen the page. The goal is at most 9
  late frames, one in a hundred, and none later than 67 ms. An idle wall has up to two here, so it can't be none.
- `paint`, `most`: how long the phone's graphics would take for a frame, in ms. A browser can't slow graphics down, so a few
  frames are painted here three times, the quickest is timed, and scaled by how fast this
  computer paints a test surface. The goal is under 16.7.
- `send`: ms to send the largest picture of the play to the graphics.
- `work`: ms the page works on a frame. This is a slow frame, not the average.

The `paint` column is an estimate. It is good for comparing versions, and only a real phone can say how true it is.
The crate has no `paint`, and may be a little slower (50 frames a second), because without a graphics card the
browser paints the page on the processor too.

What keeps the wall smooth:

- A worker prints the albums (`printing.ts`), and large prints go to the graphics card in strips, one in each frame.
- The other rooms are built in small steps while nothing moves (`prepare` in `wall.ts`). That is why `build` in a
  `RoomStyle` is a generator: put a `yield` after everything that takes long.
- Walls of planks, bricks or tiles are built from real pieces once, photographed, and shown as one flat sheet.
- The light of neon and lit shelves is painted once for each layout (`glow` in `neon.ts`).
- Shadows are only drawn again when a record on the wall moves.
- Everything that shares a material is one object (`Kit` in `surfaces.ts`).
- All materials have a picture, if only a white one, so that they share a few shaders which are ready beforehand.

**Pictures.** `wall.picture(width, height)` renders the wall as a JPEG of any size, for wallpapers and link previews.
`picture.ts` chooses the rows and columns that fit the shape. New settings work without changes. The Share panel is
in `share.ts`.

**Adding albums.** `data-crate` on `<main>` is the address of a script that exports `openCrate({ wall })`. With it,
owners get an "Add a record" button. Without it, the button goes to the page named by `data-add`. `wall` has `data()`, `slot(year)`, `add(album)` and `remove(id)`.

**Other things in the room.** `wall.extend()` takes an `Extension` (see `wall.ts`): objects placed past the newest
stack, which get clicks and are built again for each setting. `visit(username)` in `main.ts` goes to another wall
without loading the page again, and is also `window.visitWall`.
