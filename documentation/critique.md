# Critique

People treat a wall like a gallery opening. They stick notes on records, keep reviews inside their own sleeves, and leave
letters on the table. When nobody has been by yet, five made-up critics have.

| What | Who writes it | Where it is | Who reads it |
| --- | --- | --- | --- |
| Note | Anyone with an account | On an album, a review, or a letter that is pinned up | Everyone |
| Review | The owner, about their own albums | Inside the sleeve, with its edge showing | Everyone, also inside their own copy of that album |
| Letter | Visitors | In the tray by the record player | The owner. Everyone, once it is pinned up |

**Everything is an object.** Notes are dragged, turned and pulled off by hand, and thrown at the bin. Each action also has a
button, for keyboards and screen readers.

**Reviews travel.** Whoever opens an album also finds what others wrote about it, as if the copy had been theirs. Such a page
leads to the wall of whoever wrote it. Copies match by MusicBrainz release group.

**The bin** belongs to whoever threw something in it. Owners can throw away anything on their wall, visitors only what they
wrote. Things can be fished out again until the trash is taken out, which deletes them for good. A review that is written
again goes in the bin, and its notes move to the new one. Notes on a page that is in the bin are gone with it, and come back with it.

**On display, on a TV and in link previews** none of this is shown. Those are for the covers.

## The critics

`critique/cast.py` has all nine: who they are, the question each one asks of every record, their own wall, and who they
argue with. Five of them review (`reviews=True`): Gordon, Roz, Connie, Mr. Abel and Ottoline. The other four belong to the
cast, but write nothing on walls yet.

`critique/lines.py` has their ready-made lines, each in their own voice. A line is picked by what is really on the wall. The first visit to a wall lets them in. After that they only look at what is new, and `HouseVisit`
remembers what they have been to, so a note that was thrown away stays away.

- The newest album always gets a note, and most others do too. Some have a review.
- Critics take turns, and don't tell the same joke twice on a wall while there are others left.
- They answer a review once. Roz welcomes a new wall, and others write when it has 5, 10, 20 and 40 years.
- The five critics from before have left. Migration `0003` took down their unanswered lines, so that the new ones have a look
  at those albums. What people answered, threw away or pinned up is still signed by them.

**To add a line,** put it with the critic who would say it. It should be about the record, the year or the wall, never about
who someone is. The top of `lines.py` lists what a line can mention, such as `{opener}` or `{minutes}`. A line that mentions
something is only used where that is known.

**To let one of the others review,** give them a `taste` and `reviews=True` in `cast.py`, and lines in every list of `lines.py`.
The tests say what is missing.

**While someone looks around,** one of the five may be there. They are as large as life, and there because of what they are doing:

| Who | Where | What they are doing |
| --- | --- | --- |
| Mr. Abel | Beside the mail tray | He brought the letters up, and lays one on the pile |
| Gordon | On a stool beside the bin | He marks what was thrown away |
| Ottoline | At the far side of the crate, with a hand on its edge | She helps to find what is related. The clerk still judges what is pulled out |
| Whoever wrote the page inside an album | Beside whoever holds that album, or reads that page | They want to know what you think of it |
| Connie | The same place, when an album without a page is turned over | She reads the names of those who did the work |
| Roz | The same place, when the record slides out | She holds out her hands for it, to put it on |

Beside an album they are partly behind it. **Look at …** turns the view to them, which on a phone is the only way to see them.
There is never more than one, nobody is there on display, and nobody stands in front of what you came for. **Their pictures are placeholder art**: `art_to_commission.md` says
what to order, and where to put it. A line there is about the moment, and claims nothing about the record.

They have a job under their name, which people never do, so nobody can be taken for a critic or the other way around.

## The curator's desk

Albums that many people have deserve better than a ready-made line. At `/curator/` a persona curator writes what a critic
says about them: a sticky note, a review or both. To give someone that role, or take it away:

```
python manage.py curator <username>
python manage.py curator <username> --remove
```

