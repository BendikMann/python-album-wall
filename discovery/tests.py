from datetime import timedelta
from unittest.mock import patch
from uuid import NAMESPACE_URL, uuid4, uuid5

import psycopg
from django.contrib.auth.models import User
from django.core.management import CommandError, call_command
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from musicbrainzngs import NetworkError, ResponseError

from chronology.models import Album, FavoriteAlbum, Wall
from discovery import genres, loader, neighbors
from discovery.management.commands.sample_walls import add_samples
from discovery.matching import Neighborhood, Pick, TasteWall
from discovery.models import AlbumTaste

ROCK = {"alternative rock": 0.6, "art rock": 0.4}
JAZZ = {"modal jazz": 0.7, "jazz": 0.3}


def wall(owner, *albums):
    """Each album is (title, year, artist, genres)."""
    return TasteWall(owner, [
        Pick(number, title, title, year, True, ((artist, artist),), tags)
        for number, (title, year, artist, tags) in enumerate(albums)
    ])


def names(matches):
    return [match.wall.owner for match in matches]


class MatchingTests(SimpleTestCase):
    def test_two_people_with_one_shared_album_are_similar(self):
        similar, opposite = Neighborhood([
            wall("a", ("OK Computer", 1997, "Radiohead", ROCK)),
            wall("b", ("OK Computer", 1997, "Radiohead", ROCK), ("Blue", 1971, "Joni Mitchell", {})),
        ]).around("a")
        self.assertEqual((names(similar), opposite), (["b"], []))

    def test_album_says_more_than_artist_and_artist_more_than_genre(self):
        mine = [(f"Mine {year}", year, f"Me {year}", ROCK) for year in range(2000, 2006)]
        theirs = [(f"Theirs {year}", year, f"They {year}", ROCK) for year in range(2001, 2006)]
        similar, _ = Neighborhood([
            wall("me", *mine),
            wall("genre", *theirs, ("Other", 1990, "Someone", ROCK)),
            wall("artist", *theirs, ("Other", 1990, "Me 2000", ROCK)),
            wall("album", *theirs, mine[0]),
        ]).around("me")
        self.assertEqual(names(similar), ["album", "artist", "genre"])

    def test_opposites_need_enough_albums_and_nothing_in_common(self):
        rock = [(f"R{year}", year, f"Band {year}", ROCK) for year in range(2000, 2005)]
        jazz = [(f"J{year}", year, f"Trio {year}", JAZZ) for year in range(2000, 2005)]
        walls = [
            wall("rock", *rock), wall("jazz", *jazz), wall("short", *jazz[:1]),
            wall("same artist", *jazz[1:], ("J", 2010, "Band 2000", JAZZ)),
            wall("no genres", *[(f"N{year}", year, f"N {year}", {}) for year in range(2000, 2005)]),
        ]
        similar, opposite = Neighborhood(walls).around("rock")
        self.assertEqual((names(similar), names(opposite)), ([], ["jazz"]))
        ours, theirs = opposite[0].contrast
        self.assertEqual(ours.year, theirs.year)

    def test_large_wall_is_not_close_to_everyone(self):
        big = [(f"B{year}", year, f"Band {year}", {}) for year in range(1960, 2020)]
        neighborhood = Neighborhood([
            wall("big", *big), wall("big too", big[0], *[(f"X{y}", y, f"X {y}", {}) for y in range(1961, 2020)]),
            wall("small", big[0], ("Other", 2001, "Other", {})),
        ])
        walls = neighborhood.walls
        self.assertGreater(
            neighborhood.compare(walls["big"], walls["small"]).closeness,
            neighborhood.compare(walls["big"], walls["big too"]).closeness,
        )

    def test_comparing_works_the_same_both_ways(self):
        a = wall("a", ("1", 2000, "X", ROCK), ("2", 2001, "Y", JAZZ))
        b = wall("b", ("3", 2000, "X", ROCK), ("2", 2001, "Y", JAZZ), ("4", 2002, "Z", ROCK))
        neighborhood = Neighborhood([a, b])
        self.assertAlmostEqual(neighborhood.compare(a, b).closeness, neighborhood.compare(b, a).closeness)


