import datetime
import hashlib
import logging
import math
import re
import threading
import unicodedata
import uuid
from collections.abc import Iterable
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from typing import NamedTuple, Optional, Union
from uuid import UUID

import musicbrainzngs
import psycopg
from django.core.cache import cache

import album_index
import musicbrainz_mirror

logger = logging.getLogger(__name__)


class _Limits(threading.local):
    tries, timeout = 3, 10


_limits = _Limits()


@contextmanager
def _hurry():
    """For questions to the website that can do without an answer."""
    _limits.tries, _limits.timeout = 1, 2
    try:
        yield
    finally:
        _limits.tries, _limits.timeout = _Limits.tries, _Limits.timeout


class _OpenerWithTimeout:
    def __init__(self, opener):
        self.opener = opener

    def open(self, *args):
        return self.opener.open(*args, timeout=_limits.timeout)


def _read_with_limits(opener, request, body=None, _read=musicbrainzngs.musicbrainz._safe_read):
    return _read(_OpenerWithTimeout(opener), request, body, max_retries=_limits.tries)


# By default it waits forever for an answer, and keeps trying for a minute. It has no setting for either.
musicbrainzngs.musicbrainz._safe_read = _read_with_limits

musicbrainzngs.set_useragent("Album-Wall", "0.1", 'Bendik.Mann@outlook.com')


# Singles have no place on a wall of albums. Well known albums come first, and those have many releases.
_ALBUMS = "-primarytype:single primarytype:album^4 releases:[8 TO *]^4 releases:[25 TO *]^8"


# With fewer than this many well known albums, one that hardly anybody knows may be meant.
ENOUGH = 5

_website_line = threading.Lock()


class Superseded(Exception):
    """Whoever asked is already searching for something else."""


class Ticket:
    """Lets a newer search stop an older one."""

    def __init__(self):
        self.is_cancelled = False
        self.on_cancel = None

    def cancel(self):
        self.is_cancelled = True
        if stop := self.on_cancel:
            try:
                stop(timeout=2)
            except psycopg.Error:
                pass  # It had just finished.

    def check(self):
        if self.is_cancelled:
            raise Superseded


class Found(NamedTuple):
    albums: list[dict]
    # False when a search that isn't for typing may find more.
    finished: bool = True
    # True when nothing has the words that were written, and these are only spelled almost like them.
    guessed: bool = False
    # How many albums have the words, which can be far more than are returned.
    total: int = 0


def search_albums(query: str, limit=24, typing=False, ticket=None) -> Found:
    """Finds albums by title, artist or both, also when the last word is not finished yet.

    While someone is typing only the fast index is used if there is a local database, so that half
    a word doesn't start a slow search.
    """
    ticket = ticket or Ticket()
    query = " ".join(query.split())
    if not query:
        return Found([])

    has_mirror = musicbrainz_mirror.is_configured()
    known = _search_index(query) if has_mirror else []
    if len(known) >= ENOUGH:
        return _found(known, query, limit, total=album_index.count(album_index.words_of(query)))
    if typing and has_mirror:
        return _found(known, query, limit, finished=False)

    ticket.check()
    unknown = _search_mirror(query, limit, ticket) if has_mirror else None
    ticket.check()
    if rows := known + (unknown or []):
        return _found(rows, query, limit)
    if has_mirror:
        similar = _search_index(query, misspelled=True)
        if similar:
            return _found(similar, query, limit, guessed=True)
    if unknown is None:
        albums = _search_website(query, limit, ticket)
    else:
        # The local database has looked too, so the website rarely knows more. It is not worth much waiting.
        try:
            with _hurry():
                albums = _search_website(query, limit, ticket)
        except musicbrainzngs.WebServiceError as error:
            logger.info("The website could not say if it has more: %s", error)
            albums = []
    return Found(albums, total=len(albums))


def _found(rows: list[dict], query: str, limit: int, total=0, **more) -> Found:
    albums = _as_albums(rows, query, limit)
    return Found(albums, total=max(total, len(albums)), **more)


def _search_index(query: str, misspelled=False) -> list[dict]:
    album_index.prepare()
    words = album_index.words_of(query)
    if misspelled:
        return album_index.search_misspelled(words) or []
    found = album_index.search(words) or []
    if "by" in words[1:-1] and len(found) < ENOUGH:
        found += album_index.search([word for word in words if word != "by"]) or []
    return found


def _score(row: dict, words: list[str]) -> float:
    """Well known albums come first, and those with exactly the title or artist that was written."""
    score = math.log2(max(row["release_count"], 1)) + 2 * bool(row["album"])
    for name in (row["title"], row["artist"]):
        part = album_index.words_of(name)
        # Either one can come first: "ok computer radiohead" or "radiohead ok computer".
        if part and part in (words[:len(part)], words[-len(part):]):
            score += 3
    return score