- **Suggestions** are pairs of a critic and an album. The album has to be on 3 walls and have 3 published reviews to read
  first. `CURATED_WALLS` and `CURATED_REVIEWS` in `.env` change that. The critic whose taste is closest to its genres comes
  first, then their rival, who listens for something else.
- **Published reviews** are found through MusicBrainz and the box with reviews on the album's Wikipedia page
  (`critique/press.py`). Only their names and addresses are saved. Albums without such a page have to wait.
- **Write it with Claude** has a text to copy into a chat, with the persona, the album and the reviews. The site itself
  doesn't ask an AI anything.
- **Once published,** it hangs on every wall with the album from the next time that wall is opened, instead of the ready-made
  lines. Those stay if someone stuck a note on them. No more than two critics speak about one album on one wall.
- **Changes** reach all walls at once. What an owner threw away doesn't come back.

All other albums keep the ready-made lines.

## Requests

| Request | Does |
| --- | --- |
| `GET /api/walls/<username>/critique/` | Everything on that wall that you may see |
| `POST /api/walls/<username>/papers/` | Writes something. Returns `201` with `{"paper": …, "answers": […]}` |
| `PATCH /api/papers/<id>/` | One of `{"spot": {…}}`, `{"binned": true}`, `{"opened": true}` and `{"pinned": true}` |
| `DELETE /api/walls/<username>/bin/` | Takes your trash out. Returns `{"gone": 3}` |

All but the first need a login and the `X-CSRFToken` header. Errors are `{"error": "<text to show>"}`.

```json
{
  "id": 7, "kind": "note", "album": 12, "on": null,
  "by": {"name": "junebug", "is_you": false, "house": null},
  "title": "", "text": "This again! (I own two copies.)",
  "look": {"paper": "pink", "pen": "violet", "hand": "neat"},
  "doodle": [{"pen": "red", "size": 2, "line": [0, 0, 120, 80]}],
  "spot": {"x": -0.3, "y": 0.3, "turn": 0.1},
  "written_at": "2026-12-27T10:00:00Z", "opened": false, "pinned": false, "yours_to_move": false
}
```

The answer to the first request also has `critics`, the ones who turn up: `{"key", "name", "job"}`.

`house` is what a made-up critic does for a living. `spot` is the middle of a note, measured from the middle of what it is on, in
parts of its size, with y going up. The numbers in `line` are x and y in turn, from 0 to 1000, and `size` is a whole
number from 1 to 4.

Visitors get the number of letters in the tray and nothing about them. The limits, such as 5 notes by one visitor on one
thing, are at the top of `critique/papers.py`.

## The code

| File | Has |
| --- | --- |
| `critique/papers.py` | Who may write, move, read and throw away what |
| `critique/stationery.py` | What can be written on and with |
| `critique/cast.py` | Who the critics are |
| `critique/lines.py` | Their ready-made lines |
| `critique/house.py` | What they do on a wall |
| `critique/curation.py`, `curator.py` | The curator's suggestions and pages |
| `critique/press.py` | Finding published reviews |
| `frontend/src/critique/index.ts` | What happens when, from a tap to the server |
| `frontend/src/critique/stuck.ts` | Notes on covers, and pages that stick out of sleeves |
| `frontend/src/critique/room.ts`, `board.ts` | The mail tray, the bin and pinned letters |
| `frontend/src/critique/cast.ts`, `says.ts` | When the reviewers turn up, and what they say then |
| `chronology/static/crate/ottoline.js` | What Ottoline says at the crate |
| `chronology/static/cast/` | Their pictures, which are placeholder art |
| `frontend/src/critique/hands.ts` | Carrying, turning, crumpling and throwing paper |
| `frontend/src/critique/desk.ts`, `write.ts` | Reading and writing, over the wall |
| `frontend/src/critique/stationery.ts` | What papers, pens and handwriting look like |

**To add a paper, a pen or a handwriting,** add it to both `stationery` files.

The wall loads all of this after the records. The notes on all the covers share one picture, so each album needs only one or
two more things to draw. The notes on the album in hand are painted again, large enough to read.

`python manage.py sample_walls` has notes, reviews and letters to try it with.
