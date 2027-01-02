"""Fills in Album rows from MusicBrainz and the Cover Art Archive, in the background.

It runs in a thread of the web server, so nothing else has to be started. What a restart
interrupts is picked up again when someone looks at a wall with that album.
"""
import logging
import threading
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta

from django.conf import settings
from django.db import connection
from django.db.models import Q
from django.utils import timezone
from musicbrainzngs import WebServiceError

import music_brainz_integration
from chronology import cover_art, cover_design, editions
from chronology.models import Album, FavoriteAlbum

logger = logging.getLogger(__name__)

RETRY_AFTER = timedelta(minutes=5)
# An album that MusicBrainz doesn't have may still be added there, but rarely.
RETRY_MISSING_AFTER = timedelta(hours=1)

# Lookups decide where an album goes, so they don't wait behind the downloads of scans.
_lookups = ThreadPoolExecutor(max_workers=1, thread_name_prefix="album-lookup")
_details = ThreadPoolExecutor(max_workers=1, thread_name_prefix="album-details")
_queued = {}
_lock = threading.Lock()


def get_albums(favorites, timeout=5):
    """Returns the Album of each favorite, by release id.

    Albums that were never looked up are looked up now, for at most `timeout` seconds.
    """
    releases = {favorite.release: favorite.release_group for favorite in favorites}
    albums = Album.objects.in_bulk(list(releases))
    missing = [
        Album(release=release, release_group=group) for release, group in releases.items() if release not in albums
    ]
    if missing:
        Album.objects.bulk_create(missing, ignore_conflicts=True)
        albums.update({album.release: album for album in missing})

    due = [album for album in albums.values() if _is_due(album)]
    to_look_up = [album.release for album in due if not album.looked_up]
    if to_look_up:
        _run(_lookups, look_up_and_continue, to_look_up, timeout)
        albums = Album.objects.in_bulk(list(releases))
    for album in due:
        if album.looked_up:
            _run(_details, load_details, album.release)
    return albums


def _is_due(album):
    if album.looked_up and album.details_loaded:
        return False
    wait = RETRY_MISSING_AFTER if album.missing else RETRY_AFTER
    return album.last_failure is None or album.last_failure < timezone.now() - wait


def _run(pool, function, argument, timeout=0):
    if not settings.LOAD_ALBUMS_IN_BACKGROUND:
        function(argument)
        return

    key = (function.__name__, str(argument))
    with _lock:
        future = _queued.get(key)
        if future is None:
            future = _queued[key] = pool.submit(_run_in_thread, key, function, argument)
    if timeout:
        wait([future], timeout)


def _run_in_thread(key, function, argument):
    try:
        function(argument)
    except Exception:
        logger.exception("Loading albums failed: %s", key)
    finally:
        with _lock:
            _queued.pop(key, None)
        connection.close()


def look_up_and_continue(releases):
    look_up(releases)
    # The visitor may not be waiting any more, so don't leave the details for the next visit.
    for album in Album.objects.filter(pk__in=releases, looked_up=True, details_loaded=False):
        _run(_details, load_details, album.release)


def look_up(releases):
    """Finds the title, artist and date. This is all that an album needs to get its place on a wall."""
    # In small groups, so that a large wall fills up while the rest is still being looked up.
    for start in range(0, len(releases), 10):
        _look_up_group(releases[start:start + 10])


def _look_up_group(releases):
    found = music_brainz_integration.get_releases(releases)
    for release in releases:
        info = found.get(release)
        unknown = Album.objects.filter(release=release, looked_up=False)
        if info is None:
            # Left out means that MusicBrainz couldn't be asked. None is its answer that there is no such release.
            missing = release in found
            if unknown.update(last_failure=timezone.now(), missing=missing) and missing:
                # Saved while the answer was late, or sent by a script. It would be an album without a place forever.
                for favorite in FavoriteAlbum.objects.filter(release=release):
                    favorite.delete(never_existed=True)
            continue
        if info.release_group:
            # The browser sent the first value, so correct it.
            unknown.update(release_group=info.release_group)
            FavoriteAlbum.objects.filter(release=release).update(release_group=info.release_group)
        unknown.update(
            title=info.title[:1000],
            artist=info.artist[:1000],
            released=info.date.date() if info.date else None,
            palette=cover_design.palette_from_text(f"{info.artist} {info.title}"),
            looked_up=True,
            missing=False,
            last_failure=None,
        )


def load_details(release):
    """Finds the discs, the sleeve and the scans. The front comes first, because walls show it the most."""
    album = Album.objects.get(release=release)
    if not album.looked_up:
        return

    # Each step can work while another one's website is down.
    failures = []
    for step in (_load_front, _load_edition_and_scans):
        try:
            step(album)
        except (WebServiceError, cover_art.CoverArtError) as error:
            logger.warning("Could not load all details of %s, so trying again later: %s", album, error)
            failures.append(error)
        except Exception as error:
            # An answer that nobody expected. Without the wait below, every look at a wall would try it again.
            logger.exception("Could not load all details of %s, so trying again later", album)
            failures.append(error)
    if failures:
        album.last_failure = timezone.now()
        album.save(update_fields=["last_failure"])
        return

    album.details_loaded = True
    album.last_failure = None
    album.save(update_fields=["details_loaded", "last_failure"])
    _save_art(album)


def _load_front(album):
    if "front" not in album.scans and cover_art.save_front(album):
        _save_art(album)


def _load_edition_and_scans(album):
    edition = editions.find_vinyl_edition(album.release, album.release_group)
    album.discs = edition.discs
    album.gatefold = edition.gatefold
    album.gatefold_known = edition.gatefold_known
    album.save(update_fields=["discs", "gatefold", "gatefold_known"])
    cover_art.save_other_sides(album, edition)


def _save_art(album):
    album.scans = cover_art.saved_faces(album.release)
    if "front" in album.scans:
        album.palette = cover_design.palette_from_image(cover_art.path(album.release, "front", "small"))
    album.art_version += 1
    album.save(update_fields=["scans", "palette", "art_version"])


def unfinished_releases():
    """Every album on a wall that still misses something, for the load_albums command."""
    Album.objects.bulk_create(
        [
            Album(release=release, release_group=group)
            for release, group in FavoriteAlbum.objects.values_list("release", "release_group").distinct()
        ],
        ignore_conflicts=True,
    )
    return list(
        Album.objects.filter(Q(looked_up=False) | Q(details_loaded=False)).values_list("release", flat=True)
    )
