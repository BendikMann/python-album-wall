import datetime
import logging
import re
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Optional, Union
from uuid import UUID

import musicbrainzngs
import psycopg

import musicbrainz_mirror

logger = logging.getLogger(__name__)


class _OpenerWithTimeout:
    def __init__(self, opener):
        self.opener = opener

    def open(self, *args):
        return self.opener.open(*args, timeout=10)


def _read_with_limits(opener, request, body=None, _read=musicbrainzngs.musicbrainz._safe_read):
    return _read(_OpenerWithTimeout(opener), request, body, max_retries=3)


# By default it waits forever for an answer, and keeps trying for a minute. It has no setting for either.
musicbrainzngs.musicbrainz._safe_read = _read_with_limits

musicbrainzngs.set_useragent("Album-Wall", "0.1", 'Bendik.Mann@outlook.com')


def _split_query(query: str) -> list[tuple[str, str]]:
    """The ways to read a query, as (title, artist). "Stand by Me" can be a title, or a title and an artist."""
    searches = [(query, "")]
    if match := re.fullmatch(r"(.+)\s+by\s+(.+)", query, re.IGNORECASE):
        searches.append((match[1], match[2]))
    return searches


def search_album_titles(query: str, limit=10):
    query = query.strip()
    if not query:
        return []

    searches = _split_query(query)
    results = _search_mirror(searches, limit)
    if results is None:
        results = [_search_website(title, artist, limit) for title, artist in searches]

    if len(results) == 1:
        return results[0]

    # An album with exactly this title comes first, then the title and artist, then everything else.
    whole, split = results
    exact = [album for album in whole if _simplify(album["title"]) == _simplify(query)]
    merged = {album["mbid"]: album for album in exact + split + whole}
    return list(merged.values())[:limit]


def _simplify(title: str) -> str:
    return re.sub("[’‘“”'\"]", "", title).replace("‐", "-").lower()


def _search_mirror(searches, limit) -> Optional[list[list[dict]]]:
    """Returns None when the website should be asked instead."""
    if not musicbrainz_mirror.is_configured():
        return None

    try:
        results = musicbrainz_mirror.search_albums(searches, limit)
    except psycopg.Error as error:
        logger.warning("Searching the MusicBrainz website, because the local database failed: %s", error)
        return None

    return [
        [
            {
                "title": row["title"],
                "mbid": row["mbid"],
                "release_group_id": row["release_group_id"],
                "artist": row["artist"],
                "date": _format_date(row),
            }
            for row in rows
        ]
        for rows in results
    ]


def _format_date(row) -> str:
    date = f"{row['date_year']:04}"
    if row["date_month"]:
        date += f"-{row['date_month']:02}"
        if row["date_day"]:
            date += f"-{row['date_day']:02}"
    return date


def _search_website(title: str, artist: str, limit: int) -> list[dict]:
    fields = {"release": title}
    if artist:
        fields["artist"] = artist
    response = musicbrainzngs.search_releases(limit=limit, **fields)
    releases = response.get("release-list", [])

    return [
        {
            "title": release.get("title", "Unknown title"),
            "mbid": release.get("id", ""),
            "release_group_id": release.get("release-group", {}).get("id", ""),
            "artist": ", ".join(
                credit.get("artist", {}).get("name", "")
                for credit in release.get("artist-credit", [])
                if isinstance(credit, dict)
            ) or "Unknown artist",
            "date": release.get("date", ""),
        }
        for release in releases
        if release.get("id") and release.get("date")
    ]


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


def get_releases(mbids: Iterable[UUID]) -> dict[UUID, Release]:
    """
    Looks up several releases at once. The ones that don't exist, or can't be looked up now, are left out.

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
        if release:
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


def get_cover_art(album_id, coverid='front', size=500) -> tuple[bytes, str]:
    try:
        size_int = int(size)
    except (TypeError, ValueError):
        size_int = 500

    size_str = str(size_int)

    try:
        # MusicBrainz/CAA wants the dashes
        album_id = str(uuid.UUID(album_id))
        return musicbrainzngs.get_image(album_id, coverid, size_str), "image/jpeg"
    except Exception:
        return _build_placeholder_cover_art(size_int), "image/svg+xml"


