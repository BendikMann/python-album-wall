from django.db import models


class AlbumTaste(models.Model):
    """What an album says about someone's taste. discovery.loader fills it in from MusicBrainz."""

    release_group = models.UUIDField(primary_key=True)
    # [{"id": "<MusicBrainz id>", "name": "Radiohead"}, ...]
    artists = models.JSONField(default=list)
    # How much each genre describes the album, such as {"art rock": 0.4}. Together they are 1.
    genres = models.JSONField(default=dict)
    loaded = models.BooleanField(default=False)
    last_failure = models.DateTimeField(null=True)
