"""What the record crate needs to add an album: finding records, and turning one over before it is on a wall.

The crate itself is chronology/static/crate/. See documentation/crate.md.
"""
import base64
import threading
from contextlib import contextmanager
from datetime import date
from uuid import UUID

from django.conf import settings
from django.contrib.auth.mixins import LoginRequiredMixin
from django.core.cache import cache
from django.db.models import Count
from django.http import HttpResponse, JsonResponse
from django.utils.cache import patch_cache_control
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET
from django.views.generic import TemplateView
from musicbrainzngs import ResponseError, WebServiceError

import album_index
from chronology import cover_design, editions
from chronology.favorites import art_as_json
from chronology.models import Album, FavoriteAlbum
from music_brainz_integration import Superseded, Ticket, search_albums

ARCHIVE = "https://coverartarchive.org"
MAX_QUERY = 200
RECORDS = 24

# The running search of each open crate.
_searches = {}
_searches_lock = threading.Lock()


class CrateView(LoginRequiredMixin, TemplateView):
    """The crate on a page of its own."""

    template_name = "chronology/crate.html"


@require_GET
@ensure_csrf_cookie
def records(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Log in to add albums."}, status=401)
    query = request.GET.get("q", "").strip()[:MAX_QUERY]
    finished, guessed, total = True, False, None
    if query:
        try:
            with _only_search(request) as ticket:
                albums, finished, guessed, total = search_albums(query, RECORDS, request.GET.get("typing") == "1", ticket)
            found = [_from_search(album) for album in albums]
        except Superseded:
            return JsonResponse({"error": "A newer search has taken over."}, status=409)
        except WebServiceError:
            return JsonResponse({"error": "MusicBrainz isn't answering right now. Try again in a moment."}, status=503)
    else:
        # Someone has opened the crate, and will probably search in a moment.
        album_index.prepare()
        found = _from_other_walls(request.user)
    response = JsonResponse({
        "records": found, "finished": finished, "guessed": guessed, "total": total, "undo_minutes": settings.FAVORITE_UNDO_MINUTES,
    })
    patch_cache_control(response, private=True, no_cache=True)
    return response


@contextmanager
def _only_search(request):
    """Stops the search that the same crate was still doing."""
    key = (request.user.pk, request.GET.get("crate", "")[:40])
    ticket = Ticket()
    with _searches_lock:
        previous, _searches[key] = _searches.get(key), ticket
    if previous:
        previous.cancel()
    try:
        yield ticket
    finally:
        with _searches_lock:
            if _searches.get(key) is ticket:
                del _searches[key]


@require_GET
def back(request, release):
    """The back of a record that may not be on any wall yet, with its real track list."""
    if not request.user.is_authenticated:
        return HttpResponse(status=401)
    key = f"record-back-{release}"
    drawing = cache.get(key)
    if drawing is None:
        try:
            album = editions.preview(release)
        except ResponseError as error:
            return HttpResponse(status=404 if getattr(error.cause, "code", None) == 404 else 503)
        except WebServiceError:
            return HttpResponse(status=503)
        drawing = cover_design.draw(album, "back")
        cache.set(key, drawing, 60 * 60 * 24)
    response = HttpResponse(drawing, content_type="image/svg+xml")
    response["Content-Security-Policy"] = "default-src 'none'"
    patch_cache_control(response, private=True, max_age=60 * 60)
    return response


def _from_search(found):
    # The day and month can be missing, but the search only returns albums with a year.
    year, month, day = [*(int(part) for part in found["date"].split("-") if part), 1, 1][:3]
    album = Album(
        release=UUID(found["mbid"]), release_group=UUID(found["release_group_id"]),
        title=found["title"], artist=found["artist"], released=date(year, month, day),
    )
    drawing = base64.b64encode(cover_design.draw(album, "front", textured=False)).decode()
    return _as_json(album, found["kinds"], {
        # It is drawn like it will be on the wall. The scan goes on top of it, if there is one.
        "front": f"data:image/svg+xml;base64,{drawing}",
        "front_scan": f"{ARCHIVE}/release-group/{album.release_group}/front-500",
    })


def _from_other_walls(user):
    """Something to flip through before searching: what most other people have on their walls."""
    mine = FavoriteAlbum.objects.filter(author=user).values("release_group")
    popular = (
        FavoriteAlbum.objects.exclude(author=user).exclude(release_group__in=mine)
        .values("release_group").annotate(owners=Count("author", distinct=True)).order_by("-owners", "release_group")
    )
    groups = [row["release_group"] for row in popular[:RECORDS]]
    albums = {
        album.release_group: album
        for album in Album.objects.filter(release_group__in=groups, looked_up=True, released__isnull=False)
    }
    return [
        _as_json(albums[group], [], {"front": art_as_json(albums[group], "front")["small"], "front_scan": None})
        for group in groups if group in albums
    ]


def _as_json(album, kinds, art):
    return {
        "release": str(album.release),
        "release_group": str(album.release_group),
        "title": album.title,
        "artist": album.artist,
        "year": album.released.year,
        "released": album.released.isoformat(),
        "kinds": [kind.lower() for kind in kinds],
        "palette": album.palette or cover_design.palette_from_text(f"{album.artist} {album.title}"),
        **art,
    }
