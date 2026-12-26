"""Compares walls. It works on plain data, so the numbers can be tried out without a database.

It has to make sense with a handful of people who rarely share an album:
- The same album says the most, then the same artist, then related genres.
- What few people have says more than what everyone has. With few walls the difference is small.
- A wall with one or two albums says little, so it can't be very close or the opposite because of genres.
"""
from collections import Counter
from dataclasses import dataclass, field
from functools import cached_property
from math import sqrt

SIMILAR_FROM = 0.3
# Two walls are only opposites when enough is known about both.
OPPOSITE_BELOW = 0.12
OPPOSITE_ALBUMS = 3
OLDER_PICK = 0.5

# A genre also counts a little for each of its words, so that "art rock" and "indie rock" are related.
WORD_WEIGHT = 0.5
COMMON_WORDS = {"a", "and", "de", "music", "new", "n", "of", "old", "roll", "the"}
VARIOUS_ARTISTS = "89ad4ac3-39f7-470e-963a-56509c546377"


@dataclass(frozen=True)
class Pick:
    favorite: int
    group: object
    title: str
    year: int
    # The favorite of its year now, and not an earlier one behind it.
    current: bool
    artists: tuple = ()  # (id, name)
    genres: dict = field(default_factory=dict, hash=False)

    @property
    def weight(self):
        return 1 if self.current else OLDER_PICK


@dataclass
class TasteWall:
    """The picks are ordered from the newest to the oldest addition."""
    owner: int
    picks: list

    @cached_property
    def groups(self):
        return _heaviest((pick.group, pick) for pick in self.picks)

    @cached_property
    def artists(self):
        return _heaviest(
            (artist, pick) for pick in self.picks for artist, _ in pick.artists if artist != VARIOUS_ARTISTS
        )

    @cached_property
    def current(self):
        return {pick.year: pick for pick in self.picks if pick.current}

    @cached_property
    def albums_with_genres(self):
        return sum(1 for pick in self.groups.values() if pick.genres)

    @cached_property
    def terms(self):
        terms = Counter()
        for pick in self.groups.values():
            for term, weight in _terms(pick.genres).items():
                terms[term] += weight * pick.weight
        return terms

    @cached_property
    def genres(self):
        genres = Counter()
        for pick in self.groups.values():
            for genre, weight in pick.genres.items():
                genres[genre] += weight * pick.weight
        return genres


def _heaviest(items):
    picks = {}
    for key, pick in items:
        if key not in picks or pick.weight > picks[key].weight:
            picks[key] = pick
    return picks


def _terms(genres):
    terms = Counter()
    for genre, weight in genres.items():
        terms["=" + genre] += weight
        for word in set(genre.replace("-", " ").split()) - COMMON_WORDS:
            terms[word] += weight * WORD_WEIGHT
    return terms


@dataclass
class Match:
    wall: TasteWall
    closeness: float
    genre_likeness: float
    # Pairs of picks: the one on the wall that was asked about, and the one on the other wall.
    albums: list
    artists: list  # Names
    genres: list
    # The picks for the same year that differ the most.
    contrast: tuple | None = None