class GenreTests(SimpleTestCase):
    @patch("musicbrainzngs.musicbrainz._safe_read")
    def test_reads_artists_and_genres_from_website(self, read):
        read.return_value = b"""{"genres": [{"name": "art rock", "count": 9}, {"name": "disliked", "count": 0}],
            "artist-credit": [{"name": "R", "artist": {"id": "1", "name": "Radiohead",
                                                       "genres": [{"name": "electronic", "count": 4}]}}]}"""
        artists, found = genres.find_taste(uuid4())
        self.assertEqual(artists, [{"id": "1", "name": "Radiohead"}])
        self.assertEqual(list(found), ["art rock", "electronic"])
        self.assertAlmostEqual(sum(found.values()), 1, places=3)

    @patch("musicbrainzngs.musicbrainz._safe_read")
    def test_other_lookups_still_read_xml(self, read):
        import musicbrainzngs
        read.return_value = (b'<metadata xmlns="http://musicbrainz.org/ns/mmd-2.0#">'
                             b'<release id="1"><title>Blue</title></release></metadata>')
        self.assertEqual(musicbrainzngs.get_release_by_id("1")["release"]["title"], "Blue")

    @patch("musicbrainzngs.musicbrainz._mb_request")
    def test_unknown_album_has_no_genres(self, request):
        cause = Exception()
        cause.code = 404
        request.side_effect = ResponseError(cause=cause)
        self.assertEqual(genres.find_taste(uuid4()), ([], {}))

    @override_settings(MUSICBRAINZ_DATABASE="host=nowhere")
    @patch("discovery.genres._ask_website", return_value=([], {"jazz": 1}))
    @patch("musicbrainz_mirror._connect")
    def test_uses_website_when_local_copy_fails_or_has_no_genres(self, connect, ask_website):
        connect.side_effect = psycopg.OperationalError("down")
        self.assertEqual(genres.find_taste(uuid4()), ([], {"jazz": 1}))
        connect.side_effect = None
        connect.return_value.__enter__.return_value.execute.return_value.fetchall.return_value = []
        self.assertEqual(genres.find_taste(uuid4()), ([], {"jazz": 1}))


