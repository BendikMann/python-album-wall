import datetime
import unittest
from unittest.mock import ANY, patch
from urllib.error import HTTPError
from uuid import uuid4

import musicbrainzngs
import psycopg
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

import music_brainz_integration
import musicbrainz_mirror


def album(title, artist="Artist", release_count=1, **date):
    row = {"title": title, "artist": artist, "mbid": str(uuid4()), "release_group_id": str(uuid4())}
    row |= {"album": True, "release_count": release_count, "kinds": ["Album"]}
    return row | {"date_year": 1997, "date_month": 5, "date_day": 21} | date


def website_album(title, **values):
    return {
        "id": str(uuid4()), "title": title, "first-release-date": "1997", "primary-type": "Album",
        "release-list": [{"id": "bootleg", "status": "Bootleg"}, {"id": "official", "status": "Official"}],
    } | values


@patch("music_brainz_integration.musicbrainzngs.search_release_groups")
@patch("music_brainz_integration.musicbrainz_mirror.search_albums")
class TestSearch(SimpleTestCase):
    def setUp(self):
        cache.clear()
        settings = override_settings(MUSICBRAINZ_DATABASE="host=mirror")
        settings.enable()
        self.addCleanup(settings.disable)

    def test_uses_only_the_mirror_when_it_finds_something(self, mirror, website):
        mirror.return_value = [
            [album("Day", release_count=9), album("Month", release_count=5, date_day=None), album("Year", date_month=None)], [],
        ]

        results, *_ = music_brainz_integration.search_albums(" OK  Computer")

        mirror.assert_called_once_with(
            [("OK Computer", ""), ("", "OK Computer")], 24, [("OK", "Computer"), ("Computer", "OK")], ANY
        )
        website.assert_not_called()
        self.assertEqual([result["date"] for result in results], ["1997-05-21", "1997-05", "1997"])

    def test_uses_the_website_when_the_mirror_fails_or_finds_nothing(self, mirror, website):
        website.return_value = {"release-group-list": [website_album("OK Computer")]}
        for error in (psycopg.OperationalError("down"), psycopg.errors.QueryCanceled("too slow")):
            mirror.side_effect = error
            with self.assertLogs("music_brainz_integration", "WARNING"):
                results, *_ = music_brainz_integration.search_albums("OK Computer")
            self.assertEqual([result["mbid"] for result in results], ["official"])

        mirror.side_effect, mirror.return_value = None, [[], []]
        self.assertEqual(len(music_brainz_integration.search_albums("radiohead ok comp")[0]), 1)

    def test_same_website_search_is_asked_once(self, mirror, website):
        mirror.return_value = [[], []]
        website.return_value = {"release-group-list": []}

        music_brainz_integration.search_albums("kid a")
        music_brainz_integration.search_albums("kid  a ")

        self.assertEqual(website.call_count, 1)

    def test_website_albums_without_a_year_or_a_release_are_left_out(self, mirror, website):
        mirror.return_value = [[], []]
        website.return_value = {"release-group-list": [
            website_album("Undated", **{"first-release-date": ""}), website_album("Empty", **{"release-list": []}),
        ]}

        self.assertEqual(music_brainz_integration.search_albums("x").albums, [])

    def test_known_records_come_before_unknown_ones_with_the_same_name(self, mirror, website):
        famous, tribute = album("OK Computer", "Radiohead", 39), album("Radiohead", "Various Artists", 1)
        mirror.return_value = [[tribute], [famous]]

        results, *_ = music_brainz_integration.search_albums("radiohead")

        self.assertEqual([result["title"] for result in results], ["OK Computer", "Radiohead"])

    def test_title_and_artist_need_no_by_between_them(self, mirror, website):
        real, tribute = album("OK Computer", "Radiohead", 39), album("OK Computer Tribute to Radiohead", "Quartet", 2)
        rows = {("ok computer radiohead", ""): [tribute], ("ok computer", "radiohead"): [real]}
        mirror.side_effect = lambda searches, limit, guesses, ticket: [rows.get(pair, []) for pair in searches + guesses]

        for query in ("ok computer radiohead", "radiohead ok computer"):
            results, *_ = music_brainz_integration.search_albums(query)
            self.assertEqual(results[0]["mbid"], real["mbid"])
        website.assert_not_called()

    def test_typing_does_not_start_slow_searches(self, mirror, website):
        self.assertEqual(music_brainz_integration.search_albums("dea", typing=True), ([], False, False, 0))

        mirror.assert_not_called()
        website.assert_not_called()

    def test_a_search_that_was_given_up_does_not_go_on_to_the_website(self, mirror, website):
        ticket = music_brainz_integration.Ticket()

        def newer_search(*args):
            ticket.cancel()
            raise psycopg.errors.QueryCanceled("cancelled")
        mirror.side_effect = newer_search

        with self.assertRaises(music_brainz_integration.Superseded):
            music_brainz_integration.search_albums("death", ticket=ticket)
        website.assert_not_called()

    def test_little_words_are_not_guessed_to_be_an_artist(self, mirror, website):
        mirror.return_value = [[album("Kid A", "Radiohead")], []]

        music_brainz_integration.search_albums("Kid A")

        self.assertEqual(mirror.call_args.args[2], [])

    def test_by_can_be_part_of_the_title_or_come_before_the_artist(self, mirror, website):
        exact, tribute, by_artist = album("Stand by Me"), album("Stand by Me Tribute"), album("Stand", "Me")
        mirror.return_value = [[tribute, exact], [], [by_artist]]

        results, *_ = music_brainz_integration.search_albums("stand by me")

        self.assertEqual(mirror.call_args.args[0][2], ("stand", "me"))
        self.assertEqual(results[-1]["title"], "Stand by Me Tribute")

    def test_what_people_type_can_not_break_the_website_query(self, mirror, website):
        query = music_brainz_integration._website_query('AC/DC "back - björk')

        self.assertEqual(query.count('"') % 2, 0)
        self.assertIn("artistname:bjork*", query)
        self.assertNotIn('"-"', query)


