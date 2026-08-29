import shutil
import tempfile
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.test import TestCase
from django.test.utils import override_settings
from django.urls import reverse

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

    @patch("chronology.views.fetch_release_cover_image")
    def test_select_release_creates_favorite_album(self, cover_mock):
        cover_mock.return_value = ContentFile(b"fake-image-bytes", name="cover.jpg")
        release_id = str(uuid4())

        response = self.client.post(
            reverse("album-search"),
            {
                "q": "OK Computer",
                "selected_mbid": release_id,
                "selected_title": "OK Computer",
            },
            follow=True,
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(
            FavoriteAlbum.objects.filter(
                author=self.user,
                release=release_id,
            ).exists()
        )
        saved_album = FavoriteAlbum.objects.get(author=self.user, release=release_id)
        self.assertEqual(saved_album.release_title, "OK Computer")
        self.assertTrue(saved_album.cover_image.name.endswith("cover.jpg"))
        self.assertContains(response, "Album saved to your favorites.")

    @patch("chronology.views.fetch_release_cover_image")
    def test_select_release_without_cover_art_still_saves_favorite(self, cover_mock):
        cover_mock.return_value = None
        release_id = str(uuid4())

        response = self.client.post(
            reverse("album-search"),
            {
                "q": "OK Computer",
                "selected_mbid": release_id,
                "selected_title": "OK Computer",
            },
            follow=True,
        )

        self.assertEqual(response.status_code, 200)
        saved_album = FavoriteAlbum.objects.get(author=self.user, release=release_id)
        self.assertFalse(saved_album.cover_image)
        self.assertContains(response, "Album saved to your favorites.")

    def test_select_release_with_invalid_mbid_does_not_create_favorite(self):
        response = self.client.post(
            reverse("album-search"),
            {
                "q": "OK Computer",
                "selected_mbid": "not-a-uuid",
                "selected_title": "OK Computer",
            },
            follow=True,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(FavoriteAlbum.objects.count(), 0)
        self.assertContains(response, "Could not save album. Invalid release identifier.")
