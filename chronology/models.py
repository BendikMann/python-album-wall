from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


class PermanentAlbumError(Exception):
    """An album stays on the wall once the undo time is over."""


class Album(models.Model):
    """What is known about a release. It is saved here so that walls don't depend on MusicBrainz.

    chronology.album_loader fills it in after the album is first put on a wall.
    """

    release = models.UUIDField(primary_key=True)
    release_group = models.UUIDField()
    # Empty until the first lookup works.
    title = models.CharField(max_length=1000, blank=True)
    artist = models.CharField(max_length=1000, blank=True)
    # When the album first came out. It is never changed later, because it decides the stack.
    released = models.DateField(null=True)
    looked_up = models.BooleanField(default=False)
    # MusicBrainz was asked and has no such release, so it can't go on a wall.
    missing = models.BooleanField(default=False)

    gatefold = models.BooleanField(default=False)
    gatefold_known = models.BooleanField(default=False)
    discs = models.JSONField(default=list)
    # The names of the images that were found and saved, such as "front" and "sleeve-1".
    scans = models.JSONField(default=list)
    palette = models.JSONField(default=dict)
    # Part of the image addresses, so that browsers notice new images.
    art_version = models.PositiveIntegerField(default=0)
    details_loaded = models.BooleanField(default=False)
    last_failure = models.DateTimeField(null=True)

    def __str__(self):
        return f"{self.title or self.release} by {self.artist or 'unknown artist'}"


class Wall(models.Model):
    """What an owner chose for their wall. It doesn't exist until they choose something."""

    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True)
    # The place the wall hangs in, such as a bar or a record shop. The 3D wall knows which ones exist.
    setting = models.SlugField(max_length=40)


class FavoriteAlbumQuerySet(models.QuerySet):
    def delete(self):
        # Deleting an account still deletes its albums, because Django doesn't use this method for that.
        raise PermanentAlbumError("Take back one album at a time with FavoriteAlbum.delete().")


class FavoriteAlbum(models.Model):
    # The same album may be saved more than once: the history records every change of taste.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE
    )
    release = models.UUIDField()
    release_group = models.UUIDField(db_index=True)
    submission_date = models.DateTimeField(auto_now_add=True)

    objects = FavoriteAlbumQuerySet.as_manager()

    @property
    def undo_until(self):
        """When the album becomes permanent, or None if it already is."""
        end = self.submission_date + timedelta(minutes=settings.FAVORITE_UNDO_MINUTES)
        return end if timezone.now() < end else None

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermanentAlbumError("An album on a wall can't be changed.")
        super().save(*args, **kwargs)

    def delete(self, *args, never_existed=False, **kwargs):
        """`never_existed` is for an album that MusicBrainz turned out not to have, which never had a place."""
        if self.undo_until is None and not never_existed:
            raise PermanentAlbumError("This album is a permanent part of the wall.")
        return super().delete(*args, **kwargs)
