from django.conf import settings
from django.db import models


class FavoriteAlbum(models.Model):
    # The same album may be saved more than once: the history records every change of taste.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE
    )
    release = models.UUIDField()
    release_group = models.UUIDField()
    submission_date = models.DateTimeField(auto_now_add=True)
