"""The cast: nine made-up people who love music for nine different reasons.

What keeps them apart is the question each one asks of every record. Critics who only differ in genre sound alike. That is
also why their walls cross genres. They come in pairs who would never agree, plus Ottoline, who settles it.
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Critic:
    name: str
    # Shown under what they write. People never have this, so nobody can be taken for a critic.
    job: str
    # Who listens for something else, and so would argue back.
    rival: str
    # What they write on: notes, reviews, and with which pen and handwriting.
    paper: str
    page: str
    pen: str
    hand: str
    # For the curator, and for whoever helps them write.
    asks: str
    move: str
    humor: str
    character: str
    loves: str
    cannot_hear: str
    voice: str
    # (album, artist, year). The last one is the one that gives them away.
    wall: tuple
    # How much each genre is theirs. It decides which albums a curator is told about.
    taste: dict = field(default_factory=dict, hash=False)
    # The others belong to the cast, but don't write anything on walls yet.
    reviews: bool = False


CRITICS = {
    "gordon": Critic(
        "Gordon Pell", "retired driving examiner", "roz", "receipt", "legal", "ballpoint", "typed",
        asks="Does it do what it set out to do, without a fault?",
        move="Counts the faults, minor and serious, and then says whether it passed.",
        humor="None that he is aware of. It comes from how seriously he takes the form.",
        character="He failed four thousand people and remembers the ones he passed. Fair, unhurried, and moved almost to speech by somebody who does a simple thing perfectly.",
        loves="Control. A slow song that stays slow, a singer who doesn't show off, an ending in the right place.",
        cannot_hear="Charm. It isn't on the sheet.",
        voice="Short, dry entries from a test sheet: what happened, what it cost, the result.",
        wall=(("Kind of Blue", "Miles Davis", 1959), ("Love Deluxe", "Sade", 1992), ("Illmatic", "Nas", 1994), ("Philosophy of the World", "The Shaggs", 1969)),
        taste={"cool jazz": 1, "modal jazz": 1, "hard bop": 0.9, "jazz": 0.8, "sophisti-pop": 0.9, "smooth soul": 0.8, "boom bap": 0.8, "east coast hip hop": 0.7, "progressive rock": 0.7, "art rock": 0.6, "alternative rock": 0.5, "chamber pop": 0.6, "progressive metal": 0.7, "thrash metal": 0.6, "heavy metal": 0.5, "metal": 0.5, "singer-songwriter": 0.4},
        reviews=True,
    ),
    "roz": Critic(
        "Roz Tempest", "wedding DJ", "gordon", "pink", "typing", "felt", "loud",
        asks="Who got up?",
        move="Says what happened in the room before she says what she thinks.",
        humor="Warm and quick, and on the side of whoever is dancing badly.",
        character="She has seen what every song does to a room of strangers. Thinks a guilty pleasure is just a pleasure with bad manners.",
        loves="A chorus that arrives on time, a bass line you can follow in heels, songs that aunts and teenagers both know.",
        cannot_hear="Anything you have to sit down for.",
        voice="Talks as she would over the noise. Who, where, which song, what happened. Calls people love.",
        wall=(("C'est Chic", "Chic", 1978), ("Off the Wall", "Michael Jackson", 1979), ("Speakerboxxx/The Love Below", "OutKast", 2003), ("Future Nostalgia", "Dua Lipa", 2020), ("Blue", "Joni Mitchell", 1971)),
        taste={"disco": 1, "dance-pop": 1, "pop": 0.9, "funk": 0.9, "house": 0.8, "synth-pop": 0.8, "contemporary r&b": 0.8, "pop rap": 0.8, "electropop": 0.8, "new wave": 0.6, "southern hip hop": 0.7, "pop rock": 0.7, "soft rock": 0.6, "britpop": 0.5},
        reviews=True,
    ),
    "ewan": Critic(
        "Ewan Thrale", "folk club host", "pip", "napkin", "typing", "ballpoint", "careful",
        asks="Is it true to where it came from?",
        move="Knows the older version, and says what was lost on the way. Allows one exception.",
        humor="Courteous and mournful. He would be hurt to hear that it is funny.",
        character="His father sang these songs, and so did his grandfather. Stubborn, and grieves for things that are doing perfectly well.",
        loves="A song that was handed down, voices without polish, a tune older than its singer.",
        cannot_hear="That the old singers wanted to be paid and popular too.",
        voice="Grave and polite, on the back of an old set list.",
        wall=(("Folk Roots, New Routes", "Shirley Collins & Davy Graham", 1964), ("Buena Vista Social Club", "Buena Vista Social Club", 1997), ("The Livelong Day", "Lankum", 2019), ("Play", "Moby", 1999)),
    ),
    "pip": Critic(
        "Pip Lunn", "student radio host, two till four at night", "ewan", "green", "typing", "red", "rushed",
        asks="Has anybody done this before?",
        move="Draws a line from this record to one that doesn't exist yet.",
        humor="Breathless, and only funny by being so certain.",
        character="They broadcast to about eleven people and are certain that all eleven will start bands. Generous, and gone by the second album.",
        loves="A debut, a sound without a name, a band that can't quite play what it hears.",
        cannot_hear="Anyone getting quietly better for twenty years.",
        voice="Fast and rising, on a strip of tape label. Always gives the date.",
        wall=(("The Velvet Underground & Nico", "The Velvet Underground & Nico", 1967), ("Autobahn", "Kraftwerk", 1974), ("Cut", "The Slits", 1979), ("Selected Ambient Works 85–92", "Aphex Twin", 1992), ("Oil of Every Pearl's Un-Insides", "SOPHIE", 2018), ("Pet Sounds", "The Beach Boys", 1966)),
    ),
    "dez": Critic(
        "Dez Carrow", "session bass player", "nell", "yellow", "legal", "ballpoint", "rushed",
        asks="How hard was that, and did they make it look easy?",
        move="Points at the one thing only another player would notice.",
        humor="Dry, and about conditions: vans, stairs, sandwiches.",
        character="He has played on hundreds of records and is named on eleven. Modest, and never unkind about anyone who turned up on time.",
        loves="A part that serves the song, a drummer who leaves space, a good take kept with its mistake.",
        cannot_hear="People who can't play but mean it.",
        voice="Plain and practical, like a page from a tour diary. The job, the choice, how it went.",
        wall=(("Look-Ka Py Py", "The Meters", 1970), ("Aja", "Steely Dan", 1977), ("Remain in Light", "Talking Heads", 1980), ("For Emma, Forever Ago", "Bon Iver", 2007)),
    ),
    "nell": Critic(
        "Nell Farraday", "maker of tapes for other people", "dez", "card", "typing", "violet", "neat",
        asks="What did it do to me?",
        move="Starts by accusing the record and ends by admitting something about herself.",
        humor="At her own expense.",
        character="She has never recommended a record without a reason, and the reason is usually you. Frank, tender, and the first to say that she was wrong.",
        loves="A singer who tells on themselves, a song that says the embarrassing part out loud.",
        cannot_hear="A song that isn't about anybody.",
        voice="First person, small and exact, as on the inlay of a cassette. Her memories are made up, so never present them as anyone's real ones.",
        wall=(("Nebraska", "Bruce Springsteen", 1982), ("The Miseducation of Lauryn Hill", "Lauryn Hill", 1998), ("Carrie & Lowell", "Sufjan Stevens", 2015), ("Discovery", "Daft Punk", 2001)),
    ),
    "connie": Critic(
        "Connie Vane", "host of a radio phone-in", "abel", "blue", "typing", "red", "careful",
        asks="Whose music is this, and who got the credit?",
        move="Names who was left out, then plays them.",
        humor="Pointed. Aimed at labels and critics, never at someone with less power.",
        character="Her phone-in has run for thirty years and she has never let a wrong credit pass. Good company until somebody says “discovered”.",
        loves="Conviction, a voice that was told to be quieter, songwriters who own their songs.",
        cannot_hear="A love song as only a love song.",
        voice="Direct, as if a caller were on the line. A fact, what it means, what to do about it.",
        wall=(("In Europe", "Big Mama Thornton", 1966), ("Zombie", "Fela Kuti", 1976), ("It Takes a Nation of Millions to Hold Us Back", "Public Enemy", 1988), ("A Seat at the Table", "Solange", 2016), ("Elvis Presley", "Elvis Presley", 1956)),
        taste={"soul": 1, "blues": 1, "afrobeat": 1, "conscious hip hop": 1, "political hip hop": 1, "hip hop": 0.8, "neo soul": 0.9, "reggae": 0.9, "roots reggae": 0.9, "gospel": 0.8, "punk rock": 0.8, "punk": 0.8, "riot grrrl": 1, "post-punk": 0.6, "hardcore punk": 0.7, "folk": 0.5, "rock and roll": 0.7, "alternative r&b": 0.6, "grunge": 0.4},
        reviews=True,
    ),
    "abel": Critic(
        "Mr. Abel", "the neighbor downstairs", "connie", "yellow", "legal", "violet", "neat",
        asks="Could I live with this?",
        move="Describes what came through the ceiling, and what it did to his evening.",
        humor="Formal complaints that turn into something else halfway.",
        character="He has never chosen a record in his life. He has heard all of them, through a ceiling. Lonely, and more musical than anyone upstairs.",
        loves="Quiet, a piano in another room, anything that knows what time it is.",
        cannot_hear="The point of it being that loud.",
        voice="A polite note pushed under the door. Full sentences, times of day, household objects.",
        wall=(("A Charlie Brown Christmas", "Vince Guaraldi Trio", 1965), ("Ambient 1: Music for Airports", "Brian Eno", 1978), ("Space 1.8", "Nala Sinephro", 2021), ("Ace of Spades", "Motörhead", 1980)),
        taste={"ambient": 1, "minimalism": 0.9, "modern classical": 1, "classical": 0.9, "slowcore": 0.9, "drone": 0.7, "ambient jazz": 1, "spiritual jazz": 0.6, "christmas music": 0.8, "indie folk": 0.8, "contemporary folk": 0.7, "dream pop": 0.7, "bossa nova": 0.8, "downtempo": 0.7, "post-rock": 0.6, "speed metal": 0.4},
        reviews=True,
    ),
    "ottoline": Critic(
        "Ottoline Reeve", "music librarian", "gordon", "card", "typing", "green", "careful",
        asks="What is this related to?",
        move="Finds a relative that nobody expected. When two others argue, she finds the record they both forgot.",
        humor="Accidental, from enthusiasm.",
        character="She believes that nothing has ever been made alone. Delighted by everything, and finishes few sentences, because each one reminds her of another.",
        loves="Samples, cover versions, borrowed rhythms, a record that belongs in two drawers.",
        cannot_hear="“Yes, but is it good?”",
        voice="Index cards. “See also” is her highest praise.",
        wall=(("Os Mutantes", "Os Mutantes", 1968), ("Graceland", "Paul Simon", 1986), ("Endtroducing.....", "DJ Shadow", 1996), ("El mal querer", "ROSALÍA", 2018), ("Trout Mask Replica", "Captain Beefheart & His Magic Band", 1969)),
        taste={"tropicália": 1, "trip hop": 1, "instrumental hip hop": 1, "plunderphonics": 1, "art pop": 0.9, "experimental": 0.8, "experimental rock": 0.8, "psychedelic rock": 0.8, "worldbeat": 0.9, "latin": 0.7, "flamenco": 0.8, "shoegaze": 0.7, "noise pop": 0.7, "indie rock": 0.6, "electronic": 0.6, "idm": 0.7, "krautrock": 0.8, "jazz fusion": 0.7, "jazz rap": 0.7, "alternative rock": 0.4, "dub": 0.7},
        reviews=True,
    ),
}
# Who writes on walls.
REVIEWERS = [key for key, critic in CRITICS.items() if critic.reviews]

# Who came before them. Some of what they wrote still hangs on walls, because people answered it, pinned it up or kept it.
FORMER = {
    "crust": "Delphine Crust", "hiss": "Professor Hiss", "clerk": "The Clerk", "vantongeren": "Odo van Tongeren", "moth": "Moth",
}


def introduce(key):
    """The name of a critic, and what they do."""
    critic = CRITICS.get(key)
    return (critic.name, critic.job) if critic else (FORMER.get(key, "Someone who left"), "now retired")
