from datetime import datetime
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch

from django.test import override_settings

from music_brainz_integration import Release


class FakeMusicBrainz:
    """Answers lookups without a network. Tests can set `releases` and `unavailable`."""

    def setUp(self):
        super().setUp()
        self.releases, self.unavailable = {}, set()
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
            mbid: self.releases.get(mbid) or Release(str(mbid), f"Album {mbid}", "Artist", datetime(2024, 1, 1))
            for mbid in mbids if mbid not in self.unavailable
        }