def _as_albums(rows: list[dict], query: str, limit: int) -> list[dict]:
    words = album_index.words_of(query)
    unique = {row["release_group_id"]: row for row in rows}
    best = sorted(unique.values(), key=lambda row: -_score(row, words))[:limit]
    return [
        {
            "title": row["title"],
            "mbid": row["mbid"],
            "release_group_id": row["release_group_id"],
            "artist": row["artist"],
            "date": _format_date(row),
            "kinds": row["kinds"],
        }
        for row in best
    ]


def _split_query(query: str) -> list[tuple[str, str]]:
    """The ways to read a query, as (title, artist). "Stand by Me" can be a title, or a title and an artist."""
    searches = [(query, ""), ("", query)]
    if match := re.fullmatch(r"(.+)\s+by\s+(.+)", query, re.IGNORECASE):
        searches.append((match[1], match[2]))
    return searches


# On their own these fit hundreds of thousands of names, which is slow and says nothing.
_LITTLE_WORDS = {"a", "an", "and", "in", "of", "the", "to"}


def _guess_splits(query: str) -> list[tuple[str, str]]:
    """Every place where the title can end and the artist begin, or the other way around: "ok computer radiohead".

    Artists with short names come first, because long queries may run out of time.
    """
    words = query.split()
    guesses = []
    for length in range(1, len(words)):
        guesses.append((" ".join(words[:-length]), " ".join(words[-length:])))
        guesses.append((" ".join(words[length:]), " ".join(words[:length])))
    return [
        guess for guess in guesses if not any(_LITTLE_WORDS.issuperset(part.lower().split()) for part in guess)
    ]


def _search_mirror(query: str, limit: int, ticket: Ticket) -> Optional[list[dict]]:
    """Returns None when the local database can't answer."""
    try:
        results = musicbrainz_mirror.search_albums(_split_query(query), limit, _guess_splits(query), ticket)
    except psycopg.Error as error:
        if not ticket.is_cancelled:
            logger.warning("Searching the MusicBrainz website, because the local database failed: %s", error)
        return None
    return [row for rows in results for row in rows]


def _format_date(row) -> str:
    date = f"{row['date_year']:04}"
    if row["date_month"]:
        date += f"-{row['date_month']:02}"
        if row["date_day"]:
            date += f"-{row['date_day']:02}"
    return date


def _search_website(query: str, limit: int, ticket: Ticket) -> list[dict]:
    key = "website-search-" + hashlib.sha256(f"{limit} {query}".encode()).hexdigest()
    albums = cache.get(key)
    if albums is None:
        # It allows one request per second. Searches that were given up while they waited are skipped.
        with _website_line:
            ticket.check()
            albums = _ask_website(query, limit)
        cache.set(key, albums, 60 * 60)
    return albums


def _ask_website(query: str, limit: int) -> list[dict]:
    response = musicbrainzngs.search_release_groups(query=_website_query(query), limit=limit)
    albums = []
    for group in response.get("release-group-list", []):
        releases = group.get("release-list", [])
        date = group.get("first-release-date", "")
        if not releases or not _parse_release_date(date):
            continue
        official = [release for release in releases if release.get("status") == "Official"]
        albums.append({
            "title": group.get("title", "Unknown title"),
            "mbid": (official or releases)[0]["id"],
            "release_group_id": group["id"],
            "artist": group.get("artist-credit-phrase") or "Unknown artist",
            "date": date,
            "kinds": [
                kind for kind in (group.get("primary-type"), *group.get("secondary-type-list", [])) if kind
            ],
        })
    return albums


def _website_query(query: str) -> str:
    """Every word has to be in the title or in the artist's name."""
    words = query.split()
    parts = []
    for number, word in enumerate(words, 1):
        quoted = word.replace("\\", "").replace('"', "")
        if not any(character.isalnum() for character in quoted):
            continue
        ways = [f'releasegroup:"{quoted}"', f'artistname:"{quoted}"']
        if number == len(words) and quoted.isalnum():
            # It may still be half a word. Unlike whole words, these are compared letter by letter.
            start = "".join(
                character for character in unicodedata.normalize("NFKD", quoted.lower())
                if not unicodedata.combining(character)
            )
            ways += [f"releasegroup:{start}*", f"artistname:{start}*"]
        required = "" if word.lower() == "by" else "+"
        parts.append(f"{required}({' OR '.join(ways)})")
    return " ".join([*parts, _ALBUMS])


@dataclass
class Release:
    id: str
    title: str
    artist: str
    date: Optional[datetime.datetime]
    release_group: Optional[str] = None


