"""The house critics: made-up people who make sure that every wall gets talked about.

For albums on many walls, a curator writes what they say (critique/curation.py). For all others it is picked from
critique/lines.py by what is really on the wall.
"""
import hashlib
from collections import Counter, defaultdict
from random import Random
from string import Formatter

from django.db import IntegrityError, transaction
from django.utils import timezone

from chronology.favorites import get_stacks
from critique import lines
from critique.cast import CRITICS, REVIEWERS
from critique.models import HouseVisit, Opinion, Paper
from critique.stationery import LENGTHS, TITLE

# How many of them speak about the same album on one wall, when a curator wrote for more.
CRITICS_ON_ONE_ALBUM = 2


# ---- Choosing -------------------------------------------------------------------

class _Wall:
    """What a critic sees when they walk in."""

    def __init__(self, owner):
        self.owner = owner
        self.stacks = [
            (year, [(favorite, album) for favorite, album in stack if album.looked_up and album.title])
            for year, stack in get_stacks(owner)[0]
        ]
        self.stacks = [(year, stack) for year, stack in self.stacks if stack]
        self.artists = Counter(album.artist for _, stack in self.stacks for _, album in stack)
        papers = Paper.objects.filter(wall=owner, author=None)
        self.critics = Counter(papers.filter(kind=Paper.NOTE).values_list("critic", flat=True))
        self.pages = papers.filter(kind=Paper.REVIEW).count()
        self.opinions = defaultdict(list)
        groups = {favorite.release_group for _, stack in self.stacks for favorite, _ in stack}
        for opinion in Opinion.objects.filter(published_at__isnull=False, release_group__in=groups).order_by("pk"):
            if opinion.critic in REVIEWERS:
                self.opinions[opinion.release_group].append(opinion)

    def next_critic(self, random):
        """They take turns, so that no one of them does all the talking."""
        least = min(self.critics[name] for name in REVIEWERS)
        name = random.choice([name for name in REVIEWERS if self.critics[name] == least])
        self.critics[name] += 1
        return name


def _key(line):
    """The same for the same line about another album."""
    return hashlib.sha256(line.encode()).hexdigest()[:12]


def _pick(random, choices, used):
    """A line that this wall hasn't heard, if there is one left. Returns it with its key."""
    line = random.choice([line for line in choices if _key(line) not in used] or choices)
    used.add(_key(line))
    return line, _key(line)


def _fitting(choices, facts):
    """The lines that only ask for what is known about this album."""
    return [line for line in choices if all(name in facts for _, name, _, _ in Formatter().parse(line) if name)]


