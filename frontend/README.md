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
| `rooms.ts` | The settings: cabin, loft and late bar |
| `light.ts` | How light falls in each setting |
| `postcards.ts` | The postcards from other walls |
| `welcome.ts` | Keeps the note on the home page in its place on the wall |
| `art.ts`, `designs.ts` | Painted covers, used when a picture is missing and for the samples |

**To add a setting,** write another `RoomStyle` in `rooms.ts` and put it in `styles`. It says how many
rows it has, its colors and light, and builds its wall and ledges from the layout it is given. The pages around the
wall need it too: its colors in `chronology/static/site/site.css`, a button in `templates/registration/signup.html`,
and its pictures, which `pictures.mjs` takes. Run that again after changing how a room looks.

**The home page** shows the sample collection with the note from `templates/chronology/home.html`. While the wall
loads, and without 3D, there is a picture of it. Phones keep the picture until someone taps "Look around in 3D", because
starting the wall could keep them too busy to answer a tap on the note's buttons.

**Backgrounds.** The address picks a setting and a view: `#bar-display` walks along the wall and takes
records down, and `#cabin-still` stays put. Both hide every control.

`/tv/<username>/` opens the display for good: clicks and Escape don't end it, and it waits for the server when that
is off. Every display looks for new favorites every 5 minutes. A still view stops drawing once nothing moves.

**Pictures.** `wall.picture(width, height)` renders the wall as a JPEG of any size, for wallpapers and link previews.
`picture.ts` chooses the rows and columns that fit the shape. New settings work without changes. The Share panel is
in `share.ts`.

**Adding albums.** `data-crate` on `<main>` is the address of a script that exports `openCrate({ wall })`. With it,
owners get an "Add a record" button. Without it, the button goes to the page named by `data-add`. `wall` has `data()`, `slot(year)`, `add(album)` and `remove(id)`.

**Other things in the room.** `wall.extend()` takes an `Extension` (see `wall.ts`): objects placed past the owner's
name, which get clicks and are built again for each setting. `visit(username)` in `main.ts` goes to another wall
without loading the page again, and is also `window.visitWall`.
