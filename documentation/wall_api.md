# Wall data format

The wall is drawn from JSON. Fields may be added later, so ignore ones you don't know.

| Request | Does |
| --- | --- |
| `GET /api/walls/<username>/` | One wall. Every wall is public, so no login is needed. |
| `PATCH /api/wall/` | Changes your own wall. JSON body: `{"setting": "record-shop"}`. |
| `POST /api/favorites/` | Puts an album on your own wall. JSON body: `{"release": "<uuid>", "release_group": "<uuid>"}`. Returns `201` with one album. |
| `DELETE /api/favorites/<id>/` | Takes your own album back, within the undo time. After that it returns `409` and nothing changes. |

`POST`, `PATCH` and `DELETE` need a login and the `X-CSRFToken` header. Errors are `{"error": "<text to show>"}`.

## A wall

```json
{
  "version": 1,
  "owner": {"username": "bendik", "is_you": false},
  "setting": "record-shop",
  "stacks": [
    {
      "id": "1997",
      "year": 1997,
      "albums": [
        {
          "id": 12,
          "release": "0b6b4ba0-d36f-47bd-b4ea-6a5b91842d29",
          "release_group": "b1392450-e666-3926-a536-22c65f834433",
          "title": "OK Computer",
          "artist": "Radiohead",
          "year": 1997,
          "released": "1997-05-21",
          "added_at": "2026-12-26T05:00:00Z",
          "undo_until": null,
          "gatefold": true,
          "gatefold_known": true,
          "discs": [
            {
              "number": 1,
              "sides": [
                {"name": "A", "tracks": [{"position": "A1", "title": "Airbag", "seconds": 284}]},
                {"name": "B", "tracks": []}
              ],
              "sleeve": {"large": "/albums/art/…", "small": "/albums/art/…", "source": "designed"}
            }
          ],
          "art": {
            "front": {"large": "/albums/art/…", "small": "/albums/art/…", "source": "scan"},
            "back": {"large": "/albums/art/…", "small": "/albums/art/…", "source": "designed"},
            "inside_left": null,
            "inside_right": null
          },
          "palette": {"background": "#22313f", "ink": "#f3ead7", "accent": "#c96f3b"},
          "complete": true
        }
      ]
    }
  ],
  "unplaced": 0,
  "pinned_letters": 2
}
```

- **`setting`** is the place that the owner chose, such as a bar. It is `null` until they choose, and any lowercase name with hyphens can be saved. Show the default one for `null` and for names you don't know.
- **`stacks`** are ordered from the oldest year to the newest. Use `id` as the key, not `year`, so that a year could have more than one stack later.
- **`albums`** has the current favorite first, and each older one behind it. The same album can appear twice.
- **`undo_until`** is a time only on your own wall while an album can still be taken back. Otherwise it is `null` and the album is permanent.
- **`art`** images are square and come from this site, so they can be used as WebGL textures. `large` is about 1200 pixels and `small` about 500. A `scan` is a JPEG. A `designed` image is an SVG that matches the album.
- **`inside_left` and `inside_right`** are the two halves of an opened gatefold. They are `null` exactly when `gatefold` is false.
- **`gatefold_known`** is false when the sources don't say, and `gatefold` is a guess: albums with two or more discs fold open.
- **`discs`** always has at least one disc, and each has two sides. `tracks` can be empty, and `seconds` can be `null`. `sleeve` is the paper sleeve around the disc.
- **`palette`** comes from the front cover. Use it for the spine, disc labels and anything else without art.
- **`complete`** is false while details and scans are still being fetched. Everything can already be drawn. Ask for the wall again after some seconds to get the rest. Image addresses change when the image does.
- **`unplaced`** counts albums that aren't in a stack yet, because their year is not known yet. While it is more than 0, ask again after some seconds.
- **`pinned_letters`** counts the letters that hang beside the records, so that there is room for them before they arrive. [critique.md](critique.md) has the letters themselves.
