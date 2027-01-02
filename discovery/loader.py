"""Fills in AlbumTaste rows, in a thread of the web server like chronology.album_loader."""
import logging
import threading
from datetime import timedelta

from django.conf import settings
from django.db import connection
from django.utils import timezone
from musicbrainzngs import WebServiceError

from chronology.models import Album, FavoriteAlbum
from discovery import genres
from discovery.models import AlbumTaste

logger = logging.getLogger(__name__)

RETRY_AFTER = timedelta(minutes=5)

_lock = threading.Lock()
_state = {"running": False, "asked_again": False}


def start():
    """Loads everything that is missing, without waiting for it."""
    if not settings.LOAD_ALBUMS_IN_BACKGROUND:
        load_missing()
        return
    with _lock:
        _state["asked_again"] = True
        if _state["running"]:
            return
        _state["running"] = True
    threading.Thread(target=_run, name="album-genres", daemon=True).start()


def _run():
    try:
        while True:
            with _lock:
                if not _state["asked_again"]:
                    _state["running"] = False
                    return
                _state["asked_again"] = False
            load_missing()
    except Exception:
        logger.exception("Loading genres failed")
        with _lock:
            _state["running"] = False
    finally:
        connection.close()


def missing_groups():
    """The albums on walls without genres. The ones that just failed are left out for a while."""
    # Before the first lookup, the release group is only what the browser sent.
    groups = Album.objects.filter(
        looked_up=True, release__in=FavoriteAlbum.objects.values("release")
    ).values_list("release_group", flat=True)
    settled = AlbumTaste.objects.filter(loaded=True) | AlbumTaste.objects.filter(
        last_failure__gt=timezone.now() - RETRY_AFTER
    )
    return set(groups) - set(settled.values_list("release_group", flat=True))


def load_missing():
    for group in missing_groups():
        try:
            artists, found = genres.find_taste(group)
        except WebServiceError as error:
            # It has already been tried several times, so the others would fail as well.
            logger.warning("Could not load the genres of %s, so trying again later: %s", group, error)
            AlbumTaste.objects.update_or_create(release_group=group, defaults={"last_failure": timezone.now()})
            return
        except Exception:
            # An answer that nobody expected. Without the wait, every look at a wall would ask for it again,
            # and the albums after it would never get their genres.
            logger.exception("Could not read the genres of %s, so trying again later", group)
            AlbumTaste.objects.update_or_create(release_group=group, defaults={"last_failure": timezone.now()})
            continue
        AlbumTaste.objects.update_or_create(
            release_group=group, defaults={"artists": artists, "genres": found, "loaded": True, "last_failure": None}
        )
