from django.core.management.base import BaseCommand

from chronology import album_loader
from chronology.models import Album


class Command(BaseCommand):
    help = "Loads what is still missing for albums on walls. The site also does this by itself, when a wall is opened."

    def add_arguments(self, parser):
        parser.add_argument("--again", action="store_true", help="Also look for new scans of albums that lack some.")

    def handle(self, *args, **options):
        if options["again"]:
            Album.objects.filter(looked_up=True).update(details_loaded=False)

        releases = album_loader.unfinished_releases()
        album_loader.look_up(list(Album.objects.filter(pk__in=releases, looked_up=False).values_list("pk", flat=True)))
        for number, release in enumerate(releases, 1):
            album_loader.load_details(release)
            album = Album.objects.get(pk=release)
            state = f"scans: {', '.join(album.scans) or 'none'}" if album.details_loaded else "failed, try again later"
            self.stdout.write(f"{number}/{len(releases)} {album}: {state}")
