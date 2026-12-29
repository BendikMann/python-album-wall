"""Who may write, move, read and throw away what, on whose wall."""
from collections import defaultdict
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from chronology.models import FavoriteAlbum
from critique import house, stationery
from critique.cast import CRITICS, REVIEWERS, introduce
from critique.models import Paper

EACH_HOUR = 40
NOTES_ON_ONE_THING = 40
NOTES_BY_ONE_VISITOR = 5  # on one album or paper
SEALED_BY_ONE_VISITOR = 3
PINNED = 6
REVIEWS_ELSEWHERE = 4  # for each album


class RefusedError(Exception):
    """The message can be shown. `status` is for HTTP."""

    def __init__(self, message, status=403):
        super().__init__(message)
        self.status = status


# ---- Writing ----------------------------------------------------------------

@transaction.atomic
def write(author, wall, body):
    """Saves a new paper. Returns it, with what a house critic had to say about it."""
    kind = body.get("kind")
    if not isinstance(kind, str) or kind not in Paper.KINDS:
        raise stationery.BadPaperError("Choose what to write on.")
    paper = Paper(
        kind=kind, wall=wall, author=author,
        text=stationery.read_text(body.get("text", ""), stationery.LENGTHS[kind]),
        doodle=stationery.read_doodle(body.get("doodle", [])),
        **stationery.read_look(kind, body.get("look")),
    )
    if not paper.text and not (paper.doodle and kind != Paper.REVIEW):
        raise stationery.BadPaperError("It's blank. Even silence needs a pen.")
    recent = Paper.objects.filter(author=author, written_at__gt=timezone.now() - timedelta(hours=1)).count()
    if recent >= EACH_HOUR:
        raise RefusedError("Your pen is out of ink. Come back in an hour.", 429)
    return {Paper.NOTE: _stick, Paper.REVIEW: _review, Paper.LETTER: _post}[kind](paper, body)


def _album(wall, number):
    album = FavoriteAlbum.objects.filter(pk=number, author=wall).first() if type(number) is int else None
    if album is None:
        raise RefusedError("That album isn't on this wall any more.", 404)
    return album


def _stick(note, body):
    for name, value in stationery.read_spot(body.get("spot")).items():
        setattr(note, name, value)
    if body.get("on") is not None:
        number = body["on"]
        note.on = Paper.objects.public().exclude(kind=Paper.NOTE).filter(pk=number, wall=note.wall).first() if type(number) is int else None
        if note.on is None:
            raise RefusedError("The page you wrote about is gone.", 404)
        others = note.on.notes.hanging()
    else:
        note.favorite = _album(note.wall, body.get("album"))
        others = Paper.objects.hanging().filter(favorite=note.favorite, kind=Paper.NOTE)
    if others.count() >= NOTES_ON_ONE_THING:
        raise RefusedError("There's no room left on it. Everyone's a critic.", 409)
    if note.author != note.wall and others.filter(author=note.author).count() >= NOTES_BY_ONE_VISITOR:
        raise RefusedError("You've made your point here. Several times.", 409)
    note.save()
    return note, []


def _review(review, body):
    if review.author != review.wall:
        raise RefusedError("People review their own records here. Leave a note instead.")
    review.favorite = _album(review.wall, body.get("album"))
    review.title = stationery.read_text(body.get("title", ""), stationery.TITLE)
    review.save()
    _replace_reviews(review)
    return review, house.answer(review)


def _replace_reviews(review):
    """There is one review by the owner in a sleeve. The one before goes in the bin, and its notes move over."""
    before = Paper.objects.filter(
        kind=Paper.REVIEW, favorite=review.favorite, author=review.author, binned_at=None
    ).exclude(pk=review.pk)
    Paper.objects.filter(on__in=before).update(on=review)
    before.update(binned_at=timezone.now(), binned_by=review.author)


def _post(letter, body):
    if letter.author == letter.wall:
        raise RefusedError("Writing to yourself? Stick a note on something instead.")
    sealed = Paper.objects.filter(kind=Paper.LETTER, wall=letter.wall, author=letter.author, opened_at=None, binned_at=None)
    if sealed.count() >= SEALED_BY_ONE_VISITOR:
        raise RefusedError("They haven't opened your last ones yet. Give them a moment.", 409)
    letter.save()
    return letter, []


# ---- Changing ---------------------------------------------------------------

@transaction.atomic
def change(paper_id, person, body):
    """Moves a paper, opens or pins a letter, or throws something in the bin and fishes it out again."""
    paper = Paper.objects.select_related("wall", "author", "on", "favorite").filter(pk=paper_id).first()
    owner = paper is not None and paper.wall == person
    # Nobody else gets to know that a letter exists, not even whoever sent it.
    if paper is None or not (owner or (paper.author == person and (paper.kind != Paper.LETTER or paper.pinned_at))):
        raise RefusedError("That isn't yours to touch.", 404)

    if "binned" in body:
        if body["binned"]:
            _throw_away(paper, person)
        else:
            _fish_out(paper, person)
        paper.save(update_fields=["binned_at", "binned_by"])
        return paper
    if paper.binned_at:
        raise RefusedError("It's in the bin.", 409)
    if "spot" in body:
        if paper.kind != Paper.NOTE:
            raise RefusedError("Only notes stick.", 400)
        spot = stationery.read_spot(body["spot"])
        for name, value in spot.items():
            setattr(paper, name, value)
        paper.save(update_fields=list(spot))
    elif paper.kind == Paper.LETTER and owner and body.get("opened"):
        paper.opened_at = paper.opened_at or timezone.now()
        paper.save(update_fields=["opened_at"])
    elif paper.kind == Paper.LETTER and owner and "pinned" in body:
        _pin(paper, bool(body["pinned"]))
    else:
        raise RefusedError("That can't be done with this.", 400)
    return paper


