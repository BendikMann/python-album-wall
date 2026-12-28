from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class PaperQuerySet(models.QuerySet):
    def hanging(self):
        """What isn't in a bin, and isn't stuck to something that is."""
        return self.filter(binned_at=None).filter(Q(on=None) | Q(on__binned_at=None))

    def pinned_letters(self, wall):
        """The letters that hang on a wall."""
        return self.filter(kind=Paper.LETTER, wall=wall, binned_at=None, pinned_at__isnull=False)

    def public(self):
        """What every visitor may read. Letters are private until the owner pins them up."""
        pinned = Q(pinned_at__isnull=False)
        # The notes on a letter go back in the envelope with it.
        on_paper = Q(on=None) | ~Q(on__kind=Paper.LETTER) | Q(on__pinned_at__isnull=False)
        return self.hanging().filter(~Q(kind=Paper.LETTER) | pinned).filter(on_paper)


class Paper(models.Model):
    """Something that someone wrote and left on a wall."""

    NOTE, REVIEW, LETTER = "note", "review", "letter"
    KINDS = {NOTE: "sticky note", REVIEW: "review", LETTER: "letter"}

    kind = models.CharField(max_length=10, choices=KINDS)
    wall = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="papers_here")
    # Either a real person or one of the made-up critics in critique/house.py.
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, related_name="papers_written")
    critic = models.CharField(max_length=20, blank=True)

    # A review is about an album. A note is stuck to an album, or to another paper.
    favorite = models.ForeignKey("chronology.FavoriteAlbum", on_delete=models.CASCADE, null=True, related_name="papers")
    on = models.ForeignKey("self", on_delete=models.CASCADE, null=True, related_name="notes")
    # What a curator wrote for this critic. Empty for people, and for the critics' ready-made lines.
    opinion = models.ForeignKey("Opinion", on_delete=models.CASCADE, null=True, related_name="papers")

    title = models.CharField(max_length=120, blank=True)
    text = models.TextField(blank=True)
    # The names of a paper, a pen and a handwriting, see critique/stationery.py.
    paper = models.CharField(max_length=20)
    pen = models.CharField(max_length=20)
    hand = models.CharField(max_length=20)
    doodle = models.JSONField(default=list)
    # Where the middle of a note is, from the middle of what it is on, and how far it is turned, in radians.
    x = models.FloatField(default=0)
    y = models.FloatField(default=0)
    turn = models.FloatField(default=0)

    written_at = models.DateTimeField(default=timezone.now)
    opened_at = models.DateTimeField(null=True)
    pinned_at = models.DateTimeField(null=True)
    binned_at = models.DateTimeField(null=True)
    # Whoever threw it away can fish it out again. Everyone has a bin of their own in every room.
    binned_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")

    objects = PaperQuerySet.as_manager()

    class Meta:
        ordering = ["written_at", "id"]
        constraints = [
            models.CheckConstraint(name="paper_has_one_author", condition=Q(author=None) ^ Q(critic="")),
        ]

    def __str__(self):
        return f"{self.get_kind_display()} by {self.author or self.critic} on the wall of {self.wall}"


class Opinion(models.Model):
    """What a curator had a house critic say about an album. It hangs on walls once it is published."""

    critic = models.CharField(max_length=20)
    release_group = models.UUIDField(db_index=True)
    note = models.TextField(blank=True)
    headline = models.CharField(max_length=120, blank=True)
    review = models.TextField(blank=True)
    published_at = models.DateTimeField(null=True)
    written_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["critic", "release_group"], name="one_opinion_for_each_album")]
        default_permissions = ()
        permissions = [("curate", "Can write what the house critics say")]

    def __str__(self):
        return f"{self.critic} on {self.release_group}"


class AlbumPress(models.Model):
    """The published reviews of an album. critique/press.py fills it in from MusicBrainz and Wikipedia."""

    release_group = models.UUIDField(primary_key=True)
    # [{"name": "Pitchfork", "url": "https://…"}, …]. The address is empty when it isn't known.
    reviews = models.JSONField(default=list)
    loaded_at = models.DateTimeField(null=True)
    last_failure = models.DateTimeField(null=True)


class HouseVisit(models.Model):
    """What a house critic has already had an opinion about, so that nothing comes back after it was thrown away."""

    wall = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    # Such as "album 12", "review 5", "10 years" or "opinion 3 note 12".
    occasion = models.CharField(max_length=40)
    # Which line was used, so that a wall doesn't hear the same one twice. Empty when the critic said nothing.
    line = models.CharField(max_length=12, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["wall", "occasion"], name="one_visit_for_each_occasion")]