class TestMirrorSearch(SimpleTestCase):
    @patch("musicbrainz_mirror._search")
    @patch("musicbrainz_mirror._connect")
    def test_a_slow_guess_does_not_lose_the_other_results(self, connect, search):
        title, guess = {"exact": False, "release_count": 9}, {"exact": True, "release_count": 9}
        search.side_effect = [[title], psycopg.errors.QueryCanceled("too slow"), [guess]]

        results = musicbrainz_mirror.search_albums([("a b", "")], 5, [("a", "b"), ("b", "a")])

        self.assertEqual(results, [[title], [], [guess]])

    @patch("musicbrainz_mirror._search")
    @patch("musicbrainz_mirror._connect")
    def test_guesses_only_when_no_well_known_album_has_the_title(self, connect, search):
        for releases, searches in ((75, 1), (1, 2)):
            search.reset_mock()
            search.return_value = [{"exact": True, "release_count": releases}]

            musicbrainz_mirror.search_albums([("abbey road", "")], 5, [("abbey", "road")])

            self.assertEqual(search.call_count, searches)


@override_settings(MUSICBRAINZ_DATABASE="")
class TestWebsiteLimits(SimpleTestCase):
    @patch("musicbrainzngs.musicbrainz.time.sleep")
    @patch("musicbrainzngs.compat.build_opener")
    def test_gives_up_after_three_tries_with_a_timeout(self, build_opener, sleep):
        opener = build_opener.return_value.open
        opener.side_effect = TimeoutError

        with self.assertRaises(musicbrainzngs.WebServiceError):
            music_brainz_integration.search_albums("OK Computer")

        self.assertEqual(opener.call_count, 3)
        self.assertEqual(opener.call_args.kwargs, {"timeout": 10})

    @patch("music_brainz_integration.musicbrainz_mirror.search_albums", return_value=[[], []])
    @patch("musicbrainzngs.musicbrainz.time.sleep")
    @patch("musicbrainzngs.compat.build_opener")
    def test_hardly_waits_when_the_mirror_has_nothing(self, build_opener, sleep, mirror):
        opener = build_opener.return_value.open
        opener.side_effect = HTTPError("", 503, "busy", {}, None)

        with override_settings(MUSICBRAINZ_DATABASE="host=mirror"):
            found = music_brainz_integration.search_albums("nothing has this name")

        self.assertEqual((found.albums, found.finished), ([], True))
        opener.assert_called_once()
        self.assertEqual(opener.call_args.kwargs, {"timeout": 2})


