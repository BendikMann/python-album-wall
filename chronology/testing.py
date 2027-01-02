from datetime import datetime
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings

from music_brainz_integration import Release


class FakeMusicBrainz:
    """Answers lookups without a network. Tests can set `releases`, `unavailable` and `unknown`.

    `unavailable` can't be looked up now, and `unknown` are releases that MusicBrainz doesn't have.
    """

    def setUp(self):
        super().setUp()
        self.releases, self.unavailable, self.unknown = {}, set(), set()
        cache.clear()  # the counts of what people did in the last hour
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        settings = override_settings(MEDIA_ROOT=Path(folder.name))
        settings.enable()
        self.addCleanup(settings.disable)
        for name, replacement in (
            ("music_brainz_integration.get_releases", self._get_releases),
            ("chronology.album_loader.load_details", lambda release: None),
        ):
            patcher = patch(name, side_effect=replacement)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _get_releases(self, mbids):
        return {
            mbid: None if mbid in self.unknown
            else self.releases.get(mbid) or Release(str(mbid), f"Album {mbid}", "Artist", datetime(2024, 1, 1))
            for mbid in mbids if mbid not in self.unavailable
        }
