"""The house critics: made-up people who make sure that every wall gets talked about.

For albums on many walls, a curator writes what they say (critique/curation.py). For all others it is written here: a line
is picked by what is really on the wall, and each one is about the records, the years or the wall. Never about who
someone is.
"""
import hashlib
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from random import Random

from django.db import IntegrityError, transaction
from django.utils import timezone

from chronology.favorites import get_stacks
from critique.models import HouseVisit, Opinion, Paper
from critique.stationery import LENGTHS


@dataclass(frozen=True)
class Critic:
    name: str
    writes_for: str
    paper: str
    pen: str
    hand: str
    # For the curator, and for whoever helps them write. The question is what keeps them apart: critics who only differ
    # in genre sound alike.
    asks: str
    move: str
    humor: str
    character: str
    loves: str
    cannot_hear: str
    voice: str
    # Who listens for something else, and so would argue back.
    rival: str
    # How much each genre is theirs. It decides which albums they are suggested for.
    taste: dict = field(hash=False)


CRITICS = {
    "crust": Critic(
        "Delphine Crust", "Sleeve Notes Quarterly", "card", "ballpoint", "careful",
        "Was it hard to make, and did they pull it off?",
        "Notices the choice that only someone who writes songs would notice.",
        "Dry and professional. She is never funny about work that is done well.",
        "Wrote jingles for twenty years and still thinks in thirty-second pieces. Precise, a little vain, and impossible to fool about a tune.",
        "A melody you can carry home, a key change that was earned, a song that leaves early.",
        "Anything without a chorus. She calls it “the introduction”.",
        "Neat cards with timings on them.",
        "hiss",
        {"pop": 1, "power pop": 1, "pop rock": 0.8, "synth-pop": 0.8, "baroque pop": 0.8, "indie pop": 0.8, "dance-pop": 0.7, "disco": 0.4, "sophisti-pop": 0.4, "noise pop": 0.3},
    ),
    "hiss": Critic(
        "Professor Hiss", "The Journal of Surface Noise", "yellow", "red", "rushed",
        "How do these sounds work?",
        "Proves a point with a timestamp, and leaves the artist's life out of it.",
        "None that he is aware of.",
        "Believes that a perfect recording is a kind of lie. Excitable and scholarly, and hasn't noticed a lyric in forty years.",
        "Tape, feedback, echo, and the moment a sound falls apart.",
        "Words. He is always told that there are some.",
        "Lab notes in red pen, with measurements that nobody asked for.",
        "crust",
        {"shoegaze": 1, "ambient": 1, "drone": 1, "dub": 0.9, "noise pop": 0.8, "noise": 0.8, "dream pop": 0.8, "slowcore": 0.6, "experimental": 0.6, "post-rock": 0.5, "electronic": 0.3},
    ),
    "clerk": Critic(
        "The Clerk", "The record counter", "receipt", "felt", "typed",
        "What does it do to a room?",
        "Reports who bought it and what happened next, before the verdict.",
        "Deadpan. The itemizing is the joke.",
        "Has stood behind the counter since before you were born, and sold everyone else here their records. Praise from them is one word long.",
        "A bass line that knows where it is going, a drummer who leaves space, a good sample.",
        "Atmosphere. It does not scan at the till.",
        "Receipts, in capitals. Every verdict is itemized.",
        "hiss",
        {"funk": 1, "hip hop": 1, "soul": 1, "neo soul": 0.8, "jazz rap": 0.7, "boom bap": 0.7, "contemporary r&b": 0.7, "disco": 0.5, "instrumental hip hop": 0.5, "reggae": 0.5},
    ),
    "vantongeren": Critic(
        "Odo van Tongeren", "Gatefold & Garden", "napkin", "violet", "neat",
        "What did it grow from, and what grew from it?",
        "Links the record to a relative nobody expected. Settles arguments between the others.",
        "Accidental, from enthusiasm.",
        "A gardener who thinks an album should be walked through from gate to gate. Generous, pompous and endlessly patient.",
        "Ambition, side-long pieces, a sleeve that folds out.",
        "Brevity. Anything under thirty minutes is “a cutting”.",
        "Long sentences about plants and weather, on a napkin that runs out.",
        "moth",
        {"progressive rock": 1, "art rock": 1, "spiritual jazz": 0.9, "jazz": 0.8, "jazz fusion": 0.8, "art pop": 0.7, "psychedelic rock": 0.7, "avant-prog": 0.6, "chamber folk": 0.5, "post-rock": 0.5},
    ),
    "moth": Critic(
        "Moth", "a zine you haven't heard of", "pink", "felt", "loud",
        "Whose music is this, and who gets the credit?",
        "Reviews the reviewers.",
        "Angry and quick. Never at the expense of someone with less power.",
        "Runs a zine from a kitchen table and has no patience. The rudest of them and the first to be moved, which they never admit in the same sentence.",
        "Conviction, screaming that means something, records made with no money.",
        "Polish. Anything tidy is suspicious.",
        "Lower case, short, with one word in capitals.",
        "crust",
        {"punk": 1, "punk rock": 1, "hardcore punk": 1, "post-punk": 0.9, "industrial": 0.9, "industrial hip hop": 0.9, "noise rock": 0.9, "horrorcore": 0.7, "trap metal": 0.7, "metal": 0.6, "riot grrrl": 0.8},
    ),
}

