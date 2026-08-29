import datetime
import unittest
from unittest.mock import patch
from uuid import uuid4

import music_brainz_integration


class TestMusicBrainzIntegration(unittest.TestCase):
    @patch("music_brainz_integration.musicbrainzngs.get_release_by_id")
    def test_get_release_information_parses_year_only_date(self, get_release_by_id):
        get_release_by_id.return_value = {
            "release": {
                "id": "release-1",
                "title": "Year Only",
                "artist-credit-phrase": "Artist",
                "date": "2024",
            }
        }

        release = music_brainz_integration.get_release_information(uuid4())

        self.assertEqual(release.date, datetime.datetime(2024, 1, 1))

    @patch("music_brainz_integration.musicbrainzngs.get_release_by_id")
    def test_get_release_information_parses_year_month_date(self, get_release_by_id):
        get_release_by_id.return_value = {
            "release": {
                "id": "release-2",
                "title": "Year Month",
                "artist-credit-phrase": "Artist",
                "date": "2024-07",
            }
        }

        release = music_brainz_integration.get_release_information(uuid4())

        self.assertEqual(release.date, datetime.datetime(2024, 7, 1))

    @patch("music_brainz_integration.musicbrainzngs.get_release_by_id")
    def test_get_release_information_allows_missing_date(self, get_release_by_id):
        get_release_by_id.return_value = {
            "release": {
                "id": "release-3",
                "title": "Undated",
                "artist-credit-phrase": "Artist",
            }
        }

        release = music_brainz_integration.get_release_information(uuid4())

        self.assertIsNone(release.date)

    @patch("music_brainz_integration.musicbrainzngs.get_image")
    def test_get_cover_art_returns_placeholder_when_missing_cover(self, get_image):
        get_image.side_effect = RuntimeError("missing cover")

        response, content_type = music_brainz_integration.get_cover_art(str(uuid4()))

        self.assertEqual(content_type, "image/svg+xml")
        self.assertIn(b"Cover not found", response)


if __name__ == "__main__":
    unittest.main()
