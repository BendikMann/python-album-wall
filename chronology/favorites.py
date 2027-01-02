"""Puts favorites into stacks: one for each year of music, with the current favorite in front."""
from collections import defaultdict

from django.urls import reverse

from chronology import cover_design
from chronology.album_loader import get_albums
from chronology.cover_art import FACES
from chronology.models import Album, FavoriteAlbum, Wall
from critique.models import Paper


class UndatedAlbumError(Exception):
    """Without a year, an album has no place on a wall."""


class UnknownAlbumError(Exception):
    """MusicBrainz has no such release."""


def add_favorite(user, release, release_group):
    favorite = FavoriteAlbum(author=user, release=release, release_group=release_group)
    album = get_albums([favorite])[release]
    if album.missing:
        raise UnknownAlbumError("MusicBrainz doesn't have this album.")
    if album.looked_up:
        if album.released is None:
            raise UndatedAlbumError("MusicBrainz doesn't know which year this album is from.")
        favorite.release_group = album.release_group
    # When MusicBrainz is down the album is saved anyway, and gets its place later.
    favorite.save()
    return favorite, album


def get_stacks(user):
    """Returns (year, [(favorite, album), ...]) from the oldest year on, and the favorites without a place."""
    favorites = list(FavoriteAlbum.objects.filter(author=user).order_by("-submission_date", "-id"))
    albums = get_albums(favorites)

    by_year, unplaced = defaultdict(list), []
    for favorite in favorites:
        album = albums[favorite.release]
        if album.missing:
            continue  # MusicBrainz just said that there is no such album, and the favorite is gone with it
        if album.released:
            by_year[album.released.year].append((favorite, album))
        else:
            unplaced.append((favorite, album))
    return sorted(by_year.items()), unplaced


# For the JSON described in documentation/wall_api.md

def wall_as_json(owner, viewer):
    stacks, unplaced = get_stacks(owner)
    is_you = owner == viewer
    return {
        "version": 1,
        "owner": {"username": owner.get_username(), "is_you": is_you},
        "setting": Wall.objects.filter(owner=owner).values_list("setting", flat=True).first(),
        "stacks": [
            {
                "id": str(year),
                "year": year,
                "albums": [album_as_json(favorite, album, is_you) for favorite, album in stack],
            }
            for year, stack in stacks
        ],
        "unplaced": len(unplaced),
        "pinned_letters": Paper.objects.pinned_letters(owner).count(),
    }


def album_as_json(favorite, album, is_you):
    discs = album.discs or [{"sides": [{"name": "A", "tracks": []}, {"name": "B", "tracks": []}]}]
    undo_until = favorite.undo_until if is_you else None
    return {
        "id": favorite.pk,
        "release": str(album.release),
        "release_group": str(album.release_group),
        "title": album.title,
        "artist": album.artist,
        "year": album.released.year if album.released else None,
        "released": album.released.isoformat() if album.released else None,
        "added_at": favorite.submission_date,
        "undo_until": undo_until,
        "gatefold": album.gatefold,
        "gatefold_known": album.gatefold_known,
        "discs": [
            {"number": number, "sides": disc["sides"], "sleeve": art_as_json(album, f"sleeve-{number}")}
            for number, disc in enumerate(discs, 1)
        ],
        "art": {
            "front": art_as_json(album, "front"),
            "back": art_as_json(album, "back"),
            "inside_left": art_as_json(album, "inside-left") if album.gatefold else None,
            "inside_right": art_as_json(album, "inside-right") if album.gatefold else None,
        },
        # An album that could not be looked up yet has no colors of its own, and the wall can't draw it without.
        "palette": album.palette or cover_design.palette_from_text(f"{album.artist} {album.title}"),
        "complete": album.details_loaded,
    }


def art_as_json(album: Album, face):
    assert FACES.fullmatch(face)
    address = f"{reverse('album-art', args=[album.release, face])}?v={cover_design.art_version(album, face)}"
    return {
        "large": address,
        "small": f"{address}&size=small",
        "source": "scan" if face in album.scans else "designed",
    }


# For the HTML pages

def get_wall_context(user):
    stacks, unplaced = get_stacks(user)
    return {
        "stacks": stacks,
        "yearly_favorite_cards": [{**_card(*stack[0]), "behind": len(stack) - 1} for _, stack in stacks],
        "lookup_failed": _any_failed(unplaced),
    }


def get_history_context(user, year):
    stacks, unplaced = get_stacks(user)
    return {
        "year": year,
        "releases": [_card(*item) for item in dict(stacks).get(year, [])],
        "lookup_failed": _any_failed(unplaced),
    }


def _card(favorite, album):
    return {
        "id": str(album.release),
        "title": album.title,
        "artist": album.artist,
        "art": art_as_json(album, "front")["small"],
        "date": album.released,
        "submission_date": favorite.submission_date,
    }


def _any_failed(unplaced):
    return any(not album.looked_up for _, album in unplaced)
