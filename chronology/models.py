from django.conf import settings
from django.db import models


class FavoriteAlbum(models.Model):
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE
    )
    release = models.UUIDField()
    release_title = models.CharField(max_length=255, blank=True)
    submission_date = models.DateTimeField(auto_now_add=True)
