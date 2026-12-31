# Overview

![User Overview](documentation/example_user_page.png)

Album-Wall is a web application that represents a users favorite album per year. The quirk is that you can never remove 
a favorite album. Instead, At all times a users favorite album per year is displayed as a history, representing the changes
in taste as time passes.

Processing the music data is done by the [MusicBrainz](https://musicbrainz.org/) API.

We effectively act as a backend for storing the chronological history of users' favorite albums.

## Running it on your computer

Install [Git](https://git-scm.com/downloads) and [uv](https://docs.astral.sh/uv/getting-started/installation/), then:

```powershell
git clone https://github.com/BendikMann/python-album-wall
cd python-album-wall
uv sync
uv run python manage.py migrate
uv run python manage.py runserver
```

Open http://127.0.0.1:8000/accounts/signup/ and make an account. [Going public](documentation/cloudflare.md) is a separate step.

## Playing on your own network

This shows an address that phones on the same Wi-Fi can open:

```powershell
uv run python serve_local.py
```

If phones can't connect, Windows Firewall is probably blocking port 8000. Set `DJANGO_SECRET_KEY` in `.env` so that people stay logged in after a restart.

## Using a local copy of MusicBrainz

The MusicBrainz website allows one request per second. MusicApp keeps [its own copy of the database](https://github.com/metabrainz/musicbrainz-docker),
which Album-Wall can use instead. Start that copy, and set this before starting Album-Wall (PowerShell):

```powershell
$env:MUSICBRAINZ_DATABASE = "host=127.0.0.1 port=5433 dbname=musicbrainz_db user=musicbrainz password=musicbrainz"
```

- Album-Wall only reads from it.
- Without this setting, or when the database is down or takes longer than 5 seconds, it asks the website instead.
- Covers always come from the [Cover Art Archive](https://coverartarchive.org), because the database doesn't contain them.
- The hourly updates of the copy are [not for commercial use](https://musicbrainz.org/doc/About/Data_License) without an agreement with MetaBrainz.