def _facts(album, year, stack, wall):
    """What the critics can bring up. `stack` is its year, the current favorite first. A fact is left out unless it is true."""
    facts = {"title": _short(album.title), "artist": _short(album.artist), "year": year}
    place = next((i for i, other in enumerate(stack) if other is album), 0)
    if place:
        facts["instead"] = _short(stack[0].title)
    elif len(stack) > 1:
        facts["before"] = _short(stack[1].title)
    if len(stack) > 2:
        facts["favorites"] = len(stack)
    if wall.artists[album.artist] > 1:
        facts["times"] = wall.artists[album.artist]
    age = timezone.now().year - year
    if age >= 25:
        facts["age"] = age
    tracks = [track for disc in album.discs for side in disc["sides"] for track in side["tracks"] if track["title"]]
    if len(tracks) > 2:
        facts |= {"tracks": len(tracks), "opener": _short(tracks[0]["title"]), "closer": _short(tracks[-1]["title"])}
        if all(track["seconds"] for track in tracks):
            longest = max(tracks, key=lambda track: track["seconds"])
            facts["minutes"] = round(sum(track["seconds"] for track in tracks) / 60)
            if longest["seconds"] >= 420:
                facts |= {"long": _short(longest["title"]), "long_minutes": longest["seconds"] // 60}
    if len(album.discs) > 1:
        facts["discs"] = len(album.discs)
    return facts


def visit(owner):
    """Lets the critics look at whatever is new on a wall. Costs next to nothing when there is nothing new."""
    wall = _Wall(owner)
    visits = HouseVisit.objects.filter(wall=owner)
    seen, used = set(), set()
    for occasion, line in visits.values_list("occasion", "line"):
        seen.add(occasion)
        used.add(line)

    todo = []
    if "welcome" not in seen:
        todo.append(("welcome", _welcome))
    for years, (critic, text) in lines.YEARS.items():
        if len(wall.stacks) >= years and f"{years} years" not in seen:
            todo.append((f"{years} years", _mail_about_years(years, critic, text)))
    # The newest favorite always gets a note, so that adding one is never met with silence.
    newest = max((favorite.pk for _, stack in wall.stacks for favorite, _ in stack), default=None)
    for year, stack in wall.stacks:
        for place, (favorite, _) in enumerate(stack):
            if f"album {favorite.pk}" not in seen and favorite.release_group not in wall.opinions:
                todo.append((f"album {favorite.pk}", _notes(year, stack, place, favorite.pk == newest)))
    todo += _curated(wall, seen)
    for occasion, write in todo:
        try:
            with transaction.atomic():
                record = HouseVisit.objects.create(wall=owner, occasion=occasion)
                random = Random(f"{owner.pk} {occasion}")
                papers, record.line = write(random, wall, used)
                for paper in papers:
                    paper.wall = owner
                    paper.save()
                record.save(update_fields=["line"])
        except IntegrityError:
            continue  # someone else opened the wall at the same moment, and it was done for them


def _curated(wall, seen):
    """What curators wrote about the albums on this wall. An album that hangs here twice gets it once."""
    first = {}
    for _, stack in wall.stacks:
        for favorite, _ in stack:
            known = first.setdefault(favorite.release_group, favorite)
            if favorite.pk < known.pk:
                first[favorite.release_group] = favorite
    todo = []
    for group, opinions in wall.opinions.items():
        favorite = first[group]
        # Other walls with this album may hear from other critics.
        Random(f"{wall.owner.pk} {group}").shuffle(opinions)
        been = [o for o in opinions if any(opinion_occasion(o, kind, favorite.pk) in seen for kind in (Paper.NOTE, Paper.REVIEW))]
        opinions = (been + [o for o in opinions if o not in been])[:max(len(been), CRITICS_ON_ONE_ALBUM)]
        for place, opinion in enumerate(opinions):
            for kind, text in ((Paper.NOTE, opinion.note), (Paper.REVIEW, opinion.review)):
                occasion = opinion_occasion(opinion, kind, favorite.pk)
                if text and occasion not in seen:
                    todo.append((occasion, _hang(opinion, kind, favorite, place)))
    return todo


def opinion_occasion(opinion, kind, favorite_id):
    return f"opinion {opinion.pk} {kind} {favorite_id}"


def _hang(opinion, kind, favorite, place):
    def write(random, wall, used):
        # It takes the place of the ready-made lines, unless someone has already answered those.
        Paper.objects.filter(
            wall=wall.owner, author=None, opinion=None, favorite=favorite, binned_at=None, notes=None
        ).delete()
        if kind == Paper.REVIEW:
            return [_by(
                opinion.critic, kind=kind, favorite=favorite, opinion=opinion, title=opinion.headline, text=opinion.review,
                paper=CRITICS[opinion.critic].page,
            )], ""
        side = -1 if place % 2 else 1
        return [_by(
            opinion.critic, kind=kind, favorite=favorite, opinion=opinion, text=opinion.note,
            x=round(side * random.uniform(0.27, 0.36), 3), y=round(random.uniform(-0.36, -0.2), 3),
            turn=round(random.uniform(-0.2, 0.2), 3),
        )], ""
    return write


def _by(name, **about):
    critic = CRITICS[name]
    return Paper(**{"critic": name, "paper": critic.paper, "pen": critic.pen, "hand": critic.hand, **about})


def _notes(year, stack, place, newest):
    def write(random, wall, used):
        favorite, album = stack[place]
        facts = _facts(album, year, [other for _, other in stack], wall)
        papers, line = [], ""
        if newest or random.random() < (0.6 if place == 0 else 0.3):
            critic = wall.next_critic(random)
            special = [text for text in _fitting(lines.ABOUT_ALBUM[critic], facts) if _key(text) not in used]
            text, line = _pick(random, special if special and random.random() < 0.7 else lines.ANYTHING[critic], used)
            text = text.format(**facts)
            if len(text) > LENGTHS["note"]:  # because of very long titles
                text, line = _pick(random, lines.ANYTHING[critic], used)
            # Low and to one side, where it covers the least of the cover.
            side = random.choice([-1, 1])
            papers.append(_by(
                critic, kind=Paper.NOTE, favorite=favorite, text=text,
                x=round(side * random.uniform(0.27, 0.36), 3), y=round(random.uniform(-0.36, -0.2), 3),
                turn=round(random.uniform(-0.2, 0.2), 3),
            ))
        if place == 0 and (newest or random.random() < 0.25):
            papers.append(_page(favorite, facts, wall.owner.pk, wall.pages))
            wall.pages += 1
        return papers, line
    return write


def _page(favorite, facts, owner, pages):
    """A review from ready-made parts. The critics take turns, and each goes through their own parts."""
    critic = REVIEWERS[(owner + pages) % len(REVIEWERS)]
    parts, turn = lines.REVIEWS[critic], pages // len(REVIEWERS)
    # Every wall starts somewhere else in each list.
    texts = []
    for name, start in (("openings", owner), ("middles", owner // 2), ("closings", owner // 3)):
        fitting = _fitting(parts[name], facts)
        texts.append(fitting[(start + turn) % len(fitting)].format(**facts))
    headlines = parts["headlines"]
    return _by(
        critic, kind=Paper.REVIEW, favorite=favorite, text="\n\n".join(texts), paper=CRITICS[critic].page,
        title=headlines[(owner + turn) % len(headlines)].format(**facts)[:TITLE],
    )


def _short(name, most=60):
    return name if len(name) <= most else f"{name[:most].rsplit(' ', 1)[0]}…"


def _welcome(random, wall, used):
    text, line = _pick(random, lines.WELCOME, used)
    return [_by(lines.WELCOMES, kind=Paper.LETTER, text=text, paper="cream")], line


def _mail_about_years(years, critic, text):
    def write(random, wall, used):
        stacks = wall.stacks
        _, album = random.choice(stacks)[1][0]
        letter = text.format(years=len(stacks), first=stacks[0][0], last=stacks[-1][0], favorite=_short(album.title))
        return [_by(critic, kind=Paper.LETTER, text=letter, paper=random.choice(["cream", "hotel"]))], _key(text)
    return write


def answer(review):
    """What one of the critics has to say about a review its owner just wrote. They answer each review once."""
    occasion = f"review {review.favorite_id}"
    visits = HouseVisit.objects.filter(wall=review.wall)
    if visits.filter(occasion=occasion).exists():
        return []
    random, words = Random(f"{review.wall_id} {occasion}"), len(review.text.split())
    critic = random.choice(REVIEWERS)
    length = "short" if words < 25 else "long" if words > 350 else "any"
    text, line = _pick(random, lines.ON_REVIEWS[critic][length], set(visits.values_list("line", flat=True)))
    HouseVisit.objects.create(wall=review.wall, occasion=occasion, line=line)
    note = _by(
        critic, kind=Paper.NOTE, wall=review.wall, on=review, text=text,
        x=0.36, y=round(random.uniform(-0.36, -0.2), 3), turn=round(random.uniform(-0.15, 0.15), 3),
    )
    note.save()
    return [note]
