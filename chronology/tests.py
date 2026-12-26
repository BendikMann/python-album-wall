from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from uuid import UUID, uuid4

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from musicbrainzngs import NetworkError

from chronology.models import Album, FavoriteAlbum, PermanentAlbumError
from chronology.testing import FakeMusicBrainz
from music_brainz_integration import Release


class HomeViewTests(TestCase):
    def test_homepage_renders_description_and_entry_links(self):
        response = self.client.get(reverse("home"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Album Wall")
        self.assertContains(response, "year-by-year record of each user's favorite albums")
        self.assertContains(response, reverse("login"))
        self.assertContains(response, reverse("signup"))


class CoverArtViewTests(TestCase):
    @patch("music_brainz_integration.musicbrainzngs.get_image")
    def test_cover_art_endpoint_returns_placeholder_when_cover_is_missing(self, get_image):
        get_image.side_effect = RuntimeError("missing cover")
        release_id = uuid4()

        response = self.client.get(reverse("album-cover", kwargs={"mbid": release_id}))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "image/svg+xml")
        self.assertContains(response, "Cover not found")

    @patch("music_brainz_integration.musicbrainzngs.get_image")
    def test_only_real_covers_are_cached(self, get_image):
        url = reverse("album-cover", kwargs={"mbid": uuid4()})

        get_image.side_effect = RuntimeError("temporary failure")
        self.client.get(url)
        get_image.side_effect = None
        get_image.return_value = b"cover"

        self.assertEqual(self.client.get(url).content, b"cover")
        self.assertEqual(self.client.get(url).content, b"cover")
        self.assertEqual(get_image.call_count, 2)

        # Everyone shares the same cached cover, logged in or not.
        self.client.force_login(User.objects.create_user(username="tester"))
        self.assertEqual(self.client.get(url).content, b"cover")
        self.assertEqual(get_image.call_count, 2)


class AlbumSearchViewTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(username="tester", password="secret123")
        self.client.login(username="tester", password="secret123")

    @patch("chronology.views.search_album_titles")
    def test_search_renders_results_and_selected_mbid(self, search_mock):
        search_mock.return_value = [
            {
                "title": "OK Computer",
                "mbid": "1234-abcd",
                "artist": "Radiohead",
                "date": "1997-05-21",
            }
        ]

        response = self.client.get(
            reverse("album-search"),
            {
                "q": "OK Computer",
                "selected_mbid": "1234-abcd",
                "selected_title": "OK Computer",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "OK Computer")
        self.assertContains(response, "1234-abcd")
        search_mock.assert_called_once_with("OK Computer")

    @patch("chronology.views.search_album_titles")
    def test_search_shows_error_when_musicbrainz_is_unreachable(self, search_mock):
        search_mock.side_effect = NetworkError("down")

        response = self.client.get(reverse("album-search"), {"q": "OK Computer"})

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "MusicBrainz search is temporarily unavailable.")

    @patch("chronology.views.search_album_titles", return_value=[])
    def test_select_release_creates_favorite_album(self, search_mock):
        release_id = uuid4()
        release_group_id = uuid4()

        response = self.client.post(
            reverse("album-search"),
            {
                "q": "OK Computer",
                "release_id": release_id,
                "release_group_id": release_group_id,
                "selected_title": "OK Computer (Deluxe)",
            },
            follow=True,
        )

        saved_album = FavoriteAlbum.objects.get(author=self.user)
        self.assertEqual(saved_album.release, release_id)
        self.assertEqual(saved_album.release_group, release_group_id)
        self.assertContains(response, "Album saved to your favorites.")
        self.assertContains(response, "OK Computer (Deluxe)")

    @patch("chronology.views.search_album_titles", side_effect=NetworkError("down"))
    def test_select_release_saves_when_musicbrainz_is_unreachable(self, search_mock):
        response = self.client.post(
            f"{reverse('album-search')}?q=OK+Computer",
            {"q": "OK Computer", "release_id": uuid4(), "release_group_id": uuid4()},
            follow=True,
        )

        self.assertEqual(FavoriteAlbum.objects.count(), 1)
        self.assertContains(response, "Album saved to your favorites.")

    @patch("chronology.views.search_album_titles", return_value=[])
    def test_select_release_with_invalid_ids_does_not_create_favorite(self, search_mock):
        for release_id, release_group_id in (("not-a-uuid", uuid4()), (uuid4(), "")):
            with self.subTest(release_id=release_id, release_group_id=release_group_id):
                response = self.client.post(
                    reverse("album-search"),
                    {
                        "q": "OK Computer",
                        "release_id": release_id,
                        "release_group_id": release_group_id,
                    },
                    follow=True,
                )

                self.assertEqual(FavoriteAlbum.objects.count(), 0)
                self.assertContains(response, "Could not save album. Invalid album identifier.")


class UserWallTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(username="tester")
        self.other = User.objects.create_user(username="other")
        self.client.force_login(self.user)

    def _save(self, user, release=None):
        return FavoriteAlbum.objects.create(author=user, release=release or uuid4(), release_group=uuid4())

    def test_unknown_user_is_not_found(self):
        self._save(self.user)

        for username in ("nobody", str(self.user.pk)):
            with self.subTest(username=username):
                wall = self.client.get(reverse("user-view", args=[username]))
                history = self.client.get(reverse("user-year-view", args=[username, 2024]))
                self.assertEqual(wall.status_code, 404)
                self.assertEqual(history.status_code, 404)

    def test_email_address_has_no_wall(self):
        User.objects.create_user(username="old@example.com")

        response = self.client.get(reverse("user-view", args=["old@example.com"]))

        self.assertEqual(response.status_code, 404)

    def test_wall_shows_the_other_users_albums(self):
        mine = self._save(self.user)
        theirs = self._save(self.other)

        response = self.client.get(reverse("user-view", args=["other"]))

        self.assertContains(response, theirs.release)
        self.assertNotContains(response, mine.release)

    def test_empty_wall_message_depends_on_the_owner(self):
        mine = self.client.get(reverse("user-view", args=["tester"]))
        theirs = self.client.get(reverse("user-view", args=["other"]))

        self.assertContains(mine, "You have not saved any favorite albums yet.")
        self.assertContains(theirs, "This user has not saved any favorite albums yet.")

    def test_failed_lookup_keeps_the_other_albums(self):
        broken = self._save(self.user)
        working = self._save(self.user)

        self.unavailable.add(broken.release)

        for url in (
            reverse("profile"),
            reverse("favorite-history", args=[2024]),
            reverse("user-view", args=["tester"]),
            reverse("user-year-view", args=["tester", 2024]),
        ):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertContains(response, working.release)
                self.assertContains(response, "Some albums could not be loaded from MusicBrainz.")

    def test_failed_lookup_does_not_claim_the_wall_is_empty(self):
        self.unavailable.add(self._save(self.user).release)

        response = self.client.get(reverse("profile"))

        self.assertNotContains(response, "You have not saved any favorite albums yet.")

    def test_history_keeps_each_date_when_an_album_is_saved_twice(self):
        release = uuid4()
        dates = [datetime(2025, 5, 1, tzinfo=UTC), datetime(2024, 5, 1, tzinfo=UTC)]
        for date in dates:
            favorite = self._save(self.user, release)
            FavoriteAlbum.objects.filter(pk=favorite.pk).update(submission_date=date)

        for url in (
            reverse("favorite-history", args=[2024]),
            reverse("user-year-view", args=["tester", 2024]),
        ):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual([item["submission_date"] for item in response.context["releases"]], dates)


class PermanentWallTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(username="tester")
        self.client.force_login(self.user)

    def _add(self, year=2024, minutes_ago=0, release_group=None):
        release, group = uuid4(), release_group or uuid4()
        self.releases[release] = Release(str(release), f"From {year}", "Artist", datetime(year, 3, 4), str(group))
        response = self.client.post(
            reverse("favorites-api"), {"release": release, "release_group": group}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 201)
        FavoriteAlbum.objects.filter(pk=response.json()["id"]).update(
            submission_date=timezone.now() - timedelta(minutes=minutes_ago)
        )
        return response.json()

    def _wall(self):
        return self.client.get(reverse("wall-api", args=["tester"])).json()

    def test_newer_favorites_go_in_front_of_older_ones_from_the_same_year(self):
        first, other_year, latest = self._add(1997, 90), self._add(1980, 60), self._add(1997, 30)

        stacks = self._wall()["stacks"]

        self.assertEqual([stack["year"] for stack in stacks], [1980, 1997])
        self.assertEqual([album["id"] for album in stacks[1]["albums"]], [latest["id"], first["id"]])
        self.assertEqual(stacks[0]["albums"][0]["id"], other_year["id"])

    def test_album_can_be_taken_back_only_for_a_short_time(self):
        new, old = self._add(), self._add(minutes_ago=11)
        self.assertIsNotNone(new["undo_until"])

        self.assertEqual(self.client.delete(reverse("favorite-api", args=[new["id"]])).status_code, 204)
        response = self.client.delete(reverse("favorite-api", args=[old["id"]]))

        self.assertEqual(response.status_code, 409)
        self.assertEqual(list(FavoriteAlbum.objects.values_list("pk", flat=True)), [old["id"]])
        self.assertIsNone(self._wall()["stacks"][0]["albums"][0]["undo_until"])

    def test_nobody_can_take_back_an_album_of_someone_else(self):
        album = self._add()
        for user, status in ((User.objects.create_user(username="other"), 404), (None, 401)):
            self.client.logout()
            if user:
                self.client.force_login(user)
            self.assertEqual(self.client.delete(reverse("favorite-api", args=[album["id"]])).status_code, status)
        self.assertEqual(FavoriteAlbum.objects.count(), 1)

    def test_code_cannot_remove_or_change_albums_by_accident(self):
        favorite = FavoriteAlbum.objects.get(pk=self._add(minutes_ago=11)["id"])

        for change in (favorite.delete, favorite.save, FavoriteAlbum.objects.all().delete):
            with self.assertRaises(PermanentAlbumError):
                change()

    def test_deleting_an_account_deletes_its_wall(self):
        self._add(minutes_ago=11)

        self.user.delete()

        self.assertEqual(FavoriteAlbum.objects.count(), 0)

    def test_year_stays_the_same_when_musicbrainz_changes(self):
        album = self._add(1997)
        self.releases[UUID(album["release"])].date = datetime(2001, 1, 1)

        self.assertEqual([stack["year"] for stack in self._wall()["stacks"]], [1997])

    def test_album_without_a_year_is_refused(self):
        release = uuid4()
        self.releases[release] = Release(str(release), "Undated", "Artist", None)

        response = self.client.post(
            reverse("favorites-api"), {"release": release, "release_group": uuid4()}, content_type="application/json"
        )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(FavoriteAlbum.objects.count(), 0)

    def test_album_saved_during_an_outage_gets_its_place_later(self):
        release = uuid4()
        self.unavailable.add(release)
        body = {"release": release, "release_group": uuid4()}
        self.client.post(reverse("favorites-api"), body, content_type="application/json")
        self.assertEqual((self._wall()["stacks"], self._wall()["unplaced"]), ([], 1))

        self.unavailable.clear()
        Album.objects.update(last_failure=timezone.now() - timedelta(minutes=6))

        self.assertEqual((len(self._wall()["stacks"]), self._wall()["unplaced"]), (1, 0))

    def test_wrong_release_group_is_corrected(self):
        release, group = uuid4(), uuid4()
        self.releases[release] = Release(str(release), "Album", "Artist", datetime(2024, 1, 1), str(group))
        body = {"release": release, "release_group": uuid4()}

        self.client.post(reverse("favorites-api"), body, content_type="application/json")

        self.assertEqual(FavoriteAlbum.objects.get().release_group, group)
        self.assertEqual(Album.objects.get().release_group, group)

    def test_wall_is_public_but_shows_nothing_private(self):
        self.user.email = "private@example.com"
        self.user.save()
        self._add()
        self.client.logout()

        response = self.client.get(reverse("wall-api", args=["tester"]))

        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, "private@example.com")
        self.assertFalse(response.json()["owner"]["is_you"])
        self.assertIsNone(response.json()["stacks"][0]["albums"][0]["undo_until"])
        for url in (reverse("user-view", args=["tester"]), reverse("user-year-view", args=["tester", 2024])):
            self.assertContains(self.client.get(url), "From 2024")

    def test_owner_chooses_the_setting_of_the_wall(self):
        self.assertIsNone(self._wall()["setting"])
        url = reverse("own-wall-api")

        for setting in ("bar", "record-shop"):
            response = self.client.patch(url, {"setting": setting}, content_type="application/json")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(self._wall()["setting"], setting)
        for body in ("", "[]", '{"setting": ""}', '{"setting": null}', '{"setting": "<b>"}'):
            self.assertEqual(self.client.patch(url, body, content_type="application/json").status_code, 400, body)
        self.client.logout()
        self.assertEqual(self.client.patch(url, {"setting": "bar"}, content_type="application/json").status_code, 401)
        self.assertEqual(self._wall()["setting"], "record-shop")

    def test_bad_requests_are_explained(self):
        for body in ("", "[]", '{"release": 5, "release_group": 6}', '{"release": "x"}'):
            response = self.client.post(reverse("favorites-api"), body, content_type="application/json")
            self.assertEqual(response.status_code, 400, body)
        self.assertEqual(self.client.get(reverse("wall-api", args=["nobody"])).status_code, 404)

    def test_walls_from_before_albums_were_saved_still_load(self):
        # As in the old database: a favorite, and nothing else.
        FavoriteAlbum.objects.create(author=self.user, release=uuid4(), release_group=uuid4())

        self.assertEqual(self._wall()["stacks"][0]["year"], 2024)
