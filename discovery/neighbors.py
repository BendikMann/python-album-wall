"""Finds the walls to visit from a wall, as the JSON described in documentation/discovery.md"""
import threading
from collections import defaultdict

from django.contrib.auth.models import User
from django.db.models import Count, Max

from chronology.favorites import album_as_json
from chronology.models import Album, FavoriteAlbum, Wall
from discovery.loader import missing_groups
from discovery.matching import Neighborhood, Pick, TasteWall
from discovery.models import AlbumTaste

SIMILAR, OPPOSITE, OTHERS = 6, 3, 6
ALBUMS_PER_WALL = 4

_lock = threading.Lock()
_cached = {"key": None, "neighborhood": None}


def get_neighborhood():
    """All walls, prepared for comparing. It is only built again after something changed."""
    favorites = FavoriteAlbum.objects.aggregate(count=Count("id"), last=Max("id"))
    key = (
        favorites["count"], favorites["last"],
        Album.objects.filter(looked_up=True).count(), AlbumTaste.objects.filter(loaded=True).count(),
    )
    with _lock:
        if _cached["key"] != key:
            _cached.update(key=key, neighborhood=_build())
        return _cached["neighborhood"]


def _build():
    # Albums without a year have no place on a wall.
    albums = {
        album["release"]: album
        for album in Album.objects.filter(looked_up=True, released__isnull=False)
        .values("release", "release_group", "title", "artist", "released")
    }
    tastes = {
        taste["release_group"]: taste
        for taste in AlbumTaste.objects.filter(loaded=True).values("release_group", "artists", "genres")
    }

    picks, years = defaultdict(list), set()
    for favorite, author, release in FavoriteAlbum.objects.order_by("-submission_date", "-id").values_list(
        "id", "author_id", "release"
    ):
        album = albums.get(release)
        if album is None:
            continue
        year = album["released"].year
        taste = tastes.get(album["release_group"])
        if taste and taste["artists"]:
            artists = tuple((artist["id"], artist["name"]) for artist in taste["artists"])
        else:
            artists = ((album["artist"].casefold(), album["artist"]),)
        picks[author].append(Pick(
            favorite, album["release_group"], album["title"], year, (author, year) not in years,
            artists, taste["genres"] if taste else {},
        ))
        years.add((author, year))
    return Neighborhood(TasteWall(owner, wall) for owner, wall in picks.items())


def neighbors_as_json(owner, viewer):
    neighborhood = get_neighborhood()
    # Accounts that still have an email as username have no public wall.
    names = dict(User.objects.filter(is_active=True).exclude(username__contains="@").values_list("id", "username"))
    similar, opposite = (
        [match for match in matches if match.wall.owner in names][:limit]
        for matches, limit in zip(neighborhood.around(owner.pk), (SIMILAR, OPPOSITE))
    )
    shown = {owner.pk} | {match.wall.owner for match in similar + opposite}
    others = sorted(
        (wall for wall in neighborhood.walls.values() if wall.owner in names and wall.owner not in shown),
        key=lambda wall: -wall.picks[0].favorite,
    )[:OTHERS]

    chosen = {
        "similar": [
            (match.wall, _why_similar(match), match.closeness, [theirs for _, theirs in match.albums], None)
            for match in similar
        ],
        "opposite": [
            (match.wall, _why_opposite(match), match.closeness, list(match.contrast or [])[1:], match.contrast)
            for match in opposite
        ],
        "others": [(wall, _describe(wall), None, [], None) for wall in others],
    }

    own = neighborhood.walls.get(owner.pk)
    own_groups = {pick.group for pick in own.picks} if own else set()
    return {
        "version": 1,
        "username": owner.get_username(),
        "complete": not own_groups & missing_groups(),
        **_walls_as_json(chosen, names, viewer),
    }


def _walls_as_json(chosen, names, viewer):
    rows = [(kind, *row) for kind, walls in chosen.items() for row in walls]
    previews = {wall.owner: _preview(wall, first) for _, wall, _, _, first, _ in rows}
    favorites = FavoriteAlbum.objects.in_bulk(
        [pick.favorite for picks in previews.values() for pick in picks]
        + [pick.favorite for *_, contrast in rows for pick in contrast or ()]
    )
    albums = Album.objects.in_bulk([favorite.release for favorite in favorites.values()])
    settings = dict(Wall.objects.filter(owner__in=previews).values_list("owner_id", "setting"))

    def album(pick):
        favorite = favorites.get(pick.favorite)
        if favorite is None:  # Taken back a moment ago.
            return None
        whole = album_as_json(favorite, albums[favorite.release], False)
        return {
            **{key: whole[key] for key in ("id", "release", "title", "artist", "year", "palette")},
            "front": whole["art"]["front"],
        }

    result = {kind: [] for kind in chosen}
    for kind, wall, reason, closeness, _, contrast in rows:
        here, there = (album(pick) for pick in contrast) if contrast else (None, None)
        result[kind].append({
            "username": names[wall.owner],
            "is_you": wall.owner == viewer.pk,
            "setting": settings.get(wall.owner),
            "years": len(wall.current),
            "reason": reason,
            "closeness": None if closeness is None else round(closeness, 2),
            "contrast": {"year": here["year"], "here": here, "there": there} if here and there else None,
            "albums": [item for item in map(album, previews[wall.owner]) if item],
        })
    return result


def _preview(wall, first):
    """A few covers to recognize the wall by. The ones that explain the match come first."""
    rest = sorted(wall.current.values(), key=lambda pick: -pick.favorite)
    picks = {}
    for pick in first + rest:
        picks.setdefault(pick.group, pick)
    return list(picks.values())[:ALBUMS_PER_WALL]


# The sentences are about two walls and not about "you", because anyone can look at them.

def _why_similar(match):
    if match.albums:
        ours, theirs = match.albums[0]
        titles = [pick.title for pick, _ in match.albums]
        if len(titles) > 1:
            more = [f"{len(titles) - 2} more"] if len(titles) > 2 else []
            return f"Both have {_join([', '.join(titles[:2]), *more] if more else titles)}"
        title = ours.title
        if ours.current and theirs.current:
            return f"Both picked {title} for {ours.year}"
        return f"Both have {title}"
    if match.artists:
        return f"Different albums by {_join(match.artists[:2])}"
    return f"Both lean toward {_join(match.genres[:2])}" if match.genres else "Related genres"


def _why_opposite(match):
    if match.contrast:
        here, there = match.contrast
        return f"{here.year}: {here.title} here, {there.title} there"
    return f"Mostly {match.wall.genres.most_common(1)[0][0]} there"


def _describe(wall):
    years = sorted(wall.current)
    if len(years) == 1:
        return f"One pick so far, for {years[0]}"
    return f"{len(years)} years, from {years[0]} to {years[-1]}"


def _join(names):
    return " and ".join(names)
