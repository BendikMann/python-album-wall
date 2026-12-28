"""Which critic should say something about which album, and what happens to what a curator wrote for them."""
from dataclasses import dataclass, field
from math import sqrt

from django.conf import settings
from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from chronology.models import Album, FavoriteAlbum
from critique import press
from critique.cast import CRITICS, REVIEWERS
from critique.house import opinion_occasion
from critique.models import AlbumPress, HouseVisit, Opinion, Paper
from critique.stationery import LENGTHS
from discovery.matching import _terms
from discovery.models import AlbumTaste

MOST_SUGGESTIONS = 24
MOST_WAITING = 12
# Below this, the genres of an album say nothing about what a critic thinks of it.
KNOWN_TASTE = 0.05


@dataclass
class Candidate:
    """An album on the walls, seen by a curator."""

    group: object
    album: Album
    walls: int
    press: list = field(default_factory=list)
    press_known: bool = False
    genres: dict = field(default_factory=dict)

    @property
    def is_popular(self):
        return self.walls >= settings.CURATED_WALLS

    @property
    def is_ready(self):
        return self.is_popular and len(self.press) >= settings.CURATED_REVIEWS

    def critics(self):
        """[(key, critic, closeness)], the one with the most similar taste first."""
        found = [(key, CRITICS[key], closeness(CRITICS[key].taste, self.genres)) for key in REVIEWERS]
        return sorted(found, key=lambda item: -item[2])


def closeness(taste, genres):
    """How much of an album's genres is what a critic likes: 0 is nothing, 1 is all of it."""
    ours, theirs = _terms(taste), _terms(genres)
    length = sqrt(sum(n * n for n in ours.values())) * sqrt(sum(n * n for n in theirs.values()))
    return sum(n * theirs.get(term, 0) for term, n in ours.items()) / length if length else 0


def get_candidates(groups=None):
    """The albums on walls, those on the most walls first."""
    hung = FavoriteAlbum.objects.all() if groups is None else FavoriteAlbum.objects.filter(release_group__in=groups)
    walls = dict(hung.values_list("release_group").annotate(Count("author", distinct=True)).order_by())
    albums = {}
    for album in Album.objects.filter(release_group__in=walls, looked_up=True).exclude(title="").order_by("released", "pk"):
        albums.setdefault(album.release_group, album)
    reviews = AlbumPress.objects.in_bulk(albums)
    tastes = AlbumTaste.objects.in_bulk(albums)
    found = []
    for group, album in albums.items():
        known = reviews.get(group)
        found.append(Candidate(
            group, album, walls[group], known.reviews if known else [], bool(known and known.loaded_at),
            tastes[group].genres if group in tastes else {},
        ))
    return sorted(found, key=lambda candidate: (-candidate.walls, candidate.album.title.casefold()))


def get_desk():
    candidates = get_candidates()
    popular = [candidate for candidate in candidates if candidate.is_popular]
    press.start([candidate.group for candidate in popular])
    written = list(Opinion.objects.order_by("-updated_at"))
    taken = {(opinion.release_group, opinion.critic) for opinion in written}
    by_group = {candidate.group: candidate for candidate in candidates}

    def described(opinion):
        candidate = by_group.get(opinion.release_group)
        return {"opinion": opinion, "critic": CRITICS[opinion.critic], "candidate": candidate}

    # An opinion can outlive its critic, or the last wall with the album.
    shown = [described(opinion) for opinion in written if opinion.critic in REVIEWERS and opinion.release_group in by_group]
    return {
        "suggestions": _suggest(popular, taken)[:MOST_SUGGESTIONS],
        "drafts": [item for item in shown if not item["opinion"].published_at],
        "published": [item for item in shown if item["opinion"].published_at],
        "cast": CRITICS.values(),
        "waiting": [candidate for candidate in candidates if not candidate.is_ready][:MOST_WAITING],
        "needed_walls": settings.CURATED_WALLS,
        "needed_reviews": settings.CURATED_REVIEWS,
    }


