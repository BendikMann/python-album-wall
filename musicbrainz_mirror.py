"""Album lookups in a local copy of the MusicBrainz database, such as the one that MusicApp runs.

Set MUSICBRAINZ_DATABASE to use it. The functions raise psycopg.Error when it can't answer.
"""
import time

import psycopg
from django.conf import settings
from psycopg.rows import dict_row

# The updates of the mirror break if anything in it changes, so the connection is read-only.
# A first search for a common word can take many seconds. After the timeout the website is faster.
OPTIONS = (
    "-c default_transaction_read_only=on -c search_path=musicbrainz,public "
    "-c jit=off -c statement_timeout=5000"
)

GUESSING_SECONDS = 1
# An album with this many releases is not a namesake that nobody meant.
WELL_KNOWN = 5

# MusicBrainz mostly uses typographic punctuation, and people type the plain kind. Some titles leave it out.
_TYPOGRAPHIC = str.maketrans("'-", "’‐")
_PLAIN = str.maketrans("’‘“”‐", "''\"\"-")
_WITHOUT_QUOTES = str.maketrans("", "", "'\"")

# One result per album, with its first official release and the date the album first came out. The best known albums have the most releases.
SEARCH = """
WITH hits AS (
    SELECT release_group.id, release_group.gid, release_group.name, artist_credit.name AS artist,
           lower(translate(release_group.name, '‐’‘“”''"', '-')) = lower(%(title_without_quotes)s) AS exact,
           coalesce(release_group.type = 1, false) AS album, release_group_primary_type.name::text AS primary_kind,
           release_group_meta.release_count, release_group_meta.first_release_date_year AS date_year,
           release_group_meta.first_release_date_month AS date_month, release_group_meta.first_release_date_day AS date_day
      FROM release_group
      JOIN artist_credit ON artist_credit.id = release_group.artist_credit
      JOIN release_group_meta ON release_group_meta.id = release_group.id
      LEFT JOIN release_group_primary_type ON release_group_primary_type.id = release_group.type
     WHERE release_group.type IS DISTINCT FROM 2 -- singles
       AND (%(title)s = '' OR mb_simple_tsvector(release_group.name)
           @@ (plainto_tsquery('mb_simple', %(title)s) || plainto_tsquery('mb_simple', %(title_typographic)s)
               || plainto_tsquery('mb_simple', %(title_without_quotes)s)))
       AND (%(artist)s = '' OR mb_simple_tsvector(artist_credit.name)
           @@ (plainto_tsquery('mb_simple', %(artist)s) || plainto_tsquery('mb_simple', %(artist_typographic)s)
               || plainto_tsquery('mb_simple', %(artist_without_quotes)s)))
), top AS (
    -- More than asked for, because albums without a date are left out below.
    SELECT * FROM hits ORDER BY exact DESC, album DESC, release_count DESC, id LIMIT %(limit)s * 3
)
SELECT top.name AS title, top.artist, top.gid::text AS release_group_id, first.gid::text AS mbid,
       top.exact, top.album, top.release_count,
       array_remove(top.primary_kind || ARRAY(
           SELECT kind.name::text
             FROM release_group_secondary_type_join AS link
             JOIN release_group_secondary_type AS kind ON kind.id = link.secondary_type
            WHERE link.release_group = top.id ORDER BY kind.id), NULL) AS kinds,
       coalesce(top.date_year, first.date_year) AS date_year,
       CASE WHEN top.date_year IS NULL THEN first.date_month ELSE top.date_month END AS date_month,
       CASE WHEN top.date_year IS NULL THEN first.date_day ELSE top.date_day END AS date_day
  FROM top
 CROSS JOIN LATERAL (
    SELECT release.gid, release_event.date_year, release_event.date_month, release_event.date_day
      FROM release
      JOIN release_event ON release_event.release = release.id
     WHERE release.release_group = top.id AND release_event.date_year IS NOT NULL
     ORDER BY coalesce(release.status = 1, false) DESC, release_event.date_year,
              release_event.date_month NULLS LAST, release_event.date_day NULLS LAST, release.id
     LIMIT 1) AS first
 ORDER BY top.exact DESC, top.album DESC, top.release_count DESC, top.id
 LIMIT %(limit)s
"""

# Releases that were merged into another one keep their old id in release_gid_redirect.
RELEASES = """
SELECT wanted.gid AS requested, release.gid::text AS id, release.name AS title, artist_credit.name AS artist,
       release_group.gid::text AS release_group_id,
       coalesce(release_group_meta.first_release_date_year, own.date_year) AS date_year,
       CASE WHEN release_group_meta.first_release_date_year IS NULL
            THEN own.date_month ELSE release_group_meta.first_release_date_month END AS date_month,
       CASE WHEN release_group_meta.first_release_date_year IS NULL
            THEN own.date_day ELSE release_group_meta.first_release_date_day END AS date_day
  FROM unnest(%(mbids)s::uuid[]) AS wanted (gid)
  LEFT JOIN release_gid_redirect ON release_gid_redirect.gid = wanted.gid
  LEFT JOIN release AS current ON current.gid = wanted.gid
  JOIN release ON release.id = coalesce(current.id, release_gid_redirect.new_id)
  JOIN artist_credit ON artist_credit.id = release.artist_credit
  JOIN release_group ON release_group.id = release.release_group
  JOIN release_group_meta ON release_group_meta.id = release_group.id
  LEFT JOIN LATERAL (
    SELECT * FROM release_event
     WHERE release_event.release = release.id AND release_event.date_year IS NOT NULL
     ORDER BY release_event.date_year, release_event.date_month NULLS LAST, release_event.date_day NULLS LAST
     LIMIT 1) AS own ON true
"""


def is_configured():
    return bool(settings.MUSICBRAINZ_DATABASE)


def _connect():
    return psycopg.connect(
        settings.MUSICBRAINZ_DATABASE, options=OPTIONS, connect_timeout=2, row_factory=dict_row, autocommit=True
    )


def search_albums(searches, limit, guesses=()):
    """Returns the rows for each (title, artist) in searches and guesses. Either one can be empty.

    Guesses are left out when a well known album has exactly the title. Otherwise they get
    GUESSING_SECONDS together, and the ones that take longer have no rows.
    """
    with _connect() as connection:
        results = [_search(connection, title, artist, limit) for title, artist in searches]
        if any(row["exact"] and row["release_count"] >= WELL_KNOWN for rows in results for row in rows):
            return results
        end = time.monotonic() + GUESSING_SECONDS
        for title, artist in guesses:
            left = int((end - time.monotonic()) * 1000)
            rows = []
            if left > 0:
                connection.execute("SELECT set_config('statement_timeout', %s, false)", [str(left)])
                try:
                    rows = _search(connection, title, artist, limit)
                except psycopg.errors.QueryCanceled:
                    pass
            results.append(rows)
        return results


def _search(connection, title, artist, limit):
    title, artist = title.translate(_PLAIN), artist.translate(_PLAIN)
    return connection.execute(SEARCH, {
        "title": title,
        "title_typographic": title.translate(_TYPOGRAPHIC),
        "title_without_quotes": title.translate(_WITHOUT_QUOTES),
        "artist": artist,
        "artist_typographic": artist.translate(_TYPOGRAPHIC),
        "artist_without_quotes": artist.translate(_WITHOUT_QUOTES),
        "limit": limit,
    }).fetchall()


def get_releases(mbids):
    """Returns the rows of the releases that exist. `requested` is the id that was asked for."""
    with _connect() as connection:
        return connection.execute(RELEASES, {"mbids": list(mbids)}).fetchall()
