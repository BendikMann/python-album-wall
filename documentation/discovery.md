# Finding other walls

From every wall, visitors can go on to walls with similar taste, with opposite taste, or just another one.
They hang as postcards at the right end of the 3D wall (`frontend/src/postcards.ts`).

## Trying it out

```
python manage.py sample_walls
```

This runs the site with 18 made-up people at <http://127.0.0.1:8001/users/marlow/>. It uses its own
`sample_walls.sqlite3` and `sample_media/`, so the real data isn't read or changed, and it refuses to run
when `SITE_DOMAIN` is set. Delete those two to start over.

## How walls are compared

`discovery/matching.py` has the numbers.

- **The same album** says the most, then **different albums by the same artist**, then **related genres**.
- Older favorites behind the current one count half.
- What few people have says more than what everyone has. With few walls this makes little difference.
- Long walls overlap more by chance, so each shared album counts a little less there.
- A wall is **similar** when it shares an album, or is close enough because of artists and genres.
- A wall is **opposite** when both have at least three albums with genres, nothing is shared, and the genres
  have almost nothing to do with each other. It comes with the year in which the two differ the most.
- Everyone else is under **others**, so that a new or empty wall still leads somewhere.

All walls are compared when someone looks. In a test with 2,000 walls of 20 albums that took about 0.4 seconds, plus
half a second after a change. Far beyond that, the results should be saved.

## Genres

Genres are votes on MusicBrainz, loaded in the background after an album is added. They come from the local copy
of its database if there is one, and otherwise from the website.

Unlike titles and artists, MusicBrainz doesn't put them in the public domain. They are under
[CC BY-NC-SA 3.0](https://musicbrainz.org/doc/About/Data_License), which doesn't allow commercial use without an
agreement with MetaBrainz. This also applies to the ones in `discovery/sample_walls.json`.

## The data

`GET /api/walls/<username>/neighbors/` needs no login.

```json
{
  "version": 1,
  "username": "marlow",
  "complete": true,
  "similar": [
    {
      "username": "junebug",
      "is_you": false,
      "setting": "cabin",
      "years": 10,
      "reason": "Both have Blue and Grace",
      "closeness": 0.84,
      "contrast": null,
      "albums": [
        {
          "id": 14, "release": "…", "title": "Blue", "artist": "Joni Mitchell", "year": 1971,
          "palette": {"background": "#22313f", "ink": "#f3ead7", "accent": "#c96f3b"},
          "front": {"large": "/albums/art/…", "small": "/albums/art/…", "source": "scan"}
        }
      ]
    }
  ],
  "opposite": [],
  "others": []
}
```

- There are at most 6 `similar`, 3 `opposite` and 6 `others`, best first. `others` starts with the latest changed wall.
- **`reason`** is a sentence to show. It never says "you", because the visitor may be neither of the two.
- **`contrast`** is only on opposites: `{"year": 1997, "here": <album>, "there": <album>}`. It is `null` when the walls share no year.
- **`albums`** has up to four albums, and starts with the ones that explain the match.
- **`closeness`** goes from 0 to 1, and is `null` for `others`.
- **`complete`** is false while genres of this wall's albums are still being loaded. Ask again after some seconds.