# How many of them speak about the same album on one wall, when a curator wrote for more.
CRITICS_ON_ONE_ALBUM = 2

# ---- Notes on albums ----------------------------------------------------------

ANYTHING = [
    "I'm told this gets better. I'm told that a lot.",
    "Side two. We need to talk about side two.",
    "The bass player knew. Listen again. The bass player knew.",
    "A brave thing to hang at eye level.",
    "I liked this before I had to stand in front of it.",
    "Three good songs and a very nice font.",
    "Reviewed this once. I used the word 'competent'. I stand by it.",
    "I hummed along. I'd rather that stayed between us.",
    "Wonderful cover. I assume that's why it's here.",
    "The quiet bits are excellent. More of those.",
    "It insists upon the tambourine.",
    "You can hear the exact moment they ran out of budget.",
    "Fine. FINE. The last track is good.",
    "I own this too. We don't have to make it a thing.",
    "Someone was very proud of that reverb.",
    "I gave it four stars and then I heard it.",
    "The bridge in track three is doing all the work.",
    "Not the worst thing on this wall. Look around.",
    "It's called a B-side because it should B left off.",
    "I came here to hate this. Give me a minute.",
]


def about_album(album, year, stack, wall):
    """Lines that only fit this album in this place. `stack` is its year, the current favorite first."""
    title, artist = album.title, album.artist
    lines = []
    place = next((i for i, other in enumerate(stack) if other is album), 0)
    if place == 0 and len(stack) > 1:
        before = stack[1].title
        lines += [
            f"So this is what {before} was moved for. {before} would like a word.",
            f"Out with {before}, in with this. History will decide. I already have.",
            f"I can still see {before} sticking out behind it. So can everyone.",
        ]
        if len(stack) > 2:
            lines.append(f"{len(stack)} favorites for {year} alone. That's not a stack, that's a cry for an editor.")
    if place > 0:
        lines += [
            f"Demoted, but still here. {title} has more dignity than whatever is in front.",
            f"You put this behind {stack[0].title}. I saw. {title} saw.",
        ]
    count = wall.artists[artist]
    if count >= 3:
        lines.append(f"{artist}, {count} times on one wall. At this point they should be paying rent.")
    elif count == 2:
        lines.append(f"Two by {artist}. One was a statement. Two is a habit.")
    age = timezone.now().year - year
    if age >= 50:
        lines += [
            f"{year}. Back when albums were albums and nobody could hear the lyrics.",
            f"{year}! They mixed this by candlelight and it shows. Lovely.",
        ]
    elif age >= 25:
        lines += [
            f"{year} called. It wants to know why you skipped the singles.",
            f"Of everything {year} had to offer. And it had so much.",
        ]
    elif age <= 1:
        lines += [
            "Too soon to frame it. The glue isn't dry on the sleeve.",
            f"The favorite of {year}, already? I admire people who decide things.",
        ]
    if title and title.casefold() == artist.casefold():
        lines.append("Named after themselves. Confidence, or a deadline.")
    if len(title) > 45:
        lines.append("I ran out of note before I ran out of title.")
    elif 0 < len(title) <= 4:
        lines.append(f"“{title}.” Not a wasted letter. If only the drum solo had learned from it.")
    if len(album.discs) >= 2:
        lines.append(f"{len(album.discs)} discs. There is a superb single disc in here, trying to get out.")
    tracks = [track for disc in album.discs for side in disc["sides"] for track in side["tracks"]]
    longest = max(tracks, key=lambda track: track["seconds"] or 0, default=None)
    if longest and (longest["seconds"] or 0) >= 600:
        lines.append(f"“{longest['title']}” is {longest['seconds'] // 60} minutes long. I had a sandwich during it. A good one.")
    if tracks and tracks[0]["title"]:
        lines.append(f"They open with “{tracks[0]['title']}” and then just… keep going.")
    return lines


# ---- Reviews that were clipped from a magazine ---------------------------------