def _suggest(candidates, taken):
    """First whoever is most at home with each album, then whoever would argue with them about it."""
    fans, rivals = [], []
    for candidate in candidates:
        critics = candidate.critics()
        if not candidate.is_ready or critics[0][2] < KNOWN_TASTE:
            continue
        fan, critic, _ = critics[0]
        for suggestions, key, why in (
            (fans, fan, "Most at home here"), (rivals, critic.rival, f"Would argue with {critic.name}"),
        ):
            if (candidate.group, key) not in taken:
                suggestions.append({"candidate": candidate, "key": key, "critic": CRITICS[key], "why": why})
    return fans + rivals


# ---- What a curator wrote -----------------------------------------------------

@transaction.atomic
def save(opinion):
    """Saves an opinion. When it is published, it changes on every wall where it already hangs."""
    opinion.save()
    if opinion.published_at:
        papers = Paper.objects.filter(opinion=opinion)
        papers.filter(kind=Paper.NOTE).update(text=opinion.note)
        papers.filter(kind=Paper.REVIEW).update(text=opinion.review, title=opinion.headline)
        for kind, text in ((Paper.NOTE, opinion.note), (Paper.REVIEW, opinion.review)):
            if not text:
                _take_down(papers.filter(kind=kind))


def publish(opinion):
    opinion.published_at = opinion.published_at or timezone.now()
    save(opinion)


@transaction.atomic
def withdraw(opinion):
    opinion.published_at = None
    opinion.save()
    _take_down(Paper.objects.filter(opinion=opinion))


def _take_down(papers):
    """Removes them from walls, so that they can come back later. Owners who threw one away won't see it again."""
    for paper in papers.filter(binned_at=None).select_related("opinion"):
        occasion = opinion_occasion(paper.opinion, paper.kind, paper.favorite_id)
        HouseVisit.objects.filter(wall=paper.wall_id, occasion=occasion).delete()
        paper.delete()


def write_brief(candidate, critic):
    """What someone, or an AI, needs to know to write as this critic. The curator copies it."""
    album = candidate.album
    tracks = [track for disc in album.discs for side in disc["sides"] for track in side["tracks"]]
    lines = [
        f"Write as {critic.name}, a made-up person who reviews albums on a website. Their job: {critic.job}.",
        "",
        f"Who they are: {critic.character}",
        f"The question they ask of every record: {critic.asks}",
        f"What they always do: {critic.move}",
        f"What they love: {critic.loves}",
        f"What they can't hear: {critic.cannot_hear}",
        "On their own wall: " + "; ".join(f"{title} by {artist} ({year})" for title, artist, year in critic.wall),
        f"How they write: {critic.voice}",
        f"Their humor: {critic.humor}",
        "",
        f"The album: {album.title} by {album.artist}" + (f" ({album.released.year})" if album.released else ""),
    ]
    if candidate.genres:
        lines.append(f"Genres: {', '.join(candidate.genres)}")
    if tracks:
        lines.append("Tracks: " + "; ".join(
            track["title"] + (f" ({track['seconds'] // 60}:{track['seconds'] % 60:02})" if track.get("seconds") else "")
            for track in tracks
        ))
    if candidate.press:
        lines += ["", "Read these reviews first:"]
        lines += [f"- {review['name']}{': ' + review['url'] if review['url'] else ''}" for review in candidate.press]
    lines += [
        "",
        f"Write a sticky note of at most {LENGTHS['note']} characters, and a review of 100 to 250 words with a headline.",
        "- Name something that is really on this record: a song, a sound or a lyric. A line that fits another album is no good.",
        "- Only use facts from the reviews and the track list. Don't copy their sentences.",
        "- Answer this critic's question. If the note would work for another critic, start again.",
        "- Don't end on a joke unless that is their humor. Mean it when they like something.",
        "- Don't make up quotes, interviews, credits or numbers.",
        "- Would you use the same words, such as genius or raw, if someone else had made it? If not, choose others.",
        "- Joke about the record, never about who owns it or the private life of the artist.",
    ]
    return "\n".join(lines)
