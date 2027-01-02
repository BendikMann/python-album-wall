# Code review, December 2026

A read of the whole repository at `bb002ef`: the four Django apps, the MusicBrainz modules, the templates, the crate's
JavaScript and the 3D wall in `frontend/`. This lists what was found, what was fixed, and what is left for a decision.

## How it was checked

- `manage.py test`: 155 tests passed before the changes, 160 pass after.
- `node --test tests/js/canvas.test.mjs tests/js/clerk.test.mjs`: 8 tests passed before, 9 pass after.
- `npm run typecheck` passes. A fresh `vite build` of `bb002ef` gave exactly the files that were committed in
  `chronology/static/wall/`, and the files committed now are a fresh build of the changed source.
- `manage.py makemigrations --check` finds no missing migration.
- `manage.py check --deploy` with `SITE_DOMAIN` set gives two warnings, see "Left open" below.
- The sample site (`manage.py sample_walls`) was opened in headless Chromium: the home page and a wall load without
  errors, and signing up, adding a record from the crate, hanging it, writing a review and a note, and saving a picture
  work.

The "Checked" column below says how each fix was confirmed:

- **Test**: a test in the repository fails without the fix and passes with it.
- **Browser**: the fault was reproduced on the sample site with the old build, and is gone with the new one.
- **Read**: the fix follows from reading the code. It was not reproduced, because it needs exact timing or a slow network.

Not checked: `npm run bench`, a real phone, a local MusicBrainz database, the Cloudflare tunnel and email.

## Fixed on the server

| # | Where | What was wrong | Who could trigger it | Checked |
| --- | --- | --- | --- | --- |
| 1 | `chronology/cover_art.py` | `/albums/art/<release>/sleeve-0/` answered with a server error. `FACES` allowed disc 0, and `cover_design.draw` then looked for the disc before the first one | Anyone, without a login | Test |
| 2 | `critique/stationery.py` | A note whose `spot` had a whole number of several hundred digits answered with a server error instead of `400`. JSON allows such numbers, and Python can't compare them with a float | Anyone with an account | Test |
| 3 | `chronology/cover_art.py` | A damaged scan stopped an album from ever being complete. Pillow reports some damaged files with errors that weren't caught (`SyntaxError: broken PNG file`, `ValueError`), so the rest of the scans were never tried | The Cover Art Archive | Test |
| 4 | `chronology/cover_art.py` | The same for the archive's list of images: an error page instead of JSON, or an image without a usable `id`, raised an error that nothing expected | The Cover Art Archive | Test |
| 5 | `chronology/album_loader.py` | After an error that nothing expected, `last_failure` wasn't set. The album was then loaded again on every look at a wall, with a traceback in the log each time, instead of once every 5 minutes | Follows from 3 and 4 | Test |
| 6 | `music_brainz_integration.py` | `/albums/cover/<mbid>/?coverid=…&size=…` put `coverid` in the address it asked the Cover Art Archive for, unchecked. `coverid=../../…` asked for other pages of that site and served them from here as `image/jpeg`. Now only `front`, `back` and numbers are asked for, in the three sizes that exist | Anyone, without a login | Test |
| 7 | `accounts/forms.py` | Someone could sign up with the email of an account from before usernames. Such an account has its address in `username` and `email` empty, and signing up only looked in `email`. With two accounts for one address, logging in takes the first it finds, so the right password could be refused. Accounts that already share an address are not changed by this | Anyone who knows such an address | Test |
| 8 | `chronology/favorites.py` | An album added while MusicBrainz couldn't be asked came back from `POST /api/favorites/` with an empty `palette`. The wall draws a sleeve from the palette at once, so adding failed in the page although the album was saved. The answer now has the same palette from the title that the drawn covers use | Anyone, during an outage | Test |

## Fixed in the page