@override_settings(MUSICBRAINZ_DATABASE="host=mirror")
@patch("music_brainz_integration.musicbrainzngs.get_release_by_id")
@patch("music_brainz_integration.musicbrainz_mirror.get_releases")
class TestGetReleases(SimpleTestCase):
    def test_asks_the_website_only_for_what_the_mirror_does_not_have(self, mirror, website):
        known, unknown = uuid4(), uuid4()
        mirror.return_value = [album("Known") | {"requested": known, "id": str(known)}]
        website.return_value = {"release": {"id": str(unknown), "title": "New", "date": "2024"}}

        releases = music_brainz_integration.get_releases([known, unknown, known])

        mirror.assert_called_once_with([known, unknown])
        self.assertEqual(website.call_count, 1)
        self.assertEqual(releases[known].date, datetime.datetime(1997, 5, 21))
        self.assertEqual(releases[unknown].title, "New")

    def test_uses_the_website_when_the_mirror_is_down(self, mirror, website):
        mirror.side_effect = psycopg.OperationalError("down")
        website.return_value = {
            "release": {"title": "Reissue", "date": "2011", "release-group": {"first-release-date": "1977-02-04"}}
        }

        with self.assertLogs("music_brainz_integration", "WARNING"):
            releases = music_brainz_integration.get_releases([mbid := uuid4()])

        self.assertEqual(releases[mbid].date, datetime.datetime(1977, 2, 4))

    def test_keeps_what_it_has_when_the_website_is_down_too(self, mirror, website):
        known = uuid4()
        mirror.return_value = [album("Known") | {"requested": known, "id": str(known)}]
        website.side_effect = musicbrainzngs.NetworkError("down")

        with self.assertLogs("music_brainz_integration", "WARNING"):
            releases = music_brainz_integration.get_releases([uuid4(), uuid4(), known])

        self.assertEqual(list(releases), [known])
        self.assertEqual(website.call_count, 1)

    def test_one_release_comes_from_the_mirror_too(self, mirror, website):
        known = uuid4()
        mirror.return_value = [album("Known") | {"requested": known, "id": str(known)}]

        self.assertEqual(music_brainz_integration.get_release_information(known).title, "Known")
        website.assert_not_called()

    def test_one_release_that_can_not_be_looked_up_raises(self, mirror, website):
        mirror.return_value = []
        website.side_effect = musicbrainzngs.NetworkError("down")

        with self.assertRaises(musicbrainzngs.WebServiceError):
            music_brainz_integration.get_release_information(uuid4())

    def test_a_deleted_release_does_not_hide_the_others(self, mirror, website):
        mirror.return_value = []
        other = uuid4()
        website.side_effect = [
            musicbrainzngs.ResponseError(cause=HTTPError("", 404, "Not Found", {}, None)),
            {"release": {"id": str(other), "title": "Other", "date": "2024"}},
        ]

        found = music_brainz_integration.get_releases([deleted := uuid4(), other])
        # None says that MusicBrainz was asked and doesn't have it, unlike a release that is left out.
        self.assertEqual((found[deleted], found[other].title), (None, "Other"))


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

    @patch("music_brainz_integration.musicbrainzngs.get_image", return_value=b"cover")
    def test_get_cover_art_only_asks_for_images_that_can_exist(self, get_image):
        release = str(uuid4())
        for coverid, size in (("../../release-group/x/front", 500), ("front/..", 500), ("", 500), ("front-250", 500)):
            with self.subTest(coverid=coverid):
                self.assertEqual(music_brainz_integration.get_cover_art(release, coverid, size)[1], "image/svg+xml")
        get_image.assert_not_called()

        for size in ("99999999999", "-5", "x", None):
            with self.subTest(size=size):
                self.assertEqual(music_brainz_integration.get_cover_art(release, "back", size), (b"cover", "image/jpeg"))
                get_image.assert_called_with(release, "back", "500")
        music_brainz_integration.get_cover_art(release, "12345", "1200")
        get_image.assert_called_with(release, "12345", "1200")


if __name__ == "__main__":
    unittest.main()
