"""The JSON and images that the wall is drawn from. See documentation/wall_api.md."""
import json
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ValidationError
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.cache import patch_cache_control
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from accounts.forms import _under_hourly_limit
from chronology import cover_art, cover_design
from chronology.favorites import UndatedAlbumError, UnknownAlbumError, add_favorite, album_as_json, wall_as_json
from chronology.models import Album, FavoriteAlbum, PermanentAlbumError, Wall
from chronology.views import get_wall_owner


def _error(message, status):
    return JsonResponse({"error": message}, status=status)


@require_GET
def wall(request, username):
    try:
        owner = get_wall_owner(username)
    except Http404:
        return _error("There is no wall with this name.", 404)
    response = JsonResponse(wall_as_json(owner, request.user))
    patch_cache_control(response, private=True, no_cache=True)
    return response


@require_http_methods(["PATCH"])
def own_wall(request):
    if not request.user.is_authenticated:
        return _error("Log in to change your wall.", 401)
    # RecursionError is what json.loads raises for brackets nested thousands deep.
    try:
        choice = Wall(owner=request.user, setting=json.loads(request.body)["setting"])
        choice.clean_fields()
    except (ValueError, KeyError, TypeError, ValidationError, RecursionError):
        return _error("Choose a setting for your wall.", 400)
    Wall.objects.update_or_create(owner=request.user, defaults={"setting": choice.setting})
    return JsonResponse({"setting": choice.setting})


@require_POST
def favorites(request):
    if not request.user.is_authenticated:
        return _error("Log in to add albums.", 401)
    try:
        body = json.loads(request.body)
        release, release_group = UUID(body["release"]), UUID(body["release_group"])
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
        return _error("Choose an album to add.", 400)
    # Tries count as well, so that a script can't keep the lookups busy with albums that don't exist.
    if not _under_hourly_limit(f"favorites-{request.user.pk}", settings.FAVORITES_PER_HOUR):
        return _error("That's a lot of records for one hour. Come back for more later.", 429)
    try:
        favorite, album = add_favorite(request.user, release, release_group)
    except UnknownAlbumError as error:
        return _error(str(error), 404)
    except UndatedAlbumError as error:
        return _error(str(error), 422)
    return JsonResponse(album_as_json(favorite, album, True), status=201)


@require_http_methods(["DELETE"])
def favorite(request, favorite_id):
    if not request.user.is_authenticated:
        return _error("Log in to change your wall.", 401)
    saved = FavoriteAlbum.objects.filter(pk=favorite_id, author=request.user).first()
    if saved is None:
        return _error("This album isn't on your wall.", 404)
    try:
        saved.delete()
    except PermanentAlbumError as error:
        return _error(str(error), 409)
    return HttpResponse(status=204)


@require_GET
def album_art(request, release, face):
    if not cover_art.FACES.fullmatch(face):
        raise Http404
    album = get_object_or_404(Album, pk=release)
    size = "small" if request.GET.get("size") == "small" else "large"
    file = cover_art.path(release, face, size)

    is_scan = face in album.scans and file.exists()
    if is_scan:
        response = FileResponse(file.open("rb"), content_type="image/jpeg")
    else:
        if face in album.scans:
            # The file is gone, for example because only the database was restored from a backup.
            album.scans, album.details_loaded = cover_art.saved_faces(release), False
            album.save(update_fields=["scans", "details_loaded"])
        front = cover_art.path(release, "front", "small")
        drawing = cover_design.draw(album, face, front if front.exists() else None)
        response = HttpResponse(drawing, content_type="image/svg+xml")
        # The text comes from MusicBrainz. It is escaped, and this stops scripts as well.
        response["Content-Security-Policy"] = "default-src 'none'; img-src data:"

    # A new version gets a new address. Until everything is loaded, what is behind this one can still change.
    settled = album.details_loaded and request.GET.get("v") == cover_design.art_version(album, face)
    patch_cache_control(response, public=True, max_age=60 * 60 * 24 * 30 if settled else 60)
    return response
