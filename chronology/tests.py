from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from musicbrainzngs import NetworkError

from chronology.models import FavoriteAlbum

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


class AlbumSearchViewTests(TestCase):
    def setUp(self):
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


class UserWallTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="tester")
        self.other = User.objects.create_user(username="other")
        self.client.force_login(self.user)

        patcher = patch("chronology.favorites.get_release_information", side_effect=self._release)
        self.release_mock = patcher.start()
        self.addCleanup(patcher.stop)
        self.releases = {}

    def _release(self, release_id):
        # Return the same object for each lookup, as the real cached function does.
        return self.releases.setdefault(
            release_id,
            SimpleNamespace(id=str(release_id), title=f"Album {release_id}", date=datetime(2024, 1, 1)),
        )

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

        def lookup(release_id):
            if release_id == broken.release:
                raise NetworkError("down")
            return self._release(release_id)

        self.release_mock.side_effect = lookup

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
        self._save(self.user)
        self.release_mock.side_effect = NetworkError("down")

        response = self.client.get(reverse("profile"))

        self.assertNotContains(response, "You have not saved any favorite albums yet.")

    def test_history_keeps_each_date_when_an_album_is_saved_twice(self):
        release = uuid4()
        dates = [datetime(2025, 5, 1, tzinfo=timezone.utc), datetime(2024, 5, 1, tzinfo=timezone.utc)]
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