class NeighborsApiTests(TestCase):
    def setUp(self):
        patcher = patch("discovery.genres.find_taste", side_effect=self.find_taste)
        self.asked = patcher.start()
        self.addCleanup(patcher.stop)
        self.genres = {}
        # Every test starts with the same ids again, so the last one's walls would look current.
        neighbors._cached["key"] = None

    def find_taste(self, group):
        return [{"id": f"by {group}", "name": f"Artist of {group}"}], self.genres.get(group, ROCK)

    def add(self, username, title, year=1997, tags=ROCK):
        user, _ = User.objects.get_or_create(username=username)
        release = uuid5(NAMESPACE_URL, title)
        Album.objects.get_or_create(release=release, defaults={
            "release_group": release, "title": title, "artist": "Artist", "looked_up": True, "details_loaded": True,
            "released": f"{year}-01-01" if year else None,
        })
        self.genres[release] = tags
        return FavoriteAlbum.objects.create(author=user, release=release, release_group=release)

    def get(self, username):
        response = self.client.get(reverse("neighbors-api", args=[username]))
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_shared_album_is_the_reason_and_comes_first(self):
        self.add("anna", "OK Computer")
        self.add("ben", "OK Computer")
        self.add("ben", "Blue", 1971)
        Wall.objects.create(owner=User.objects.get(username="ben"), setting="bar")
        [ben] = self.get("anna")["similar"]
        self.assertEqual((ben["username"], ben["setting"], ben["years"]), ("ben", "bar", 2))
        self.assertEqual(ben["reason"], "Both picked OK Computer for 1997")
        self.assertEqual([album["title"] for album in ben["albums"]], ["OK Computer", "Blue"])
        self.assertIn("large", ben["albums"][0]["front"])

    def test_opposite_shows_the_same_year_on_both_walls(self):
        for year in range(2000, 2004):
            self.add("anna", f"Rock {year}", year)
            self.add("ben", f"Jazz {year}", year, JAZZ)
        answer = self.get("anna")
        [ben] = answer["opposite"]
        self.assertEqual(ben["contrast"]["year"], 2003)
        self.assertEqual(ben["reason"], "2003: Rock 2003 here, Jazz 2003 there")
        self.assertEqual(ben["albums"][0]["title"], "Jazz 2003")
        self.assertEqual((answer["similar"], answer["others"]), ([], []))

    def test_empty_wall_still_leads_to_other_walls(self):
        User.objects.create(username="anna")
        User.objects.create(username="also empty")
        self.add("ben", "Blue", 1971)
        answer = self.get("anna")
        self.assertEqual([wall["username"] for wall in answer["others"]], ["ben"])
        self.assertEqual(answer["others"][0]["reason"], "One pick so far, for 1971")

    def test_leaves_out_walls_that_cannot_be_visited_and_albums_without_a_year(self):
        self.add("anna", "Blue", 1971)
        self.add("old@example.com", "Blue", 1971)
        self.add("undated", "Unknown", None)
        self.add("gone", "Blue", 1971)
        User.objects.filter(username="gone").update(is_active=False)
        answer = self.get("anna")
        self.assertEqual((answer["similar"], answer["opposite"], answer["others"]), ([], [], []))

    def test_changes_show_immediately(self):
        self.add("anna", "Blue", 1971)
        favorite = self.add("ben", "Blue", 1971)
        self.assertEqual(len(self.get("anna")["similar"]), 1)
        favorite.delete()
        self.assertEqual(self.get("anna")["similar"], [])

    def test_failed_genres_are_tried_again_later(self):
        self.add("anna", "Blue", 1971)
        self.asked.side_effect = NetworkError()
        with self.assertLogs("discovery.loader", "WARNING"):
            self.get("anna")
        self.get("anna")
        self.assertEqual(self.asked.call_count, 1)

        AlbumTaste.objects.update(last_failure=timezone.now() - timedelta(hours=1))
        self.asked.side_effect = self.find_taste
        self.assertTrue(self.get("anna")["complete"])
        self.assertEqual(loader.missing_groups(), set())

    def test_an_answer_that_nobody_expected_does_not_stop_the_other_albums(self):
        blue, odd = self.add("anna", "Blue", 1971), self.add("anna", "Odd", 1972)

        def find_taste(group):
            if group == odd.release_group:
                raise KeyError("count")
            return self.find_taste(group)

        self.asked.side_effect = find_taste
        with self.assertLogs("discovery.loader", "ERROR"):
            self.get("anna")
        self.assertTrue(AlbumTaste.objects.get(release_group=blue.release_group).loaded)
        # It waits like after any other failure, instead of asking again on every look at the wall.
        self.assertEqual(loader.missing_groups(), set())
        self.get("anna")
        self.assertEqual(self.asked.call_count, 2)

    def test_is_you_marks_the_visitor(self):
        self.add("anna", "Blue", 1971)
        self.add("ben", "Blue", 1971)
        self.client.force_login(User.objects.get(username="ben"))
        self.assertTrue(self.get("anna")["similar"][0]["is_you"])

    def test_unknown_wall(self):
        self.assertEqual(self.client.get(reverse("neighbors-api", args=["nobody"])).status_code, 404)


class SampleWallsTests(TestCase):
    def test_refuses_to_run_on_the_real_database(self):
        with self.assertRaises(CommandError):
            call_command("sample_walls", "--no-server")
        self.assertFalse(User.objects.exists())

    def test_every_sample_wall_leads_somewhere(self):
        add_samples()
        for user in User.objects.all():
            answer = self.client.get(reverse("neighbors-api", args=[user.username])).json()
            self.assertTrue(answer["similar"] + answer["opposite"] + answer["others"], user)
            self.assertTrue(answer["complete"])
