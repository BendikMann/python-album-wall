import re
from datetime import datetime
from uuid import uuid4

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase
from django.test.utils import override_settings
from django.urls import reverse
from django.utils import timezone
from unittest.mock import patch

from accounts import throttle
from chronology.models import FavoriteAlbum, Wall
from chronology.testing import FakeMusicBrainz
from music_brainz_integration import Release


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
                "username": "tester",
                "email": email,
                "password1": password,
                "password2": password,
            },
            follow=True,
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(User.objects.filter(username="tester", email=email).exists())
        self.assertRedirects(response, reverse("user-view", args=["tester"]))
        self.assertTrue(response.context["user"].is_authenticated)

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

    def test_a_name_that_is_far_too_long_is_refused_at_login(self):
        # SQLite can't compare without capitals beyond 50,000 characters, which was a server error.
        User.objects.create_user(username="tester", email="tester@example.com", password="secret12345")
        for name in ("a" * 60_000 + "@example.com", "a" * 255):
            with self.subTest(length=len(name)):
                response = self.client.post(reverse("login"), {"username": name, "password": "secret12345"})
                self.assertEqual(response.status_code, 200)
                self.assertIn("username", response.context["form"].errors)
        self.assertIsNone(authenticate(username="a" * 60_000, password="secret12345"))

    def test_logout_returns_to_homepage(self):
        self.client.force_login(User.objects.create_user(username="tester"))

        response = self.client.post(reverse("logout"))

        self.assertRedirects(response, reverse("home"))


    def test_signup_keeps_the_room_that_was_picked(self):
        for username, setting, saved in (("loft-owner", "loft", ["loft"]), ("no-room", "", [])):
            with self.subTest(setting=setting):
                self.client.post(
                    reverse("signup"),
                    {"username": username, "email": f"{username}@example.com", "setting": setting,
                     "password1": "zebra-lamp-91", "password2": "zebra-lamp-91"},
                )

                self.assertEqual(list(Wall.objects.filter(owner__username=username).values_list("setting", flat=True)), saved)
                self.client.logout()

    def test_password_can_be_changed(self):
        self.client.force_login(User.objects.create_user(username="tester", email="t@example.com", password="secret123"))
        self.assertContains(self.client.get(reverse("profile")), reverse("password_change"))
        self.assertContains(self.client.get(reverse("password_change")), "Change your password")

        response = self.client.post(
            reverse("password_change"),
            {"old_password": "secret123", "new_password1": "zebra-lamp-91", "new_password2": "zebra-lamp-91"},
            follow=True,
        )

        self.assertContains(response, "Password changed")
        self.assertTrue(Client().login(username="t@example.com", password="zebra-lamp-91"))


