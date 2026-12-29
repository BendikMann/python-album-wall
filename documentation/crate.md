# Adding an album

People add albums from a crate of records: search, flip through, pull one out, turn it over, argue with the clerk, hang it.

The code is in `chronology/static/crate/`. It is plain JavaScript without a build step or dependencies.

| File | Has |
| --- | --- |
| `crate.js` | The steps, from the crate to the wall |
| `bin.js` | The records you flip through |
| `pack.js` | The view from above, and the drawing of everything at the back of the crate |
| `count.js` | The number that runs down from 60 million |
| `clerk.js` | What the clerk says. Add remarks here |
| `ottoline.js` | What Ottoline says while you look. She is one of the [critics](critique.md) |
| `undo_tag.js` | The tag with the time that is left to take an album back |
| `stand_in.js` | A single ledge, for `/albums/search/`, which works without WebGL |
| `server.js` | Requests |

## Opening it

```js
const { openCrate, offerUndo } = await import("/static/crate/crate.js");
await openCrate({ wall });      // over the wall. Resolves when it is closed
await openCrate({ username });  // over any other page. The page's own room stays behind it
await offerUndo(wall);          // the tag, if the newest album can still be taken back
```

`onChange` is called when an album was hung or taken back, and `back` is the text of the button to leave.

`wall` is how the crate talks to what is behind it:

| Method | Does |
| --- | --- |
| `data()` | Returns the wall, as in [wall_api.md](wall_api.md) |
| `slot(year)` | Returns `{left, top, width, height}` in CSS pixels for that year's front cover, or a promise of it. It is only called after a yes, so it can make room for a new year |
| `add(album)` | Puts the album in front of its year. Resolves when it is visible |
| `remove(id)` | Takes the album off again |

## A full crate

You look down into the crate. It starts with "60,000,000 records, give or take", and that number falls to the number of albums that match. Only the few records around the one that faces you are elements. The rest are edges, drawn on one canvas in `pack.js`, which only draws when something in it changes.

Some of those edges are made-up records. The fewer matches, the fewer of them. They have no title and are not in the list of records, so nobody can flip to one or add it. Without any real records, the one in front is a blank paper sleeve.

`crate.css` and `pack.js` use the same angle, distance and measures. Change them together.

## Requests

Both need a login. Hanging and taking back use `/api/favorites/`.

- `GET /api/records/?q=ok+comp` searches by title, artist or both. Without `q` it returns what is on other people's walls and not on yours. With `typing=1` it only answers with what can be found at once, and `finished` says whether a search without it may find more. `total` is how many albums match, which can be more than the 24 that are returned. A new search with the same `crate` stops the older one. Each record has a drawn `front` that can be shown at once, and maybe a `front_scan` to put over it when that loads.
- `GET /albums/records/<release>/back/` draws the back with the track list.

## Where records come from

1. With a local MusicBrainz database, `album_index.py` keeps a small index of albums with two or more releases in `album_index.sqlite3`, with all that a search result shows. It answers in milliseconds, also for common and unfinished words. It is made in the background when someone opens the crate, and again when it is a week old. The file can be deleted at any time.
2. If the index finds fewer than five albums, and the person pauses or presses Enter, the local database is searched for the rest.
3. If there is still nothing, the index is searched for words that are written almost the same, such as "zepplon". The answer then has `guessed: true`.
4. If that finds nothing either, or without a local database, the MusicBrainz website is asked. It allows one request per second. When the local database has already answered that there is nothing, the website gets one try of two seconds.
