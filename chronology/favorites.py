from musicbrainzngs import WebServiceError

from chronology.models import FavoriteAlbum
from music_brainz_integration import get_release_information


def _get_dated_favorites(user):
    """Return a user's favorites, newest first, and whether any could not be loaded."""
    favorites = []
    lookup_failed = False

    for favorite in FavoriteAlbum.objects.filter(author=user).order_by("-submission_date"):
        try:
            release = get_release_information(favorite.release)
        except WebServiceError:
            lookup_failed = True
            continue

        if not release or not release.date:
            continue

        # Releases are cached and shared, so the submission date must not be stored on them.
        favorites.append(
            {
                "id": release.id,
                "title": release.title,
                "date": release.date,
                "submission_date": favorite.submission_date,
            }
        )

    return favorites, lookup_failed


def get_wall_context(user):
    favorites, lookup_failed = _get_dated_favorites(user)

    latest_by_year = {}
    for favorite in favorites:
        latest_by_year.setdefault(favorite["date"].year, favorite)

    return {
        "yearly_favorite_cards": sorted(latest_by_year.values(), key=lambda item: item["date"]),
        "lookup_failed": lookup_failed,
    }


def get_history_context(user, year):
    favorites, lookup_failed = _get_dated_favorites(user)

    return {
        "year": year,
        "releases": [favorite for favorite in favorites if favorite["date"].year == year],
        "lookup_failed": lookup_failed,
    }