@override_settings(LOGIN_TRIES_PER_NAME=3, LOGIN_TRIES_PER_VISITOR=5)
class LoginLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        for name in ("anna", "ben"):
            User.objects.create_user(username=name, email=f"{name}@example.com", password="zebra-lamp-91")

    def _try(self, name, password="wrong", address="10.0.0.1"):
        response = self.client.post(reverse("login"), {"username": name, "password": password}, REMOTE_ADDR=address)
        return "logged in" if response.status_code == 302 else response.context["form"].errors["__all__"][0]

    def test_guessing_at_one_password_is_stopped_for_a_while(self):
        # From a new address each time, and written differently, like someone who tries to get around it.
        for number, name in enumerate(("anna@example.com", "Anna@Example.com ", "ANNA@EXAMPLE.COM")):
            self.assertIn("don't go together", self._try(name, address=f"10.0.0.{number}"))
        self.assertIn("Too many wrong tries", self._try("anna@example.com", "zebra-lamp-91", address="10.0.0.9"))
        # Not through another door either, such as the admin's login, which doesn't use this form.
        self.assertIsNone(authenticate(username="anna@example.com", password="zebra-lamp-91"))
        self.assertEqual(self._try("ben@example.com", "zebra-lamp-91", address="10.0.0.9"), "logged in")

        cache.clear()  # a quarter of an hour later
        self.assertEqual(self._try("anna@example.com", "zebra-lamp-91"), "logged in")

    def test_logging_in_forgets_the_wrong_tries(self):
        for _ in range(3):
            self._try("anna@example.com")
            self._try("anna@example.com")
            self.assertEqual(self._try("anna@example.com", "zebra-lamp-91", address="10.0.0.2"), "logged in")
            self.client.logout()

    @override_settings(LOGIN_TRIES_PER_VISITOR=50)
    def test_a_browser_that_was_logged_in_before_is_not_shut_out_by_strangers(self):
        home = Client()
        home.post(reverse("login"), {"username": "anna@example.com", "password": "zebra-lamp-91"}, REMOTE_ADDR="10.0.0.7")
        cookie = home.cookies["device"]
        self.assertTrue(cookie["httponly"])
        home.logout()
        home.cookies["device"] = cookie.value  # the test client forgets all cookies when it logs out, unlike a browser

        for _ in range(3):
            self._try("anna@example.com")
        self.assertIn("Too many wrong tries", self._try("anna@example.com", "zebra-lamp-91"))
        response = home.post(reverse("login"), {"username": "Anna@example.com", "password": "zebra-lamp-91"}, REMOTE_ADDR="10.0.0.7")
        self.assertEqual(response.status_code, 302)
        # The owner logging in at home doesn't give the stranger new tries.
        self.assertIn("Too many wrong tries", self._try("anna@example.com", "zebra-lamp-91"))

        # The cookie is for one account, can't be made up, and has a limit of its own.
        cookie = home.cookies["device"]
        home.logout()
        home.cookies["device"] = cookie.value
        self.assertIn("Too many wrong tries", self._try_from(home, "anna@example.com", "wrong", times=4))
        self.client.cookies["device"] = cookie.value[:-2] + "xx"
        self.assertIn("Too many wrong tries", self._try("anna@example.com", "zebra-lamp-91"))
        for _ in range(3):
            self._try_from(home, "ben@example.com", "wrong")
        self.assertIn("Too many wrong tries", self._try("ben@example.com", "zebra-lamp-91", address="10.0.0.3"))

    def _try_from(self, browser, name, password, times=1):
        for _ in range(times):
            response = browser.post(reverse("login"), {"username": name, "password": password}, REMOTE_ADDR="10.0.0.7")
        return response.context["form"].errors["__all__"][0]

    def test_the_wait_is_twice_as_long_each_time(self):
        with patch.object(throttle.cache, "set", wraps=cache.set) as saved:
            for _ in range(3):
                for number in range(3):
                    self._try("anna@example.com", address=f"10.1.0.{number}")
                # Tries that are refused without a look at the password change nothing.
                self.assertIn("Too many wrong tries", self._try("anna@example.com", address="10.1.0.9"))
                shut = [call for call in saved.call_args_list if call.args[0].endswith("-shut")]
                cache.delete(shut[-1].args[0])  # the wait is over
        self.assertEqual([call.kwargs["timeout"] for call in shut], [15 * 60, 30 * 60, 60 * 60])

    def test_the_link_to_choose_a_new_password_lets_the_owner_in(self):
        for _ in range(3):
            self._try("anna@example.com")
        self.client.post(reverse("password_reset"), {"email": "anna@example.com"})
        link = re.search(r"http://testserver(/\S+)", mail.outbox[0].body).group(1)
        form_page = self.client.get(link, follow=True)
        response = self.client.post(
            form_page.request["PATH_INFO"], {"new_password1": "otter-stamp-47", "new_password2": "otter-stamp-47"}, follow=True
        )
        self.assertContains(response, "You are logged in")
        self.assertEqual(response.context["user"].username, "anna")
        # It also ends the wait, because only the owner can read their email.
        self.client.logout()
        self.assertEqual(self._try("anna@example.com", "otter-stamp-47"), "logged in")

    def test_the_answer_takes_as_long_for_a_name_without_an_account(self):
        with patch("django.contrib.auth.hashers.PBKDF2PasswordHasher.encode", return_value="x") as hashed:
            self._try("nobody@example.com")
            unknown = hashed.call_count
            self._try("anna@example.com", address="10.0.0.5")
        self.assertEqual(hashed.call_count - unknown, unknown)

    def test_guessing_at_many_accounts_from_one_address_is_stopped(self):
        for number in range(5):
            self.assertIn("don't go together", self._try(f"nobody{number}@example.com"))
        self.assertIn("Too many wrong tries", self._try("ben@example.com", "zebra-lamp-91"))
        self.assertEqual(self._try("ben@example.com", "zebra-lamp-91", address="10.0.0.2"), "logged in")

    @override_settings(SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"))
    def test_behind_cloudflare_the_visitor_is_who_cloudflare_says(self):
        # Every request comes from the tunnel on this computer, so that address says nothing.
        for number in range(6):
            self.assertIn("don't go together", self._try(f"nobody{number}@example.com", address="127.0.0.1"))
        self.assertEqual(self._try("ben@example.com", "zebra-lamp-91", address="127.0.0.1"), "logged in")
        self.client.logout()
        for number in range(5):
            self.client.post(reverse("login"), {"username": f"x{number}@example.com", "password": "x"}, HTTP_CF_CONNECTING_IP="203.0.113.7")
        response = self.client.post(
            reverse("login"), {"username": "ben@example.com", "password": "zebra-lamp-91"}, HTTP_CF_CONNECTING_IP="203.0.113.7"
        )
        self.assertIn("Too many wrong tries", response.context["form"].errors["__all__"][0])


class UsernameTests(TestCase):
    def _sign_up(self, username, email="new@example.com"):
        return self.client.post(
            reverse("signup"),
            {"username": username, "email": email, "password1": "zebra-lamp-91", "password2": "zebra-lamp-91"},
        )

    def test_signup_rejects_unusable_usernames(self):
        User.objects.create_user(username="taken")

        for username in ("me@example.com", "a/b", "two words", "TAKEN", "", "x" * 31):
            with self.subTest(username=username):
                response = self._sign_up(username)
                self.assertIn("username", response.context["form"].errors)
                self.assertFalse(User.objects.filter(email="new@example.com").exists())

    def test_older_account_picks_a_username_and_keeps_its_login(self):
        for email in ("old@example.com", ""):
            with self.subTest(email=email):
                user = User.objects.create_user(username="old@example.com", email=email, password="secret123")
                self.client.login(username="old@example.com", password="secret123")

                response = self.client.get(reverse("album-search"))
                self.assertRedirects(response, f"{reverse('choose-username')}?next={reverse('album-search')}")

                response = self.client.post(response.url, {"username": "old-timer"})
                self.assertRedirects(response, reverse("album-search"))
                user.refresh_from_db()
                self.assertEqual((user.username, user.email), ("old-timer", "old@example.com"))

                self.client.logout()
                self.assertTrue(self.client.login(username="old@example.com", password="secret123"))
                user.delete()

    def test_the_address_of_an_older_account_cannot_be_signed_up_again(self):
        # Otherwise two accounts have the same address once the older one picks a username, and only one can log in.
        User.objects.create_user(username="old@example.com", password="secret123")

        response = self._sign_up("newcomer", email="Old@Example.com")

        self.assertIn("email", response.context["form"].errors)
        self.assertFalse(User.objects.filter(username="newcomer").exists())

    def test_older_account_cannot_pick_a_taken_username(self):
        User.objects.create_user(username="taken")
        user = User.objects.create_user(username="old@example.com")
        self.client.force_login(user)

        response = self.client.post(reverse("choose-username"), {"username": "Taken"})

        self.assertContains(response, "A user with that username already exists.")
        user.refresh_from_db()
        self.assertEqual(user.username, "old@example.com")

    def test_older_account_can_still_log_out(self):
        self.client.force_login(User.objects.create_user(username="old@example.com"))

        self.assertRedirects(self.client.post(reverse("logout")), reverse("home"))

    def test_username_cannot_be_picked_twice(self):
        self.client.force_login(User.objects.create_user(username="tester"))

        response = self.client.post(reverse("choose-username"), {"username": "other"})

        self.assertRedirects(response, reverse("profile"))
        self.assertTrue(User.objects.filter(username="tester").exists())

    def test_username_page_requires_login(self):
        response = self.client.get(reverse("choose-username"))

        self.assertIn(reverse("login"), response.url)


@override_settings(PASSWORD_RESETS_PER_ADDRESS=2, PASSWORD_RESETS_IN_TOTAL=3)
class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(username="tester", email="tester@example.com", password="secret123")

    def _request_reset(self, email="tester@example.com"):
        return self.client.post(reverse("password_reset"), {"email": email}, follow=True)

    def test_reset_link_changes_the_password_once(self):
        self.assertContains(self.client.get(reverse("login")), reverse("password_reset"))
        self.assertContains(self._request_reset("Tester@example.com"), "Check your email")

        message = mail.outbox[0]
        self.assertEqual(message.to, ["tester@example.com"])
        self.assertEqual(message.subject, "Choose a new Album Wall password")
        link = re.search(r"http://testserver(/\S+)", message.body).group(1)

        form_page = self.client.get(link, follow=True)
        self.assertContains(form_page, "Choose a new password")
        response = self.client.post(
            form_page.request["PATH_INFO"],
            {"new_password1": "zebra-lamp-91", "new_password2": "zebra-lamp-91"},
            follow=True,
        )

        self.assertContains(response, "Password changed")
        self.assertTrue(self.client.login(username="tester@example.com", password="zebra-lamp-91"))
        self.assertContains(Client().get(link, follow=True), "This link no longer works")

    def test_unknown_email_gets_the_same_answer(self):
        self.assertContains(self._request_reset("nobody@example.com"), "Check your email")
        self.assertEqual(mail.outbox, [])

    def test_failure_to_send_is_not_shown(self):
        with patch("django.core.mail.EmailMultiAlternatives.send", side_effect=OSError("down")):
            with self.assertLogs("django.contrib.auth", "ERROR"):
                self.assertContains(self._request_reset(), "Check your email")

    def test_emails_are_limited_per_address_and_in_total(self):
        User.objects.create_user(username="other", email="other@example.com", password="secret123")

        with self.assertLogs("accounts.forms", "WARNING"):
            for email in ("tester@example.com",) * 3 + ("other@example.com",) * 2:
                self.assertContains(self._request_reset(email), "Check your email")

        self.assertEqual([m.to[0] for m in mail.outbox], ["tester@example.com"] * 2 + ["other@example.com"])


class ProfileViewTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(username="tester", password="secret123")
        self.client.login(username="tester", password="secret123")

    def _place(self, favorite, title, year):
        self.releases[favorite.release] = Release(
            str(favorite.release), title, "Artist", datetime(year, 1, 1) if year else None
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
        self._place(older_favorite, "Older Favorite", 2025)
        self._place(latest_favorite, "Latest Favorite", 2025)
        self._place(previous_year_favorite, "Previous Year Favorite", 2024)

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
        self._place(undated_favorite, "Undated Favorite", None)
        self._place(dated_favorite, "Dated Favorite", 2025)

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
        self._place(favorite, "Favorite in 2025", 2025)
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
        self._place(first, "First 2025", 2025)
        self._place(latest, "Latest 2025", 2025)
        self._place(other_year, "Other Year", 2024)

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
