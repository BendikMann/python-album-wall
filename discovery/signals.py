from django.conf import settings
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from chronology.models import FavoriteAlbum
from discovery import loader


@receiver(post_save, sender=FavoriteAlbum)
def load_genres_of_new_album(created, **kwargs):
    # So that they are usually there before someone looks for similar walls.
    if created and settings.LOAD_ALBUMS_IN_BACKGROUND:
        transaction.on_commit(loader.start)
