from django.conf import settings
from django.db import models
from django.db.models.constraints import UniqueConstraint


class FavoriteAlbum(models.Model):
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE
    )
    release = models.UUIDField()
    release_group = models.UUIDField()
    submission_date = models.DateTimeField(auto_now_add=True)

    UniqueConstraint("author", "release_group", name="unique_author_release_group")