| # | Where | What was wrong | Checked |
| --- | --- | --- | --- |
| 9 | `frontend/src/critique/write.ts` | **Text that other people wrote was run as HTML.** The heading above the paper ("A note about …", "Your review of …") was put into the page as HTML. It has the title of an album, which comes from MusicBrainz, or the title of a review, which the wall's owner writes. A review called `<img src=x onerror=…>` ran its script for every visitor who started a note about it, with their login. The heading and the button are now set as text | Browser, and a test that reads the source for more of the same |
| 10 | `frontend/src/main.ts` | A link to one record (`?record=…`) takes the record off the wall before the papers are loaded. The papers were never told, so the buttons for its review and for a note stayed hidden until the record was put back and taken again | Browser |
| 11 | `frontend/src/critique/hands.ts` | While choosing where a note on a page goes, a click beside the page or Escape closed the desk with the note in it. The wall then took no input until the page was loaded again. Closing now counts as "not here", and the paper comes back with what was written | Browser |
| 12 | `frontend/src/wall.ts` | A picture of a wall in the Lounge with one or two years was aimed at the middle of the room, which there is at least three columns wide. A single record was cut off at the left edge, in wallpapers and in link previews. Pictures are now aimed at the middle of the records | Browser |
| 13 | `chronology/static/crate/bin.js`, `crate.js` | Each time the crate was opened, its bin added two listeners to the window and an animation that were never removed. They are removed when the crate closes | Browser |
| 14 | `frontend/src/critique/write.ts` | A second click on "Tuck it into the sleeve" or "Seal it and leave it here" before the first was answered sent the review or letter twice | Read |
| 15 | `frontend/src/critique/write.ts` | A doodle could get a few points more than the server takes (4,000), because a new line could be started at the limit. The note was then refused when sent | Read |
| 16 | `frontend/src/main.ts` | Covers that arrive late were only waited for on the first wall of a visit. After adding a record or walking to a neighbor's wall, drawn covers stayed until the page was loaded again. The wait now starts again when the wall changes | Read |
| 17 | `frontend/src/main.ts` | The same wait handed the wall an answer from the server even when a record had been added or removed in the meantime. It now only does so when both have the same records | Read |
| 18 | `frontend/src/wall.ts` | Removing the last record of a year while holding a record of a later year left the wall pointing at the wrong stack | Read |
| 19 | `frontend/src/main.ts` | Choosing a room was saved, but the page kept the old choice, so the next update of the wall could bring the old room back | Read |
| 20 | `frontend/src/wall.ts` | On display, a wall with a single year showed its record once and then nothing more, because the tour never visits the year it just left | Read |

Also changed:

- `tests/js/canvas.test.mjs` only read the files directly in `frontend/src/`, so its rules didn't cover
  `frontend/src/critique/`. It now reads the folders inside as well. It has a new rule for fix 9: nothing but a few
  known values may be put into a template that becomes HTML.
- `documentation/critique.md` showed a doodle with `"size": 8`. The server accepts 1 to 4, and the wall sends 2.
- `.junie/AGENTS.md` left out the `discovery` app and its tests, named a test module that doesn't exist
  (`tests.test_smoke_temp`), and listed two of the routes.

## Left open on the server

These need a decision, or more than a small change. The first three matter most on a public site.

**1. Nothing limits how fast albums are added.** `POST /api/favorites/` takes any number of requests. Each one is a row
that can't be removed after 10 minutes, a lookup at MusicBrainz, and several images of 1200 pixels in `media/`. Signing
up needs no confirmed email. Notes already have a limit of 40 an hour (`EACH_HOUR` in `critique/papers.py`), and the same
for favorites would stop a script without anyone noticing it by hand.

**2. An album that MusicBrainz doesn't know is saved anyway.** `add_favorite` keeps an album when the lookup fails, so
that a wall still works while MusicBrainz is down. But `get_releases` gives the same answer for "can't be asked now" and
"there is no such release". So a made-up id sent straight to `POST /api/favorites/` stays for good as an album without a
place: `unplaced` never returns to 0, and the lookup is repeated every 5 minutes. The crate only offers real releases, so
this takes a hand-written request, and only harms the wall of whoever sends it. To fix it, `get_releases` has to say
which ids MusicBrainz answered with "not found", and `add_favorite` has to refuse those.

**3. Logging in has no limit on tries.** Password resets are limited, but guesses at a password are not. Cloudflare's
rate limiting rules in front of `/accounts/login/` would do, or a count per address in the cache like
`_under_hourly_limit` in `accounts/forms.py`.

**4. `/albums/cover/<mbid>/` is not used by any page.** The walls get their images from `/albums/art/`. What is left is
an open door to fetch any release's cover through this server, and to keep up to 300 of them in memory for a day
(`cache_page` with the local memory cache). It is safe to ask for now (see fix 6), but removing the view, its route and
its two tests would be simpler.

**5. The back of a record is drawn from the MusicBrainz website on request.** `GET /albums/records/<release>/back/` asks
the website for any id, for anyone who is logged in. The library waits its turn at one request a second, and the server
has 8 threads, so a script could keep them all waiting. A limit per person would prevent that.

**6. `check --deploy` warns about HSTS and the HTTPS redirect.** Both are off. `SECURE_SSL_REDIRECT` has to stay off,
because the browser that draws link previews opens the site at `http://127.0.0.1`. "Always Use HTTPS" and HSTS can be
turned on in Cloudflare instead.

**7. Signing up says whether an email has an account** ("An account with this email already exists"), while the password
reset page takes care not to. Without confirming emails this can't be avoided entirely.

## Left open in the page

Found by reading. None of these was reproduced, and none loses what is saved on the server.

Papers (`frontend/src/critique/`):

- **Notes on a page go back to where they were** after turning to another page and back. The page keeps the list of
  notes from when it was opened (`index.ts`, `desk.ts`), until the wall is loaded again.
- **A message can go unseen.** `say()` writes on the wall's caption, which the desk covers. A message from just before
  the desk opens, such as a refused note, is gone by the time it closes.
