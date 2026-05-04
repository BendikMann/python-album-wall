import datetime
import uuid
from dataclasses import dataclass
from io import BytesIO
from typing import Union
from uuid import UUID

from django.core.files.base import ContentFile
import musicbrainzngs

musicbrainzngs.set_useragent("Album-Wall", "0.1", 'https://stanzas.org')


def search_album_titles(query, limit=10):
    if not query:
        return []

    response = musicbrainzngs.search_releases(
        release=query,
        limit=limit,
    )
    releases = response.get("release-list", [])

    return [
        {
            "title": release.get("title", "Unknown title"),
            "mbid": release.get("id", ""),
            "artist": ", ".join(
                credit.get("artist", {}).get("name", "")
                for credit in release.get("artist-credit", [])
                if isinstance(credit, dict)
            ) or "Unknown artist",
            "date": release.get("date", ""),
        }
        for release in releases
        if release.get("id")
    ]
@dataclass
class Release:
    id: str
    title: str
    artist: str
    date: datetime.datetime

    pass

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


