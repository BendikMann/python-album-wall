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
    known("Transatlanticism", "Death Cab for Cutie", 30), known("Homogenic", "Björk", 25), known("Led Zeppelin IV", "Led Zeppelin", 80),
    known("Death", "Death", 2),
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

    def test_forgives_small_misspellings(self):
        self._build()
        for query, title in (
            ("led zepplon", "Led Zeppelin IV"), ("raidohead computer", "OK Computer"), ("transatlantisism", "Transatlanticism"),
            ("homogenc bjork", "Homogenic"),
        ):
            with self.subTest(query=query):
                words = album_index.words_of(query)
                self.assertEqual(album_index.search(words), [])
                self.assertEqual([row["title"] for row in album_index.search_misspelled(words)], [title])
        self.assertEqual(album_index.search_misspelled(["zebra", "crossing"]), [])

    def test_counts_every_match(self):
        self._build()

        self.assertEqual(album_index.count(["death"]), 2)
        self.assertEqual(album_index.count(["le"]), 1)
        self.assertEqual(album_index.count(["zebra"]), 0)
        with patch("music_brainz_integration.ENOUGH", 1), \
                patch("music_brainz_integration.musicbrainz_mirror.get_albums", self._get_albums):
            found = music_brainz_integration.search_albums("death", limit=1)
        self.assertEqual((len(found.albums), found.total), (1, 2))

    def test_a_new_index_replaces_the_old_one(self):
        self._build()
        self._build()

        self.assertEqual(self._titles("computer"), ["OK Computer"])

    @staticmethod
    def _get_albums(ids):
        return [
            album | {"release_group_id": album["gid"], "mbid": "release", "kinds": ["Album"], "exact": False,
                     "date_year": 1997, "date_month": None, "date_day": None}
            for album in ALBUMS if album["gid"] in ids
        ]

    def test_typing_shows_what_the_index_has(self):
        self._build()
        with patch("music_brainz_integration.musicbrainz_mirror.get_albums", self._get_albums):
            albums, finished, *_ = music_brainz_integration.search_albums("ok computer by radioh", typing=True)

        self.assertEqual([album["title"] for album in albums], ["OK Computer"])
        self.assertFalse(finished)

    @patch("music_brainz_integration.musicbrainz_mirror.search_albums", return_value=[[], []])
    def test_misspellings_are_only_guessed_when_nothing_has_the_words(self, search):
        self._build()
        with patch("music_brainz_integration.musicbrainz_mirror.get_albums", self._get_albums):
            found = music_brainz_integration.search_albums("led zepplon")

        search.assert_called_once()
        self.assertEqual([album["title"] for album in found.albums], ["Led Zeppelin IV"])
        self.assertTrue(found.finished and found.guessed)
