from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, override_settings

import album_index
import music_brainz_integration


def known(title, artist, releases):
    return {"gid": str(uuid4()), "title": title, "artist": artist, "album": True, "release_count": releases}


ALBUMS = [
    known("Back in Black", "AC/DC", 90), known("OK Computer", "Radiohead", 39), known("Who’s Next", "The Who", 38),
    known("Transatlanticism", "Death Cab for Cutie", 30), known("Homogenic", "Björk", 25), known("Death", "Death", 2),
]


@override_settings(MUSICBRAINZ_DATABASE="host=mirror")
class AlbumIndexTests(SimpleTestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        settings = override_settings(ALBUM_INDEX=Path(folder.name) / "index.sqlite3")
        settings.enable()
        self.addCleanup(settings.disable)

    def _build(self):
        with patch("album_index.musicbrainz_mirror.known_albums", return_value=[ALBUMS[:4], ALBUMS[4:]]):
            self.assertEqual(album_index.build(), len(ALBUMS))

    def _titles(self, query):
        return [row["title"] for row in album_index.search(album_index.words_of(query))]

    def test_without_an_index_there_is_no_answer(self):
        self.assertIsNone(album_index.search(["death"]))

    def test_finds_words_in_any_order_and_unfinished(self):
        self._build()
        for query, title in (
            ("death cab for cutie transa", "Transatlanticism"), ("radiohead ok computer", "OK Computer"),
            ("whos ne", "Who’s Next"), ("who's next", "Who’s Next"), ("bjork", "Homogenic"), ("ac/dc", "Back in Black"),
        ):
            with self.subTest(query=query):
                self.assertEqual(self._titles(query), [title])
        self.assertEqual(self._titles("death"), ["Transatlanticism", "Death"])

    def test_what_people_type_can_not_break_the_query(self):
        self._build()
        for query in ('"', "* OR", "title:black", "-", "NEAR(a b)"):
            with self.subTest(query=query):
                self.assertIsNotNone(album_index.search(album_index.words_of(query)))

    def test_a_new_index_replaces_the_old_one(self):
        self._build()
        self._build()

        self.assertEqual(self._titles("computer"), ["OK Computer"])

    @patch("music_brainz_integration.musicbrainz_mirror.get_albums")
    def test_typing_shows_what_the_index_has(self, get_albums):
        self._build()
        get_albums.side_effect = lambda ids: [
            album | {"release_group_id": album["gid"], "mbid": "release", "kinds": ["Album"], "exact": False,
                     "date_year": 1997, "date_month": None, "date_day": None}
            for album in ALBUMS if album["gid"] in ids
        ]

        albums, finished = music_brainz_integration.search_albums("ok computer by radioh", typing=True)

        self.assertEqual([album["title"] for album in albums], ["OK Computer"])
        self.assertFalse(finished)
