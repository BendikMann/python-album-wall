import datetime
import uuid
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from typing import Union
from uuid import UUID

from django.core.files.base import ContentFile
import musicbrainzngs

musicbrainzngs.set_useragent("Album-Wall", "0.1", 'https://stanzas.org')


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
    date: datetime.datetime

    pass

@lru_cache(maxsize=128)
def get_release_information(mbid: UUID) -> Union[Release, None]:
    response = musicbrainzngs.get_release_by_id(mbid, ["artists", "media"])
    release = response.get("release", {})
    if not release:
        return None

    raw_date = release.get("date")

    try:
        date = datetime.datetime.fromisoformat(raw_date)
    except:
        date = datetime.datetime.strptime(raw_date, "%Y")

    return Release( release.get("id"), release.get("title", "Unknown title"), release.get("artist-credit-phrase", "N/A"), date)



def get_cover_art(album_id, coverid='front', size=500) -> bytes:
    size = str(size)
    album_id = str(uuid.UUID(album_id))
    return musicbrainzngs.get_image(album_id, coverid, size)


