"""Asks MusicBrainz who made an album and which genres people voted for.

The genres are not in the public domain like the rest: https://musicbrainz.org/doc/About/Data_License
"""
import json
import logging
from math import sqrt

import musicbrainzngs
import psycopg

import music_brainz_integration  # noqa: F401  It sets the name and time limits of the requests.
import musicbrainz_mirror

logger = logging.getLogger(__name__)

# Few albums have many votes, so what people say about the artist counts as well, but less.
ARTIST_WEIGHT = 0.4
GENRES_PER_ALBUM = 8

MIRROR = """
WITH wanted AS (
    SELECT id, artist_credit FROM release_group WHERE gid = %(id)s
    UNION
    SELECT release_group.id, release_group.artist_credit
      FROM release_group_gid_redirect
      JOIN release_group ON release_group.id = release_group_gid_redirect.new_id
     WHERE release_group_gid_redirect.gid = %(id)s
), artists AS (
    SELECT artist.id, artist.gid, artist.name, artist_credit_name.position
      FROM wanted
      JOIN artist_credit_name ON artist_credit_name.artist_credit = wanted.artist_credit
      JOIN artist ON artist.id = artist_credit_name.artist
)
SELECT 'artist' AS kind, gid::text AS id, name, position AS count FROM artists
UNION ALL
SELECT 'album genre', NULL, tag.name, release_group_tag.count
  FROM wanted
  JOIN release_group_tag ON release_group_tag.release_group = wanted.id
  JOIN tag ON tag.id = release_group_tag.tag
  JOIN genre ON genre.name = tag.name
UNION ALL
SELECT 'artist genre', NULL, tag.name, sum(artist_tag.count)
  FROM artists
  JOIN artist_tag ON artist_tag.artist = artists.id
  JOIN tag ON tag.id = artist_tag.tag
  JOIN genre ON genre.name = tag.name
 GROUP BY tag.name
"""


def _parse(response):
    # The library only reads XML, which leaves out the genres. It is still used, because it makes
    # sure that all lookups together stay below the one request per second that MusicBrainz allows.
    if response.lstrip()[:1] == b"{":
        return json.loads(response)
    return musicbrainzngs.musicbrainz.mb_parser_xml(response)


musicbrainzngs.set_parser(_parse)


def find_taste(release_group):
    """Returns the artists and genres of an album. Both are empty when MusicBrainz doesn't know it."""
    return _ask_mirror(release_group) or _ask_website(release_group)


def _ask_mirror(release_group):
    """Returns None when the website should be asked, also because a local copy can lack the genres."""
    if not musicbrainz_mirror.is_configured():
        return None
    try:
        with musicbrainz_mirror._connect() as connection:
            rows = connection.execute(MIRROR, {"id": release_group}).fetchall()
    except psycopg.Error as error:
        logger.warning("Asking the MusicBrainz website for genres, because the local database failed: %s", error)
        return None

    found = {kind: [row for row in rows if row["kind"] == kind] for kind in ("artist", "album genre", "artist genre")}
    genres = _combine(found["album genre"], found["artist genre"])
    if not genres:
        return None
    artists = sorted(found["artist"], key=lambda row: row["count"])
    return [{"id": row["id"], "name": row["name"]} for row in artists], genres


def _ask_website(release_group):
    try:
        response = musicbrainzngs.musicbrainz._mb_request(
            f"release-group/{release_group}", args={"inc": "artist-credits artists genres", "fmt": "json"}
        )
    except musicbrainzngs.ResponseError as error:
        if getattr(error.cause, "code", None) == 404:
            return [], {}
        raise
    artists = [credit["artist"] for credit in response.get("artist-credit", [])]
    return (
        [{"id": artist["id"], "name": artist["name"]} for artist in artists],
        _combine(response.get("genres", []), [genre for artist in artists for genre in artist.get("genres", [])]),
    )


def _combine(album_votes, artist_votes):
    genres = {}
    for votes, weight in ((album_votes, 1), (artist_votes, ARTIST_WEIGHT)):
        # The square root keeps one very popular genre from hiding the others.
        strengths = [(vote["name"], sqrt(vote["count"])) for vote in votes if vote["count"] > 0]
        total = sum(strength for _, strength in strengths)
        for name, strength in strengths:
            genres[name] = genres.get(name, 0) + weight * strength / total
    top = sorted(genres.items(), key=lambda item: (-item[1], item[0]))[:GENRES_PER_ALBUM]
    total = sum(weight for _, weight in top)
    return {name: round(weight / total, 4) for name, weight in top}
