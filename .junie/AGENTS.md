# Album Wall — Developer Notes

## Build / Configuration (project-specific)

- Runtime versions are defined in `pyproject.toml`:
  - Python `>=3.14`
  - Django `6.0.4+`
  - `musicbrainzngs`, `pillow`
- Settings module is `album_wall.settings` (see `manage.py`).
- The app uses SQLite (`db.sqlite3`) by default and local media storage:
  - `MEDIA_ROOT = BASE_DIR / "media"`
  - `MEDIA_URL = "media/"`
- Installed local apps are:
  - `chronology`
  - `accounts`
  - `discovery`
  - `critique`

Recommended setup (PowerShell):

```powershell
uv sync
.\.venv\Scripts\Activate.ps1
python manage.py migrate
python manage.py runserver
```

Adding albums is described in `documentation/crate.md`. Running the public site is described in `documentation/cloudflare.md`, and the JSON for the wall in `documentation/wall_api.md`.

How walls work:

- `FavoriteAlbum` rows are permanent. They can only be deleted within `FAVORITE_UNDO_MINUTES`, or together with the account. The one exception is an album that MusicBrainz turns out not to have (`Album.missing`), which is removed.
- One person can add `FAVORITES_PER_HOUR` albums, and logging in stops for a while after `LOGIN_TRIES_PER_NAME` wrong passwords, except in a browser that has logged in to that account before (`accounts/throttle.py`).
- `Album` keeps what MusicBrainz says about a release, so walls don't need the network. `chronology/album_loader.py` fills it in from background threads.
- `python manage.py load_albums` loads everything that is missing at once, and `--again` looks for new scans.
- Tests that touch walls use `chronology.testing.FakeMusicBrainz`.

Sharing:

- Links to a wall have a preview picture of the real 3D wall. `chronology/previews.py` draws it by opening the wall in a Chrome or Edge without a window, only when the wall has changed. Without a browser it is a collage.
- The pictures are in `media/previews/` and can be deleted at any time. `WALL_BROWSER` names the browser when it isn't found.
- `?record=<favorite id>` opens a wall with that album in hand, and `/tv/<username>/` is the wall for a TV or a live desktop.
- `chronology/static/share/home.jpg` is the preview of the homepage.

The home, login, signup, password and account pages share `chronology/static/site/site.css`. They show the same rooms as the 3D wall: your own, or the last one picked on the home page. `{% block kind %}` in `templates/base.html` chooses between a note on the wall and shelves.

The 3D wall is in `frontend/`, and its README explains it. After changing it, run `npm run build` there and commit the result in `chronology/static/wall/`.

Finding similar and opposite walls is the `discovery` app, described in `documentation/discovery.md`. `python manage.py sample_walls` runs the site with made-up people, on its own database.

Notes, reviews, letters and the made-up critics are the `critique` app, described in `documentation/critique.md`.

Production settings come from environment variables or `.env` (see `.env.example`):

- `SITE_DOMAIN` is the public address. It turns debug off and sets the allowed hosts, trusted origins and HTTPS proxy settings below.
- `CLOUDFLARE_TUNNEL_TOKEN` is used by `python manage.py serve_public`.

- `DJANGO_DEBUG=0` turns debug off and makes the session and CSRF cookies HTTPS-only.
- `DJANGO_SECRET_KEY` is required when debug is off. Use a new, long random value.
- `DJANGO_ALLOWED_HOSTS` is comma separated, e.g. `example.com,www.example.com`.
- `DJANGO_CSRF_TRUSTED_ORIGINS` is comma separated and includes the scheme, e.g. `https://example.com`.
- `DJANGO_BEHIND_HTTPS_PROXY=1` is needed behind a proxy that handles HTTPS, such as Cloudflare Tunnel. Only set it when the server can't be reached without the proxy.
- `EMAIL_PASSWORD` is a Cloudflare API token with only the permission "Email Sending: Edit". Turn on Email Sending for the domain first. Without it no emails are sent, and in development they are printed to the console.
- `EMAIL_FROM` is the sender, on that same domain, e.g. `Album Wall <noreply@example.com>`.
- Run `python manage.py collectstatic` to fill `staticfiles/`.

## Testing

### How tests are currently organized

- Django test discovery works for:
  - `accounts/tests.py`
  - `chronology/tests.py`
  - `discovery/tests.py`
  - `critique/tests.py`
  - package tests under `tests/` (e.g. `tests/test_musicbrainz_integration.py`)
- Use Django test runner via `manage.py test`.
- The JavaScript tests in `tests/js/` need only Node: `node --test tests/js/canvas.test.mjs tests/js/clerk.test.mjs`.

### Running tests

PowerShell examples:

```powershell
# run all discovered tests
.\.venv\Scripts\python.exe manage.py test

# run a single module
.\.venv\Scripts\python.exe manage.py test tests.test_musicbrainz_integration -v 2

# run one app's tests
.\.venv\Scripts\python.exe manage.py test chronology -v 2
```

### Verified simple test execution example

- Verified command in this repository:

```powershell
.\.venv\Scripts\python.exe manage.py test tests.test_album_index -v 2
```

- Result at verification time: 8 tests run, `OK`.

### Guidelines for adding new tests

- Prefer Django `TestCase` / `SimpleTestCase` for app logic and view behavior.
- Place tests in existing locations unless there is a clear reason to split:
  - app-local (`<app>/tests.py`) for app-scoped behavior
  - `tests/` package for cross-module integration helpers
- For network-dependent code (`music_brainz_integration.py`, `musicbrainz_mirror.py`), prefer mocking external calls in unit tests to keep tests deterministic and fast.
- Use targeted test runs (`manage.py test path.to.test`) while iterating, then run broader scope before finalizing.

## Additional development/debugging notes

- URL routing is split across:
  - `album_wall/urls.py` (root)
  - `chronology/urls.py` (walls, `api/`, `albums/`)
  - `discovery/urls.py` (`api/walls/<username>/neighbors/`)
  - `critique/urls.py` (`api/walls/<username>/critique/`, `papers/`, `bin/`, and `api/papers/<id>/`)
  - `accounts/urls.py` (`accounts/signup/`, `accounts/profile/`)
- In `album_wall/urls.py`, app `accounts` routes are intentionally included before `django.contrib.auth.urls` under the same `accounts/` prefix.
- Project style is straightforward Django defaults (class-based views, minimal comments). Keep changes small and consistent with existing formatting and naming.