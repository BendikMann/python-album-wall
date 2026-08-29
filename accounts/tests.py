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
class AuthViewTests(TestCase):
    def test_signup_and_login_use_email_as_identifier(self):
        email = "tester@example.com"
        password = "secret12345"

        signup_response = self.client.get(reverse("signup"))
        self.assertEqual(signup_response.status_code, 200)
        self.assertContains(signup_response, "Email")

        response = self.client.post(
            reverse("signup"),
            {
                "email": email,
                "password1": password,
                "password2": password,
            },
            follow=True,
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(User.objects.filter(username=email, email=email).exists())
        self.assertContains(response, "Log in")

        self.client.logout()

        login_response = self.client.post(
            reverse("login"),
            {
                "username": email,
                "password": password,
            },
            follow=True,
        )

        self.assertEqual(login_response.status_code, 200)
        self.assertTrue(login_response.context["user"].is_authenticated)
        self.assertEqual(login_response.context["user"].email, email)


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT)
class ProfileViewTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.user = User.objects.create_user(username="tester", password="secret123")
        self.client.login(username="tester", password="secret123")
        self.release_titles = {}

        self.release_info_patcher = patch("accounts.views.get_release_information", side_effect=self._fake_release_information)
        self.release_info_patcher.start()
        self.addCleanup(self.release_info_patcher.stop)

    def _fake_release_information(self, release_id):
        favorite = FavoriteAlbum.objects.get(author=self.user, release=release_id)
        return SimpleNamespace(
            id=str(favorite.release),
            title=self.release_titles.get(str(favorite.release), "Unknown Favorite"),
            date=None if self.release_titles.get(str(favorite.release)) == "Undated Favorite" else favorite.submission_date,
        )

    def test_profile_shows_latest_favorite_album_for_each_year(self):
        older_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        latest_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        previous_year_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        self.release_titles[str(older_favorite.release)] = "Older Favorite"
        self.release_titles[str(latest_favorite.release)] = "Latest Favorite"
        self.release_titles[str(previous_year_favorite.release)] = "Previous Year Favorite"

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

    def test_profile_skips_favorites_without_dates(self):
        undated_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        dated_favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        self.release_titles[str(undated_favorite.release)] = "Undated Favorite"
        self.release_titles[str(dated_favorite.release)] = "Dated Favorite"

        FavoriteAlbum.objects.filter(pk=undated_favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 2, 10, 12, 0, 0))
        )
        FavoriteAlbum.objects.filter(pk=dated_favorite.pk).update(
            submission_date=timezone.make_aware(datetime(2025, 3, 10, 12, 0, 0))
        )

        response = self.client.get(reverse("profile"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Dated Favorite")
        self.assertNotContains(response, "Undated Favorite")

    def test_profile_cover_links_to_history_page_for_year(self):
        favorite = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        self.release_titles[str(favorite.release)] = "Favorite in 2025"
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
            release_group=uuid4(),
        )
        latest = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        other_year = FavoriteAlbum.objects.create(
            author=self.user,
            release=uuid4(),
            release_group=uuid4(),
        )
        self.release_titles[str(first.release)] = "First 2025"
        self.release_titles[str(latest.release)] = "Latest 2025"
        self.release_titles[str(other_year.release)] = "Other Year"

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
