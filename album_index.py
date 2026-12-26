"""A small search index of the albums people are likely to look for, so that searching while typing is instant.

Finding a common word such as "black" in the local MusicBrainz database reads a large part of it from
disk. This index is made from that database once a week, in the background, and kept in one file.
Everything still works without it, only slower. The file can be deleted at any time.
"""
import logging
import re
import sqlite3
import threading
import time
import unicodedata
from contextlib import closing

import psycopg
from django.conf import settings

import musicbrainz_mirror

logger = logging.getLogger(__name__)

RENEW_AFTER = 7 * 24 * 60 * 60
RETRY_AFTER = 10 * 60
# How many of the best known albums with these words are compared with each other.
CANDIDATES = 200

_building = threading.Lock()
_last_failure = None


def words_of(text):
    """The words as they are compared: without case, accents and quotes, so that "who's" is "whos"."""
    text = re.sub("[’‘“”'\"]", "", unicodedata.normalize("NFKD", text.casefold()))
    text = "".join(character for character in text if not unicodedata.combining(character))
    return re.findall(r"[^\W_]+", text)


def search(words):
    """Returns the release groups with all these words in the title or artist, best known first.

    The last word may be unfinished. Returns None when there is no index.
    """
    if not words:
        return []
    if not settings.ALBUM_INDEX.exists():
        return None
    query = " ".join(f'"{word}"' for word in words) + "*"
    try:
        with closing(sqlite3.connect(f"{settings.ALBUM_INDEX.as_uri()}?mode=ro", uri=True)) as index:
            # Albums are numbered from the best known one on, so this stops early for common words.
            rows = index.execute(
                "SELECT albums.gid, albums.title, albums.artist, albums.album, albums.release_count "
                "FROM words JOIN albums ON albums.id = words.rowid "
                "WHERE words MATCH ? ORDER BY words.rowid LIMIT ?", (query, CANDIDATES),
            ).fetchall()
    except sqlite3.Error as error:
        logger.warning("Could not search the album index: %s", error)
        return None
    return [
        dict(zip(("release_group_id", "title", "artist", "album", "release_count"), row)) for row in rows
    ]


def prepare():
    """Starts making the index if it is missing or old. Returns at once."""
    if not musicbrainz_mirror.is_configured() or not settings.LOAD_ALBUMS_IN_BACKGROUND:
        return
    try:
        if time.time() - settings.ALBUM_INDEX.stat().st_mtime < RENEW_AFTER:
            return
    except FileNotFoundError:
        pass
    if _last_failure is not None and time.monotonic() - _last_failure < RETRY_AFTER:
        return
    if _building.acquire(blocking=False):
        threading.Thread(target=_build_and_release, name="album-index", daemon=True).start()


def _build_and_release():
    global _last_failure
    try:
        started = time.monotonic()
        count = build()
        _last_failure = None
        logger.info("Indexed %s albums in %.0f seconds", count, time.monotonic() - started)
    except (psycopg.Error, sqlite3.Error, OSError):
        _last_failure = time.monotonic()
        logger.exception("Could not make the album index, so trying again later")
    finally:
        _building.release()


def build():
    target = settings.ALBUM_INDEX
    partial = target.with_suffix(".partial")
    partial.unlink(missing_ok=True)
    count = 0
    with closing(sqlite3.connect(partial)) as index:
        index.executescript(
            "PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;"
            "CREATE TABLE albums (id INTEGER PRIMARY KEY, gid TEXT, title TEXT, artist TEXT, album INTEGER,"
            " release_count INTEGER);"
            "CREATE VIRTUAL TABLE words USING fts5(title, artist, content='', prefix='1 2 3');"
        )
        for rows in musicbrainz_mirror.known_albums():
            numbered = list(enumerate(rows, count + 1))
            index.executemany(
                "INSERT INTO albums VALUES (?, ?, ?, ?, ?, ?)",
                ((number, row["gid"], row["title"], row["artist"], row["album"], row["release_count"])
                 for number, row in numbered),
            )
            index.executemany(
                "INSERT INTO words (rowid, title, artist) VALUES (?, ?, ?)",
                ((number, " ".join(words_of(row["title"])), " ".join(words_of(row["artist"])))
                 for number, row in numbered),
            )
            count += len(rows)
        index.commit()
    _replace(partial, target)
    return count


def _replace(partial, target):
    # Windows refuses this while a search is reading the old file.
    for _ in range(40):
        try:
            partial.replace(target)
            return
        except PermissionError:
            time.sleep(0.25)
    partial.replace(target)
