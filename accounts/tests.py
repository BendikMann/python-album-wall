from datetime import datetime
import shutil
import tempfile
from uuid import uuid4

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.test.utils import override_settings
from django.urls import reverse
from django.utils import timezone
from types import SimpleNamespace
from unittest.mock import patch

from chronology.models import FavoriteAlbum

TEST_MEDIA_ROOT = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT)
class ProfileViewTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.user = User.objects.create_user(username="tester", password="secret123")
        self.client.login(username="tester", password="secret123")

        self.release_info_patcher = patch("accounts.views.get_release_information", side_effect=self._fake_release_information)
        self.release_info_patcher.start()
        self.addCleanup(self.release_info_patcher.stop)

    def _fake_release_information(self, release_id):
        favorite = FavoriteAlbum.objects.get(author=self.user, release=release_id)
        return SimpleNamespace(
            id=str(favorite.release),
            title=favorite.release_title,
            date=favorite.submission_date,
        )

    def test_profile_shows_latest_favorite_album_for_each_year(self):
        older_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Older Favorite",
        )
        latest_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Latest Favorite",
        )
        previous_year_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Previous Year Favorite",
        )

        FavoriteAlbum.objects.filter(pk=older_favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 1, 10, 12, 0, 0))
        )
        FavoriteAlbum.objects.filter(pk=latest_favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 11, 10, 12, 0, 0))
        )
        FavoriteAlbum.objects.filter(pk=previous_year_favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2024, 11, 10, 12, 0, 0))
        )

        response = self.client.get(reverse("profile"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "2025")
        self.assertContains(response, "Latest Favorite")
        self.assertNotContains(response, "Older Favorite")
        self.assertContains(response, "2024")
        self.assertContains(response, "Previous Year Favorite")

    def test_profile_shows_empty_state_when_user_has_no_favorites(self):
        response = self.client.get(reverse("profile"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "You have not saved any favorite albums yet.")

    def test_profile_cover_links_to_history_page_for_year(self):
        favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Favorite in 2025",
        )
        FavoriteAlbum.objects.filter(pk=favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 6, 1, 9, 0, 0))
        )

        response = self.client.get(reverse("profile"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, reverse("favorite-history", kwargs={"year": 2025}))

    def test_history_page_shows_selected_year_choices_by_submission_date(self):
        first = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="First 2025",
        )
        latest = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Latest 2025",
        )
        other_year = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_title="Other Year",
        )

        FavoriteAlbum.objects.filter(pk=first.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 1, 10, 12, 0, 0))
        )
        FavoriteAlbum.objects.filter(pk=latest.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 11, 10, 12, 0, 0))
        )
        FavoriteAlbum.objects.filter(pk=other_year.pk).update(
            submission_date=timezone.make_aware(datetime(2024, 11, 10, 12, 0, 0))
        )

        response = self.client.get(reverse("favorite-history", kwargs={"year": 2025}))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Latest 2025")
        self.assertContains(response, "First 2025")
        self.assertNotContains(response, "Other Year")
        self.assertTrue(response.content.index(b"Latest 2025") < response.content.index(b"First 2025"))

    def test_history_page_requires_authentication(self):
        self.client.logout()

        response = self.client.get(reverse("favorite-history", kwargs={"year": 2025}))

        self.assertEqual(response.status_code, 302)
        self.assertIn(reverse("login"), response.url)