def _throw_away(paper, person):
    if paper.binned_at is None:
        paper.binned_at, paper.binned_by = timezone.now(), person


def _fish_out(paper, person):
    if paper.binned_at is None:
        return
    if paper.binned_by != person:
        raise RefusedError("That isn't in your bin.", 404)
    if paper.on and paper.on.binned_at:
        raise RefusedError("The page it was stuck to is in the bin too. Fish that out first.", 409)
    if paper.kind == Paper.LETTER and paper.pinned_at and Paper.objects.pinned_letters(paper.wall).count() >= PINNED:
        paper.pinned_at = None  # its place on the wall was taken, so it goes back on the pile
        paper.save(update_fields=["pinned_at"])
    paper.binned_at = paper.binned_by = None
    if paper.kind == Paper.REVIEW and paper.author:
        _replace_reviews(paper)


def _pin(letter, up):
    if up and not letter.pinned_at and Paper.objects.pinned_letters(letter.wall).count() >= PINNED:
        raise RefusedError(f"The wall has room for {PINNED} letters. Take one down first.", 409)
    letter.pinned_at = (letter.pinned_at or timezone.now()) if up else None
    letter.opened_at = letter.opened_at or timezone.now()
    letter.save(update_fields=["pinned_at", "opened_at"])


def _bin(wall, person):
    if not person.is_authenticated:
        return Paper.objects.none()
    return Paper.objects.filter(wall=wall, binned_by=person, binned_at__isnull=False)


def take_out(wall, person):
    """Empties someone's bin in this room for good. Returns how many papers are gone."""
    rubbish = _bin(wall, person)
    count = rubbish.count()
    rubbish.delete()
    return count


# ---- For the JSON described in documentation/critique.md ----------------------

def critique_as_json(wall, viewer):
    house.visit(wall)
    owner = wall == viewer
    papers = Paper.objects.filter(wall=wall).select_related("author")
    letters = papers.filter(kind=Paper.LETTER, binned_at=None, pinned_at=None)
    return {
        "version": 1,
        "username": wall.get_username(),
        "can_write": viewer.is_authenticated,
        # They stand in the room.
        "critics": [
            {"key": key, "name": CRITICS[key].name, "job": CRITICS[key].job, "asks": CRITICS[key].asks} for key in REVIEWERS
        ],
        "papers": [paper_as_json(paper, viewer) for paper in papers.public()],
        "mail": {
            # Visitors see how high the pile is, and nothing else.
            "letters": [paper_as_json(letter, viewer) for letter in letters] if owner else [],
            "count": letters.count(),
        },
        "bin": [paper_as_json(paper, viewer) for paper in _bin(wall, viewer).select_related("author").order_by("binned_at")],
        "elsewhere": _elsewhere(wall),
    }


def paper_as_json(paper, viewer):
    yours = paper.author_id is not None and paper.author_id == viewer.pk
    critic, job = introduce(paper.critic)
    return {
        "id": paper.pk,
        "kind": paper.kind,
        "album": paper.favorite_id,
        "on": paper.on_id,
        "by": {
            "name": paper.author.get_username() if paper.author_id else critic,
            "is_you": yours,
            # Real people have none, so nobody can be taken for a critic.
            "house": None if paper.author_id else job,
        },
        "title": paper.title,
        "text": paper.text,
        "look": {"paper": paper.paper, "pen": paper.pen, "hand": paper.hand},
        "doodle": paper.doodle,
        "spot": {"x": paper.x, "y": paper.y, "turn": paper.turn},
        "written_at": paper.written_at,
        "opened": paper.opened_at is not None,
        "pinned": paper.pinned_at is not None,
        "yours_to_move": yours or paper.wall_id == viewer.pk,
    }


def _elsewhere(wall):
    """What other people wrote about the albums on this wall, on their own walls. The newest first."""
    groups = set(FavoriteAlbum.objects.filter(author=wall).values_list("release_group", flat=True))
    reviews = (
        Paper.objects.public().filter(kind=Paper.REVIEW, author__isnull=False, favorite__release_group__in=groups)
        .exclude(wall=wall).exclude(author__username__contains="@")  # they have no public wall yet
        .select_related("author", "favorite").order_by("-written_at")[:200]
    )
    found = defaultdict(list)
    for review in reviews:
        pages = found[str(review.favorite.release_group)]
        if len(pages) < REVIEWS_ELSEWHERE:
            pages.append({
                "id": review.pk, "username": review.author.get_username(), "album": review.favorite_id,
                "title": review.title, "text": review.text, "written_at": review.written_at,
                "look": {"paper": review.paper, "pen": review.pen, "hand": review.hand},
            })
    return found