- **"Throw it away" can be clicked twice** before the first answer, which asks the server twice.
- **A letter whose opening fails stays open** in the page, although the server still has it sealed.
- **When the papers can't be loaded, the page says nothing**, and acts as if nobody were logged in.

Wall (`frontend/src/wall.ts`, `main.ts`):

- **A record that is in the hand during an update of the wall** keeps its drawn cover when the real one arrives, until
  the page is loaded again. After such an update, "Put back" can also leave the keyboard focus on the page instead of on
  the record's button.
- **Albums without a place are not waited for.** The page asks again while covers are missing, but not while `unplaced`
  is above 0, so an album that gets its year late shows up on the next visit.
- **Two waits share one slot.** `prepare()` and `extend()` both wait for the next drawn frame through `unseen`, and the
  second replaces the first. If both wait at once, the first never continues.
- **"Step back" and "Step closer" can show the wrong one** after the wall moves the view itself (`show()`, `slot()`).
- Smaller: taking the stack that is already in the hand skips `putDown()`. A cover that finishes printing after its
  sleeve was thrown away keeps its texture. `warm()` leaves out the part of the room that `extend()` added.
  `postcards.ts` doesn't close an `ImageBitmap`. Walking to two neighbors quickly can show the first one's wall, because
  `visit()` doesn't check that its answer is still the one wanted.

## Looked at and fine as it is

- Apart from fix 9, pages and JSON escape what comes from MusicBrainz and from other people. The drawn covers are SVG
  with escaped text and a `Content-Security-Policy` that allows nothing.
- Every request that changes something checks the login and the CSRF token, and only reaches the sender's own albums,
  wall and bin. Letters stay hidden from everyone but the owner until they are pinned, also from their sender.
- The page that receives link previews is `csrf_exempt`, but needs a random token that only the server's own browser
  has, for one picture.
- Addresses of files in `media/` are built from a UUID and a name that is checked against `FACES`.
- The local MusicBrainz database is opened read-only, and all queries use parameters.


## Security and robustness pass, January 2027

A second read of the server at `33aa63c`, with every address tried with input that a script could send. No way was
found to read or change what belongs to someone else. These answered with a server error, and each has a test now:

| # | Where | What was wrong | Who could trigger it |
| --- | --- | --- | --- |
| 21 | `accounts/forms.py`, `accounts/backends.py` | Logging in with a name of more than 50,000 characters. SQLite can't compare that without capitals. Names are now limited to 254, on the server and not only in the page | Anyone, without a login |
| 22 | `critique/stationery.py` | A note, review, title or letter with half of a character that takes two (`"\ud83d"` in JSON). It can't be saved | Anyone with an account |
| 23 | `chronology/api.py`, `critique/api.py` | JSON with brackets nested thousands deep, at the four addresses that read JSON | Anyone with an account |
| 24 | `discovery/loader.py` | An answer about genres that nobody expected stopped the genres of all albums after it, and was asked for again on every look at a wall | MusicBrainz |
| 25 | `chronology/cover_art.py` | A download that stopped halfway was not tried again like a dropped connection, and logged as unexpected | The Cover Art Archive |

The first three decisions under "Left open on the server" above were then made, and are no longer open:

- **Albums are limited to 100 an hour for each person** (`FAVORITES_PER_HOUR`), counting tries that were refused. The
  answer is `429`.
- **An album that MusicBrainz doesn't have is refused** with `404`. `get_releases` now gives `None` for a release that
  doesn't exist and leaves out one that couldn't be asked for, and `Album.missing` remembers it for an hour. An album
  that was saved while MusicBrainz was down is removed when the answer comes, also after the undo time: it never had
  a place. Such albums that are already on walls go the next time their wall is opened.
- **Logging in is limited the way OWASP's Authentication Cheat Sheet and NIST SP 800-63B (3.2.2) describe**
  (`accounts/throttle.py`, `LOGIN_TRIES_…` in the settings). After 10 wrong passwords for one account, or 50 from one
  address, logging in is refused for 15 minutes, and twice as long each time after that, up to a day. It is checked in
  the backend, so the admin's login has it too. Behind Cloudflare the address is `CF-Connecting-IP`.
  - A browser that has logged in to an account before has a signed "device cookie" and a count of its own, as in
    OWASP's "Slow Down Online Guessing Attacks with Device Cookies". So someone who guesses wrong on purpose can't
    lock the owner out of the browsers they use.
  - The link from "Forgot your password?" now logs in at once, which gets an owner in from a new browser too.
  - A name without an account takes as long to refuse as a wrong password, and gets the same message.
  - Not done: a second factor, which both name as the strongest defence, and a challenge such as Cloudflare
    Turnstile. The counts are in the server's memory, so a restart forgets them.

The other four there still stand. Also seen, and left as it is:

- The wall of an account that an admin turned off (`is_active`) stays visible, with what it wrote on other walls.
  Deleting the account removes both.
- Two reviews of the same album sent at the same moment: the second gets a server error and is not saved
  (`house.answer` writes the same `HouseVisit` twice). The page already stops a second click.
