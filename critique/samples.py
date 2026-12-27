"""What the made-up people of `manage.py sample_walls` wrote to each other."""
from uuid import UUID

from django.contrib.auth.models import User

from chronology.models import FavoriteAlbum
from critique.models import Paper

OK_COMPUTER = UUID("b1392450-e666-3926-a536-22c65f834433")
SHARED = UUID("34291a49-8df9-304e-bd39-16b11d829d5f")  # on the walls of marlow and junebug

REVIEWS = [
    ("static_hours", OK_COMPUTER, "Lost property", "typing", "felt", "typed",
     "I bought this copy for the sleeve and kept it for the quiet. It was raining, which I know is what everybody says, "
     "but it really was, and the shop had one working lamp.\n\nPeople call it cold. It isn't. It's a warm record in a cold "
     "room, and it has been trying to find the thermostat for about fifty minutes.\n\nIf you found this page: the third "
     "track, after midnight, with the window open. Then come and argue with me."),
    ("junebug", SHARED, "Property of June, side one", "legal", "ballpoint", "neat",
     "My aunt lent me this and I never gave it back, so technically this review is evidence.\n\nSide one is the best "
     "breakfast there is. Side two is the washing up, but with someone you like."),
]
NOTES = [
    ("junebug", OK_COMPUTER, "This again! (I own two copies.)", "pink", "violet", "neat", -0.3, 0.3, 0.12),
    ("static_hours", SHARED, "Wrong pressing. Right record.", "card", "felt", "typed", 0.24, 0.36, -0.07),
]
LETTERS = [
    ("junebug", "airmail", "ballpoint", "neat", True,
     "Dear Marlow,\n\nI walked the whole wall twice. The gap between the last two shelves is where I'd put something with a "
     "saxophone, but you didn't ask, so I'm telling you.\n\nCome and be rude about mine."),
    ("static_hours", "graph", "green", "rushed", False,
     "Your top row leans to the left. So does your taste. Both are load-bearing. Leave them."),
]


def add_samples():
    people = {user.username: user for user in User.objects.all()}
    marlow = people["marlow"]
    for name, group, title, paper, pen, hand, text in REVIEWS:
        favorite = FavoriteAlbum.objects.filter(author=people[name], release_group=group).first()
        Paper.objects.create(kind=Paper.REVIEW, wall=people[name], author=people[name], favorite=favorite,
                             title=title, text=text, paper=paper, pen=pen, hand=hand)
    for name, group, text, paper, pen, hand, x, y, turn in NOTES:
        favorite = FavoriteAlbum.objects.filter(author=marlow, release_group=group).first()
        Paper.objects.create(kind=Paper.NOTE, wall=marlow, author=people[name], favorite=favorite,
                             text=text, paper=paper, pen=pen, hand=hand, x=x, y=y, turn=turn)
    for name, paper, pen, hand, pinned, text in LETTERS:
        letter = Paper.objects.create(kind=Paper.LETTER, wall=marlow, author=people[name],
                                      text=text, paper=paper, pen=pen, hand=hand)
        if pinned:
            letter.opened_at = letter.pinned_at = letter.written_at
            letter.save()
