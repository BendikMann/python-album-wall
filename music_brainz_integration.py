import datetime
import uuid
from dataclasses import dataclass
from functools import lru_cache
from typing import Optional, Union
from uuid import UUID

import musicbrainzngs

musicbrainzngs.set_useragent("Album-Wall", "0.1", 'Bendik.Mann@outlook.com')


def search_album_titles(query: str, limit=10):
    if not query:
        return []

    parts = query.split('by')
    song = parts[0]
    artist = parts[1] if len(parts) > 1 else ""
    if artist:
        response = musicbrainzngs.search_releases(
            release=song,
            artist=artist,
            limit=limit,
        )
    else:
        response = musicbrainzngs.search_releases(
            release=song,
            limit=limit,
        )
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


@lru_cache(maxsize=128)
def get_release_information(mbid: UUID) -> Union[Release, None]:
    response = musicbrainzngs.get_release_by_id(mbid, ["artists", "media"])
    release = response.get("release", {})
    if not release:
        return None

    raw_date = release.get("date")
    date = _parse_release_date(raw_date)

    return Release(
        release.get("id"),
        release.get("title", "Unknown title"),
        release.get("artist-credit-phrase", "N/A"),
        date,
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