class Neighborhood:
    def __init__(self, walls):
        self.walls = {wall.owner: wall for wall in walls if wall.picks}
        self.having = Counter()
        self._wall_lengths = {}
        for wall in self.walls.values():
            for features in (wall.groups, wall.artists, wall.terms):
                self.having.update(features.keys())

    def _rarity(self, feature):
        """Near 1 for what few walls have. The 10 keeps it from meaning much while there are few walls."""
        return 1 - self.having[feature] / (len(self.walls) + 10)

    def around(self, owner):
        """Returns the similar walls and the opposite ones, best first. The other walls are in neither."""
        wall = self.walls.get(owner)
        if wall is None:
            return [], []
        matches = [self.compare(wall, other) for other in self.walls.values() if other is not wall]

        similar = [match for match in matches if match.albums or match.closeness >= SIMILAR_FROM]
        similar.sort(key=lambda match: (-match.closeness, match.wall.owner))

        opposite = [
            match for match in matches
            if not match.albums and not match.artists and match.genre_likeness < OPPOSITE_BELOW
            and min(wall.albums_with_genres, match.wall.albums_with_genres) >= OPPOSITE_ALBUMS
        ]
        for match in opposite:
            match.contrast = self._find_contrast(wall, match.wall)
        opposite.sort(key=lambda match: (-self._distance(wall, match), match.wall.owner))
        return similar, opposite

    def compare(self, wall, other):
        size = 0.15 * min(len(wall.groups), len(other.groups))

        groups = wall.groups.keys() & other.groups.keys()
        shared = {group: self._rarity(group) * self._weight(wall.groups, other.groups, group) for group in groups}
        by_album = _share(sum(shared.values()), 1 + size)

        # An artist that is only shared through the same albums has been counted.
        artists = {
            artist: self._rarity(artist) * self._weight(wall.artists, other.artists, artist)
            for artist in wall.artists.keys() & other.artists.keys()
            if self._albums_by(wall, artist) - groups and self._albums_by(other, artist) - groups
        }
        by_artist = _share(sum(artists.values()), 2 + size)

        likeness = self._likeness(wall.terms, other.terms, self._wall_length(wall), self._wall_length(other))
        by_genre = likeness * _share(min(wall.albums_with_genres, other.albums_with_genres), 1.5)

        names = {artist: name for pick in wall.picks for artist, name in pick.artists}
        genres = {
            genre: min(wall.genres[genre], other.genres[genre]) * self._rarity("=" + genre)
            for genre in wall.genres.keys() & other.genres.keys()
        }
        return Match(
            wall=other,
            closeness=1 - (1 - by_album) * (1 - by_artist) * (1 - 0.7 * by_genre),
            genre_likeness=likeness,
            albums=[(wall.groups[group], other.groups[group]) for group in _best(shared)],
            artists=[names[artist] for artist in _best(artists)],
            genres=_best(genres)[:3],
        )

    @staticmethod
    def _weight(ours, theirs, key):
        return ours[key].weight * theirs[key].weight

    @staticmethod
    def _albums_by(wall, artist):
        return {pick.group for pick in wall.picks if any(artist == other for other, _ in pick.artists)}

    def _likeness(self, ours, theirs, our_length, their_length):
        """0 when no genres are related, and 1 when they are the same."""
        def strength(terms, term):
            return terms[term] * self._rarity(term)

        both = sum(strength(ours, term) * strength(theirs, term) for term in ours.keys() & theirs.keys())
        return both / (our_length * their_length) if both else 0

    def _wall_length(self, wall):
        if wall.owner not in self._wall_lengths:
            self._wall_lengths[wall.owner] = self._length(wall.terms)
        return self._wall_lengths[wall.owner]

    def _length(self, terms):
        return sqrt(sum((terms[term] * self._rarity(term)) ** 2 for term in terms))

    @staticmethod
    def _distance(wall, match):
        # Opposites are more fun with years to compare.
        years = len(wall.current.keys() & match.wall.current.keys())
        known = _share(min(wall.albums_with_genres, match.wall.albums_with_genres), 2)
        return (1 - match.genre_likeness) * known * (0.7 + 0.3 * _share(years, 2))

    def _find_contrast(self, wall, other):
        pairs = [
            (wall.current[year], other.current[year]) for year in wall.current.keys() & other.current.keys()
        ]

        def order(pair):
            ours, theirs = (_terms(pick.genres) for pick in pair)
            return (
                not (ours and theirs),
                self._likeness(ours, theirs, self._length(ours), self._length(theirs)),
                -pair[0].year,
            )
        return min(pairs, key=order, default=None)


def _share(amount, half):
    """Grows from 0 towards 1, and is a half when the amount is `half`."""
    return amount / (amount + half)


def _best(scores):
    return sorted(scores, key=lambda key: (-scores[key], str(key)))
