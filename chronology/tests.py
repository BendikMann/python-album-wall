from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from uuid import UUID, uuid4

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from musicbrainzngs import NetworkError

from chronology.favorites import add_favorite
from chronology.models import Album, FavoriteAlbum, PermanentAlbumError
from chronology.testing import FakeMusicBrainz
from music_brainz_integration import Release


class HomeViewTests(TestCase):
    def test_homepage_renders_description_and_entry_links(self):
        response = self.client.get(reverse("home"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Album Wall")
        self.assertContains(response, "One favorite album for every year.")
        self.assertContains(response, reverse("login"))
        self.assertContains(response, reverse("signup"))

    def test_homepage_does_not_wait_for_the_wall_script(self):
        self.assertNotContains(self.client.get(reverse("home")), '<script type="module"')

    def test_homepage_leads_owners_to_their_wall(self):
        self.client.force_login(User.objects.create_user(username="tester"))

        response = self.client.get(reverse("home"), follow=True)

        self.assertRedirects(response, reverse("user-view", args=["tester"]))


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


def found(title="OK Computer", date="1997-05-21"):
    return {
        "title": title, "artist": "Radiohead", "date": date, "kinds": ["Album"],
        "mbid": str(uuid4()), "release_group_id": str(uuid4()),
    }


class CrateTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.user = User.objects.create_user(username="tester")
        self.client.force_login(self.user)

    def _save(self, user, title, group=None):
        release, group = uuid4(), group or uuid4()
        self.releases[release] = Release(str(release), title, "Artist", datetime(1997, 1, 1), str(group))
        add_favorite(user, release, group)
        return group

    def test_page_and_records_need_a_login(self):
        self.client.logout()

        self.assertEqual(self.client.get(reverse("album-search")).status_code, 302)
        self.assertEqual(self.client.get(reverse("records-api"), {"q": "x"}).status_code, 401)
        self.assertEqual(self.client.get(reverse("record-back", args=[uuid4()])).status_code, 401)

    @patch("chronology.crate.search_albums")
    def test_found_records_have_a_cover_at_once(self, search):
        search.return_value = [found(), found("Kid A", "2000"), found("<b>", "2003-06")], True, False, 40

        response = self.client.get(reverse("records-api"), {"q": " radiohead "})

        self.assertEqual(search.call_args.args[:3], ("radiohead", 24, False))
        self.assertEqual(response.json()["total"], 40)
        records = response.json()["records"]
        self.assertEqual([record["released"] for record in records], ["1997-05-21", "2000-01-01", "2003-06-01"])
        self.assertTrue(records[0]["front"].startswith("data:image/svg+xml;base64,"))
        self.assertIn(records[0]["release_group"], records[0]["front_scan"])
        self.assertIn("csrftoken", response.cookies)

    @patch("chronology.crate.search_albums")
    def test_a_newer_search_from_the_same_crate_stops_the_older_one(self, search):
        tickets = []

        def search_albums(query, limit, typing, ticket):
            tickets.append(ticket)
            if query == "dea":
                for crate in ("other", "mine"):
                    self.client.get(reverse("records-api"), {"q": "death", "crate": crate})
                    if crate == "other":
                        self.assertFalse(ticket.is_cancelled)
                ticket.check()
            return [], True, False, 0
        search.side_effect = search_albums

        response = self.client.get(reverse("records-api"), {"q": "dea", "crate": "mine", "typing": "1"})

        self.assertEqual(response.status_code, 409)
        self.assertEqual([ticket.is_cancelled for ticket in tickets], [True, False, False])

    @patch("chronology.crate.search_albums", side_effect=NetworkError("down"))
    def test_search_says_when_musicbrainz_is_down(self, search):
        response = self.client.get(reverse("records-api"), {"q": "x"})

        self.assertEqual(response.status_code, 503)
        self.assertIn("MusicBrainz", response.json()["error"])

    def test_before_a_search_the_crate_has_what_others_like_and_you_do_not_have(self):
        ann, bo = (User.objects.create_user(username=name) for name in ("ann", "bo"))
        mine = self._save(self.user, "Mine")
        self._save(ann, "Mine", mine)
        shared = self._save(ann, "Shared")
        self._save(bo, "Shared", shared)
        self._save(bo, "Only Bo")

        records = self.client.get(reverse("records-api")).json()["records"]

        self.assertEqual([record["title"] for record in records], ["Shared", "Only Bo"])

    @patch("chronology.editions.musicbrainzngs.get_release_by_id")
    def test_back_has_the_track_list_and_is_kept(self, get_release):
        cache.clear()
        get_release.return_value = {"release": {
            "title": "OK Computer", "medium-list": [{"format": "CD", "track-list": [{"number": "1", "title": "Airbag"}]}],
        }}
        address = reverse("record-back", args=[uuid4()])

        for _ in range(2):
            self.assertContains(self.client.get(address), "Airbag")
        self.assertEqual(get_release.call_count, 1)

    @patch("chronology.editions.musicbrainzngs.get_release_by_id", side_effect=NetworkError("down"))
    def test_back_is_tried_again_after_a_failure(self, get_release):
        self.assertEqual(self.client.get(reverse("record-back", args=[uuid4()])).status_code, 503)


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
        hung = self.client.post(reverse("favorites-api"), body, content_type="application/json").json()
        self.assertEqual((self._wall()["stacks"], self._wall()["unplaced"]), ([], 1))
        # The wall draws it at once, and needs colors for that.
        self.assertEqual(set(hung["palette"]), {"background", "ink", "accent"})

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
        # The last one is nested deeper than Python reads, which was a server error.
        for body in ("", "[]", '{"setting": ""}', '{"setting": null}', '{"setting": "<b>"}', "[" * 50_000):
            self.assertEqual(self.client.patch(url, body, content_type="application/json").status_code, 400, body[:40])
        self.client.logout()
        self.assertEqual(self.client.patch(url, {"setting": "bar"}, content_type="application/json").status_code, 401)
        self.assertEqual(self._wall()["setting"], "record-shop")

    def test_bad_requests_are_explained(self):
        for body in ("", "[]", '{"release": 5, "release_group": 6}', '{"release": "x"}', "[" * 50_000):
            response = self.client.post(reverse("favorites-api"), body, content_type="application/json")
            self.assertEqual(response.status_code, 400, body[:40])
        self.assertEqual(self.client.get(reverse("wall-api", args=["nobody"])).status_code, 404)

    @override_settings(FAVORITES_PER_HOUR=2)
    def test_albums_can_not_be_added_without_end(self):
        self._add(1997), self._add(1998)
        body = {"release": uuid4(), "release_group": uuid4()}
        response = self.client.post(reverse("favorites-api"), body, content_type="application/json")
        self.assertEqual((response.status_code, "hour" in response.json()["error"]), (429, True))
        self.assertEqual(FavoriteAlbum.objects.count(), 2)

    @override_settings(FAVORITES_PER_HOUR=2)
    def test_tries_with_albums_that_do_not_exist_count_as_well(self):
        for status in (404, 404, 429):
            self.unknown.add(release := uuid4())
            body = {"release": release, "release_group": uuid4()}
            self.assertEqual(self.client.post(reverse("favorites-api"), body, content_type="application/json").status_code, status)

    def test_an_album_that_musicbrainz_does_not_have_is_refused(self):
        self.unknown.add(release := uuid4())
        body = {"release": release, "release_group": uuid4()}
        for _ in range(2):
            response = self.client.post(reverse("favorites-api"), body, content_type="application/json")
            self.assertEqual((response.status_code, response.json()["error"]), (404, "MusicBrainz doesn't have this album."))
        self.assertFalse(FavoriteAlbum.objects.exists())
        self.assertEqual(self._wall()["unplaced"], 0)

        # It can be added to MusicBrainz later. That is only looked for again after an hour.
        self.unknown.clear()
        self.assertEqual(self.client.post(reverse("favorites-api"), body, content_type="application/json").status_code, 404)
        Album.objects.update(last_failure=timezone.now() - timedelta(hours=2))
        self.assertEqual(self.client.post(reverse("favorites-api"), body, content_type="application/json").status_code, 201)
        self.assertEqual(self._wall()["stacks"][0]["year"], 2024)

    def test_an_album_saved_during_an_outage_goes_when_it_turns_out_not_to_exist(self):
        real, made_up = uuid4(), uuid4()
        self.unavailable |= {real, made_up}
        for release in (real, made_up):
            body = {"release": release, "release_group": uuid4()}
            self.assertEqual(self.client.post(reverse("favorites-api"), body, content_type="application/json").status_code, 201)
        self.assertEqual(self._wall()["unplaced"], 2)

        # MusicBrainz is back long after the time to take an album back, and knows one of the two.
        FavoriteAlbum.objects.update(submission_date=timezone.now() - timedelta(days=1))
        Album.objects.update(last_failure=timezone.now() - timedelta(hours=1))
        self.unavailable.clear()
        self.unknown.add(made_up)
        wall = self._wall()
        self.assertEqual((wall["unplaced"], [album["release"] for album in wall["stacks"][0]["albums"]]), (0, [str(real)]))
        self.assertEqual(list(FavoriteAlbum.objects.values_list("release", flat=True)), [real])

    def test_walls_from_before_albums_were_saved_still_load(self):
        # As in the old database: a favorite, and nothing else.
        FavoriteAlbum.objects.create(author=self.user, release=uuid4(), release_group=uuid4())

        self.assertEqual(self._wall()["stacks"][0]["year"], 2024)
