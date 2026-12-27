import json
from datetime import timedelta
from pathlib import Path
from uuid import UUID

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from chronology import cover_design
from chronology.models import Album, FavoriteAlbum, Wall
from critique import samples as critique_samples
from discovery.models import AlbumTaste

SAMPLES = Path(__file__).resolve().parents[2] / "sample_walls.json"


class Command(BaseCommand):
    help = "Runs the site with made-up people, to try out finding other walls. The real data isn't used or changed."

    def add_arguments(self, parser):
        parser.add_argument("--port", type=int, default=8001)
        parser.add_argument("--no-server", action="store_true", help="Only prepare the sample walls.")

    def handle(self, *args, **options):
        # The settings choose another database for this command. This stops it if they didn't.
        if not settings.SAMPLE_WALLS:
            raise CommandError("Run this as: python manage.py sample_walls")
        if settings.SITE_DOMAIN:
            raise CommandError("SITE_DOMAIN is set, and made-up people don't belong on a public site.")

        call_command("migrate", interactive=False, verbosity=0)
        if not User.objects.exists():
            add_samples()
        self.stdout.write(f"The sample walls are in {settings.DATABASES['default']['NAME']}.")
        if not options["no_server"]:
            self.stdout.write("For example: "
                              f"http://127.0.0.1:{options['port']}/api/walls/marlow/neighbors/")
            call_command("runserver", f"127.0.0.1:{options['port']}", use_reloader=False)


@transaction.atomic
def add_samples():
    samples = json.loads(SAMPLES.read_text(encoding="utf-8"))
    for group, album in samples["albums"].items():
        Album.objects.create(
            release=UUID(album["release"]), release_group=UUID(group), title=album["title"], artist=album["artist"],
            released=album["released"], looked_up=True,
            palette=cover_design.palette_from_text(f"{album['artist']} {album['title']}"),
        )
        AlbumTaste.objects.create(
            release_group=UUID(group), artists=album["artists"], genres=album["genres"], loaded=True
        )

    start = timezone.now() - timedelta(days=400)
    for number, wall in enumerate(samples["walls"]):
        # Nobody can log in as them.
        user = User.objects.create_user(wall["username"])
        if wall["setting"]:
            Wall.objects.create(owner=user, setting=wall["setting"])
        for position, group in enumerate(wall["albums"]):
            favorite = FavoriteAlbum.objects.create(
                author=user, release=UUID(samples["albums"][group]["release"]), release_group=UUID(group)
            )
            FavoriteAlbum.objects.filter(pk=favorite.pk).update(
                submission_date=start + timedelta(days=20 * position + number)
            )
    critique_samples.add_samples()