HEADLINES = [
    "{title}: A Reluctant Defence",
    "{artist} and the Art of Nearly",
    "Must We, {artist}?",
    "{title}, Reconsidered Under Protest",
    "In Which I Am Asked to Enjoy {title}",
    "{title}: Notes from the Second Listen",
]
OPENINGS = [
    "I first heard {title} through a wall, which remains the ideal way to encounter it. The wall took out the treble, and with it most of my objections.",
    "There are two kinds of people: those who own {title}, and those who have been told about it, at length, by the first kind. I was at a party. There was no way out.",
    "It is customary to begin with something generous. The sleeve of {title} is square, and arrived undamaged.",
    "Every generation gets the {artist} it deserves. I have gone through my conscience and can't find what we did.",
    "I put {title} on to clear the room. The room stayed. This is the story of my longest evening of {year} music.",
]
MIDDLES = [
    "{artist} play as though someone were timing them, and as though they were winning. The middle of the record sags in the way a good sofa sags: you complain, and then you don't get up.",
    "The production has that {year} sound, by which I mean that everyone was in the same room and at least one of them regretted it. Listen for the breath before the second verse. That's the best performance here, and it isn't credited.",
    "There is a moment, about two thirds of the way in, where {artist} stop trying to impress me. I was impressed. It passes.",
    "I have been told that it rewards repeated listening. So does a car alarm: in the end you find the rhythm. The difference is that by the fourth time I had stopped looking for the switch.",
    "People will tell you it's about loss. It's about forty minutes. Within those minutes, though, {artist} find a tune, lose it, and have the good manners to go back for it.",
]
CLOSINGS = [
    "Is it a masterpiece? No. Have I played it six times this week? That is between me and my downstairs neighbor.",
    "File it under {artist}, somewhere you can reach without having to explain yourself. Recommended, with my back turned.",
    "I would not have hung it here. I would have hung it one place to the left, and lower. Otherwise I have no notes, apart from these.",
    "My verdict: seven out of ten, and an apology to the drummer, who knows what I wrote last time.",
    "In short, I was wrong about {title}. I would thank everyone not to bring it up.",
]

# ---- Notes on what an owner wrote ----------------------------------------------

ON_REVIEWS = [
    "“Personal favorite.” As opposed to what, a professional one?",
    "Well argued. Wrong, but well argued.",
    "I've been doing this for thirty years and nobody lets ME write on the sleeve.",
    "Strong opening. I'd have stopped there.",
    "I agree with this and I'm furious about it.",
    "You mention how it makes you feel. In my day we mentioned the pressing plant.",
    "Finally, someone with an opinion. Shame about which one.",
]
ON_SHORT_REVIEWS = [
    "Is that it? I've written longer reviews of the door.",
    "Brief. Unlike the album.",
]
ON_LONG_REVIEWS = [
    "I got through all of it. The album is shorter.",
    "There's a good paragraph in here. I won't say which. I'd like you to worry.",
]

# ---- Mail about the wall --------------------------------------------------------

WELCOME = [
    "To whoever keeps this wall,\n\nIt has come to our attention that you have a wall. We cover those now.\n\nOne of us will be by from time to time to look at your records with our arms folded. Please don't tidy up on our account. We'll know.\n\nIf you disagree with something we've stuck to your albums, pull it off and throw it away. There's a bin. We're used to it.",
    "Dear occupant,\n\nI walked past and saw that somebody had left a perfectly good wall lying around. I've made a note of it. I've made several, in fact, and you'll find them stuck to your things.\n\nThere is no need to write back. Critics never read their mail. That's why we send it.\n\nWarmly, by our standards,",
]
YEARS = {
    5: "{years} years on the wall. That's no longer a phase, that's a shelf.\n\nI've had a good look, starting at {first} and working my way along with a small glass of something. {favorite} I understand. The rest I shall need to sit down for.\n\nDo go on.",
    10: "Ten years of music, on one wall, in public. I've known magazines with less to answer for.\n\nThere's a shape to it now. From {first} to {last} one can see a person making up their mind, and then hanging it up before it's dry. I mean that as praise. I checked.\n\n{favorite} should be higher.",
    20: "Twenty. I brought a chair.\n\nAt this size it stops being taste and becomes evidence. Between {first} and {last} you have contradicted yourself at least four times, and I found all of them more interesting than the bits where you were consistent.\n\nI'm recommending it to the others. They'll be awful about it.",
    40: "Forty years. I have been in museums with less wall.\n\nI have nothing clever to say, which, as you'll have gathered, is not like me. From {first} to {last}, and somebody had to like all of it.\n\nI'll see myself out.",
}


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
        self.clippings = papers.filter(kind=Paper.REVIEW).count()
        self.opinions = defaultdict(list)
        groups = {favorite.release_group for _, stack in self.stacks for favorite, _ in stack}
        for opinion in Opinion.objects.filter(published_at__isnull=False, release_group__in=groups).order_by("pk"):
            if opinion.critic in CRITICS:
                self.opinions[opinion.release_group].append(opinion)

    def next_critic(self, random):
        """They take turns, so that no one of them does all the talking."""
        least = min(self.critics[name] for name in CRITICS)
        name = random.choice([name for name in CRITICS if self.critics[name] == least])
        self.critics[name] += 1
        return name