def _parse_release_date(raw_date) -> Optional[datetime.datetime]:
    if raw_date is None:
        return None

    if isinstance(raw_date, datetime.datetime):
        return raw_date

    if isinstance(raw_date, datetime.date):
        return datetime.datetime.combine(raw_date, datetime.time.min)

    raw_date = str(raw_date).strip()
    if not raw_date:
        return None

    parts = raw_date.split("-")

    try:
        year = int(parts[0])
        month = int(parts[1]) if len(parts) > 1 and parts[1] else 1
        day = int(parts[2]) if len(parts) > 2 and parts[2] else 1
        return datetime.datetime(year, month, day)
    except (TypeError, ValueError):
        return None


def _build_placeholder_cover_art(size: int) -> bytes:
    return (
        f"""<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">
  <rect width="100%" height="100%" rx="{max(12, size // 24)}" fill="#eef2f7"/>
  <rect x="{size * 0.14}" y="{size * 0.14}" width="{size * 0.72}" height="{size * 0.72}" rx="{max(10, size // 30)}" fill="#dbe3ef" stroke="#b8c2d3" stroke-width="{max(2, size // 120)}"/>
  <circle cx="{size * 0.5}" cy="{size * 0.42}" r="{size * 0.09}" fill="#9aa7bc"/>
  <path d="M {size * 0.28} {size * 0.72} C {size * 0.38} {size * 0.57}, {size * 0.62} {size * 0.57}, {size * 0.72} {size * 0.72}" fill="none" stroke="#9aa7bc" stroke-width="{max(3, size // 90)}" stroke-linecap="round"/>
  <text x="50%" y="{size * 0.84}" text-anchor="middle" font-family="Arial, sans-serif" font-size="{max(14, size // 14)}" fill="#5f6b7d">Cover not found</text>
</svg>"""
    ).encode("utf-8")


def get_releases(mbids: Iterable[UUID]) -> dict[UUID, Optional[Release]]:
    """
    Looks up several releases at once. The ones that can't be looked up now are left out, and the ones
    that MusicBrainz says don't exist are None.

    The date is when the album first came out, also when the release is a later edition of it.
    """
    mbids = list(dict.fromkeys(mbids))
    releases = _get_from_mirror(mbids)

    # Also asks for what the local database doesn't have yet, because it is up to an hour behind.
    for mbid in mbids:
        if mbid in releases:
            continue
        try:
            release = _get_from_website(mbid)
        except musicbrainzngs.WebServiceError as error:
            # It has already been tried several times, so doing that for the others would take minutes.
            logger.warning("Could not look up release %s, so skipping the rest: %s", mbid, error)
            break
        releases[mbid] = release

    return releases


def get_release_information(mbid: UUID) -> Union[Release, None]:
    """Looks up one release. Use get_releases for more than one."""
    return _get_from_mirror([mbid]).get(mbid) or _get_from_website(mbid)


def _get_from_mirror(mbids: list[UUID]) -> dict[UUID, Release]:
    if not mbids or not musicbrainz_mirror.is_configured():
        return {}

    try:
        rows = musicbrainz_mirror.get_releases(mbids)
    except psycopg.Error as error:
        logger.warning("Asking the MusicBrainz website, because the local database failed: %s", error)
        return {}

    return {
        row["requested"]: Release(
            row["id"],
            row["title"],
            row["artist"],
            _parse_release_date(_format_date(row)) if row["date_year"] else None,
            row["release_group_id"],
        )
        for row in rows
    }


@lru_cache(maxsize=128)
def _get_from_website(mbid: UUID) -> Union[Release, None]:
    try:
        response = musicbrainzngs.get_release_by_id(mbid, ["artists", "media", "release-groups"])
    except musicbrainzngs.ResponseError as error:
        if getattr(error.cause, "code", None) == 404:
            return None
        raise

    release = response.get("release", {})
    if not release:
        return None

    first_date = release.get("release-group", {}).get("first-release-date")
    date = _parse_release_date(first_date) or _parse_release_date(release.get("date"))

    return Release(
        release.get("id"),
        release.get("title", "Unknown title"),
        release.get("artist-credit-phrase", "N/A"),
        date,
        release.get("release-group", {}).get("id"),
    )


# What the Cover Art Archive has. Anything else would become part of the address that is asked for.
_COVER_SIZES = (250, 500, 1200)
_COVER_IDS = re.compile(r"front|back|\d{1,20}")


def get_cover_art(album_id, coverid='front', size=500) -> tuple[bytes, str]:
    try:
        size_int = int(size)
    except (TypeError, ValueError):
        size_int = 500
    if size_int not in _COVER_SIZES:
        size_int = 500

    try:
        if not _COVER_IDS.fullmatch(str(coverid)):
            raise ValueError("There is no such image of a release.")
        # MusicBrainz/CAA wants the dashes
        album_id = str(uuid.UUID(str(album_id)))
        return musicbrainzngs.get_image(album_id, coverid, str(size_int)), "image/jpeg"
    except Exception:
        return _build_placeholder_cover_art(size_int), "image/svg+xml"
