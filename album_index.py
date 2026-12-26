"""A small search index of the albums people are likely to look for, so that searching while typing is instant.

Finding a common word such as "black" in the local MusicBrainz database reads a large part of it from
disk. This index is made from that database once a week, in the background, and kept in one file.
It has all that a search result needs, because looking up even a few well known albums in the database
can take seconds when they are not in memory yet. Everything still works without it, only slower. The file can be deleted at any time.
"""
import json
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
# Raise this when the tables change, so that older files are made again.
VERSION = 3
COLUMNS = (
    "release_group_id", "mbid", "title", "artist", "album", "release_count", "kinds", "date_year", "date_month", "date_day",
)
# Words from less known albums are misspellings themselves too often to correct anyone with.
SPELLING_ALBUMS = 300_000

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
    return _find(" ".join(f'"{word}"' for word in words) + "*")


def count(words):
    """How many albums search could return if it returned them all."""
    try:
        with _open() as index:
            query = " ".join(f'"{word}"' for word in words) + "*"
            return index.execute("SELECT count(*) FROM words WHERE words MATCH ?", (query,)).fetchone()[0]
    except sqlite3.Error:
        return 0


def search_misspelled(words):
    """Like search, but every word may also be one that is written almost the same."""
    try:
        with _open() as index:
            spellings = [[word, *_similar_words(index, word)] for word in words]
    except sqlite3.Error:
        return None
    if all(len(ways) == 1 for ways in spellings):
        return []
    return _find(" AND ".join("(" + " OR ".join(f'"{way}"' for way in ways) + ")" for ways in spellings))


def _similar_words(index, word):
    if len(word) < 4 or not word.isalpha():
        return []
    # People rarely get the first letter wrong, and it keeps the comparing short.
    most = 1 if len(word) < 6 else 2
    letters = set(word)
    similar = []
    for (other,) in index.execute(
        "SELECT word FROM spelling WHERE initial = ? AND length BETWEEN ? AND ? ORDER BY best",
        (word[0], len(word) - most, len(word) + most),
    ):
        if len(letters ^ set(other)) <= 2 * most and other != word:
            distance = _distance(word, other)
            if distance <= most:
                similar.append((distance, len(similar), other))
    return [other for _, _, other in sorted(similar)[:12]]


def _distance(one, other):
    """How many letters to add, drop, change or swap with their neighbor."""
    rows = [list(range(len(other) + 1))]
    for i, letter in enumerate(one, 1):
        row = [i]
        for j, wanted in enumerate(other, 1):
            cost = min(rows[-1][j] + 1, row[-1] + 1, rows[-1][j - 1] + (letter != wanted))
            if i > 1 and j > 1 and letter == other[j - 2] and one[i - 2] == wanted:
                cost = min(cost, rows[-2][j - 2] + 1)
            row.append(cost)
        rows.append(row)
    return rows[-1][-1]


def _open():
    if not settings.ALBUM_INDEX.exists():
        raise sqlite3.OperationalError("There is no index yet.")
    return closing(sqlite3.connect(f"{settings.ALBUM_INDEX.as_uri()}?mode=ro", uri=True))


def _find(query):
    if not settings.ALBUM_INDEX.exists():
        return None
    try:
        with _open() as index:
            # Albums are numbered from the best known one on, so this stops early for common words.
            rows = index.execute(
                f"SELECT {', '.join(f'albums.{column}' for column in COLUMNS)} "
                "FROM words JOIN albums ON albums.id = words.rowid "
                "WHERE words MATCH ? ORDER BY words.rowid LIMIT ?", (query, CANDIDATES),
            ).fetchall()
    except sqlite3.Error as error:
        logger.warning("Could not search the album index: %s", error)
        return None
    albums = [dict(zip(COLUMNS, row)) for row in rows]
    for album in albums:
        album["kinds"] = json.loads(album["kinds"])
    return albums


def prepare():
    """Starts making the index if it is missing or old. Returns at once."""
    if not musicbrainz_mirror.is_configured() or not settings.LOAD_ALBUMS_IN_BACKGROUND:
        return
    try:
        age = time.time() - settings.ALBUM_INDEX.stat().st_mtime
        with _open() as index:
            if age < RENEW_AFTER and index.execute("PRAGMA user_version").fetchone()[0] == VERSION:
                return
    except (FileNotFoundError, sqlite3.Error):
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
    first_seen = {}
    with closing(sqlite3.connect(partial)) as index:
        index.executescript(
            "PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;"
            f"CREATE TABLE albums (id INTEGER PRIMARY KEY, {', '.join(COLUMNS)});"
            "CREATE TABLE spelling (initial TEXT, length INTEGER, best INTEGER, word TEXT,"
            " PRIMARY KEY (initial, length, best, word)) WITHOUT ROWID;"
            "CREATE VIRTUAL TABLE words USING fts5(title, artist, content='', prefix='1 2 3');"
        )
        for rows in musicbrainz_mirror.known_albums():
            numbered = list(enumerate(rows, count + 1))
            index.executemany(
                f"INSERT INTO albums VALUES (?{', ?' * len(COLUMNS)})",
                ((number, *(json.dumps(row[column]) if column == "kinds" else row[column] for column in COLUMNS))
                 for number, row in numbered),
            )
            index.executemany(
                "INSERT INTO words (rowid, title, artist) VALUES (?, ?, ?)",
                ((number, " ".join(words_of(row["title"])), " ".join(words_of(row["artist"])))
                 for number, row in numbered),
            )
            for number, row in numbered:
                if number <= SPELLING_ALBUMS:
                    for word in words_of(f"{row['title']} {row['artist']}"):
                        first_seen.setdefault(word, number)
            count += len(rows)
        index.executemany(
            "INSERT INTO spelling VALUES (?, ?, ?, ?)",
            ((word[0], len(word), number, word) for word, number in first_seen.items() if len(word) > 2 and word.isalpha()),
        )
        index.execute(f"PRAGMA user_version = {VERSION}")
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