def _key(line, names=()):
    """The same for the same joke about another album."""
    for name in sorted(filter(None, names), key=len, reverse=True):
        line = line.replace(name, "")
    return hashlib.sha256(re.sub(r"\d+", "", line).encode()).hexdigest()[:12]


def _pick(random, lines, used, names=()):
    """A line that this wall hasn't heard, if there is one left. Returns it with its key."""
    fresh = [line for line in lines if _key(line, names) not in used] or lines
    line = random.choice(fresh)
    used.add(_key(line, names))
    return line, _key(line, names)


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
    for years, text in YEARS.items():
        if len(wall.stacks) >= years and f"{years} years" not in seen:
            todo.append((f"{years} years", _mail_about_years(years, text)))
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
                paper="newsprint", pen="felt", hand="typed",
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
        papers, line = [], ""
        if newest or random.random() < (0.6 if place == 0 else 0.3):
            special = about_album(album, year, [other for _, other in stack], wall)
            names = [name for _, other in stack for name in (other.title, other.artist)]
            if special and all(_key(line, names) in used for line in special):
                special = []
            text, line = _pick(random, special if special and random.random() < 0.7 else ANYTHING, used, names)
            if len(text) > LENGTHS["note"]:  # because of a very long title
                text, line = _pick(random, ANYTHING, used)
            # Low and to one side, where it covers the least of the cover.
            side = random.choice([-1, 1])
            papers.append(_by(
                wall.next_critic(random), kind=Paper.NOTE, favorite=favorite, text=text,
                x=round(side * random.uniform(0.27, 0.36), 3), y=round(random.uniform(-0.36, -0.2), 3),
                turn=round(random.uniform(-0.2, 0.2), 3),
            ))
        if place == 0 and (newest or random.random() < 0.25):
            papers.append(_clipping(random, favorite, album, year, wall.owner.pk + wall.clippings))
            wall.clippings += 1
        return papers, line
    return write


def _clipping(random, favorite, album, year, number):
    # Titles can be a thousand characters long.
    names = {"title": _short(album.title), "artist": _short(album.artist), "year": year}
    # Different steps through each list, so that it takes long until two clippings on a wall have much in common.
    parts = [part[number * step % len(part)] for part, step in ((OPENINGS, 1), (MIDDLES, 2), (CLOSINGS, 3))]
    text = "\n\n".join(part.format(**names) for part in parts)
    return _by(
        random.choice(["crust", "hiss", "vantongeren"]), kind=Paper.REVIEW, favorite=favorite,
        title=HEADLINES[number % len(HEADLINES)].format(**names)[:120], text=text, paper="newsprint", pen="felt", hand="typed",
    )


def _short(name, most=60):
    return name if len(name) <= most else f"{name[:most].rsplit(' ', 1)[0]}…"


def _welcome(random, wall, used):
    text, line = _pick(random, WELCOME, used)
    return [_by("crust", kind=Paper.LETTER, text=text, paper="cream", hand="careful")], line


def _mail_about_years(years, text):
    def write(random, wall, used):
        stacks = wall.stacks
        _, album = random.choice(stacks)[1][0]
        letter = text.format(years=len(stacks), first=stacks[0][0], last=stacks[-1][0], favorite=_short(album.title))
        critic = {5: "hiss", 10: "vantongeren", 20: "crust", 40: "moth"}[years]
        return [_by(critic, kind=Paper.LETTER, text=letter, paper=random.choice(["cream", "hotel"]))], _key(text)
    return write


def answer(review):
    """What one of the critics has to say about a review its owner just wrote. They answer each review once."""
    occasion = f"review {review.favorite_id}"
    visits = HouseVisit.objects.filter(wall=review.wall)
    if visits.filter(occasion=occasion).exists():
        return []
    random, words = Random(f"{review.wall_id} {occasion}"), len(review.text.split())
    special = ON_SHORT_REVIEWS if words < 25 else ON_LONG_REVIEWS if words > 350 else []
    text, line = _pick(random, special or ON_REVIEWS, set(visits.values_list("line", flat=True)))
    HouseVisit.objects.create(wall=review.wall, occasion=occasion, line=line)
    note = _by(
        random.choice(list(CRITICS)), kind=Paper.NOTE, wall=review.wall, on=review, text=text,
        x=0.36, y=round(random.uniform(-0.36, -0.2), 3), turn=round(random.uniform(-0.15, 0.15), 3),
    )
    note.save()
    return [note]
