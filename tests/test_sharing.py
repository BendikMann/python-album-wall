from datetime import date
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.test import Client, TestCase, override_settings
from PIL import Image

from chronology import cover_art, previews
from chronology.favorites import get_stacks
from chronology.models import Album, FavoriteAlbum, Wall
from chronology.testing import FakeMusicBrainz


def jpeg(size, kind="JPEG"):
    content = BytesIO()
    Image.new("RGB", size, "#884422").save(content, kind)
    return content.getvalue()


class SharingTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.owner = User.objects.create_user("bendik")
        self.addCleanup(previews._failed.clear)

    def hang(self, year, title="A <Title>"):
        album = Album.objects.create(
            release=uuid4(), release_group=uuid4(), title=title, artist="Band",
            released=date(year, 1, 1), looked_up=True, details_loaded=True,
        )
        return FavoriteAlbum.objects.create(author=self.owner, release=album.release, release_group=album.release_group)

    def version(self):
        return previews.version(self.owner, get_stacks(self.owner)[0])

    def draw_with(self, function):
        """Lets `function` stand in for the browser."""
        return (
            override_settings(DRAW_PREVIEWS=True, LOCAL_ADDRESS="http://127.0.0.1:1", WALL_BROWSER="browser"),
            patch("chronology.previews._open_page", side_effect=function),
        )

    def test_link_shows_the_wall_with_its_full_address(self):
        self.hang(1979)
        self.hang(1997)

        response = self.client.get("/users/bendik/", headers={"host": "testserver"})

        address = f"http://testserver/users/bendik/preview.jpg?v={self.version()}"
        self.assertContains(response, f'<meta property="og:image" content="{address}">')
        self.assertContains(response, "from 1979 to 1997. The latest: A &lt;Title&gt; by Band.")

    def test_link_to_a_record_shows_its_cover_once_there_is_a_scan(self):
        favorite = self.hang(1997)
        page = f"/users/bendik/?record={favorite.pk}"

        self.assertContains(self.client.get(page), 'og:title" content="A &lt;Title&gt; by Band"')
        self.assertContains(self.client.get(page), "preview.jpg?v=")

        Album.objects.update(scans=["front"])
        self.assertContains(self.client.get(page), f"/albums/art/{favorite.release}/front/?v=0")

    def test_unknown_record_shows_the_wall(self):
        for record in ("999", "x", ""):
            self.assertContains(self.client.get(f"/users/bendik/?record={record}"), 'og:title" content="bendik’s records"')

    def test_preview_changes_with_the_wall(self):
        versions = [self.version()]
        self.hang(1979)
        versions.append(self.version())
        Wall.objects.create(owner=self.owner, setting="bar")
        versions.append(self.version())
        Album.objects.update(art_version=1)
        versions.append(self.version())

        self.assertEqual(len(set(versions)), 4)

    def test_without_a_browser_the_preview_is_a_collage(self):
        first = self.hang(1979)
        self.hang(1980, "A title that is much too long to fit on one small cover")
        cover = cover_art.path(first.release, "front", "small")
        cover.parent.mkdir(parents=True)
        cover.write_bytes(jpeg((500, 500)))

        response = self.client.get("/users/bendik/preview.jpg")

        self.assertEqual(Image.open(BytesIO(response.content)).size, previews.SIZE)
        self.assertIn("max-age=60", response["Cache-Control"])
        self.assertEqual(self.client.get("/users/nobody/preview.jpg").status_code, 404)

    def test_browser_draws_the_preview_once_and_replaces_the_old_one(self):
        self.hang(1979)
        opened = []

        def browser(url, done):
            opened.append(url)
            page = url.removeprefix("http://127.0.0.1:1")
            _, owner_id, _ = previews._expected[page.split("/")[-2]]
            self.assertEqual(owner_id, self.owner.pk)
            previews.receive(page.split("/")[-2], jpeg(previews.SIZE))
            self.assertTrue(done.is_set())

        settings, open_page = self.draw_with(browser)
        with settings, open_page:
            address = f"/users/bendik/preview.jpg?v={self.version()}"
            for _ in range(2):
                response = self.client.get(address)
                self.assertIn("max-age=2592000", response["Cache-Control"])
                response.close()
            self.hang(1980)
            self.client.get("/users/bendik/preview.jpg").close()

        self.assertEqual(len(opened), 2)
        self.assertEqual([file.stem for file in previews._folder().iterdir()], [f"{self.owner.pk}-{self.version()}"])

    def test_failed_drawing_is_not_tried_again_at_once(self):
        settings, open_page = self.draw_with(TimeoutError("too slow"))
        with settings, open_page as mock, self.assertLogs("chronology.previews", "ERROR"):
            self.assertEqual(self.client.get("/users/bendik/preview.jpg").status_code, 200)
            self.assertEqual(self.client.get("/users/bendik/preview.jpg").status_code, 200)
        self.assertEqual(mock.call_count, 1)

    def test_only_the_expected_browser_can_send_a_picture(self):
        done = previews.threading.Event()
        file = previews._file(self.owner, "test")
        browser = Client(enforce_csrf_checks=True)
        User.objects.create_user("other")

        def send(content, token="token", username="bendik"):
            return browser.post(f"/users/{username}/picture/{token}/", content, content_type="image/jpeg").status_code

        with patch.dict(previews._expected, {"token": (file, self.owner.pk, done)}):
            self.assertEqual(send(jpeg(previews.SIZE), token="guess"), 404)
            self.assertEqual(send(jpeg(previews.SIZE), username="other"), 404)
            self.assertEqual(send(b"<script>"), 400)
            self.assertEqual(send(jpeg((10, 10))), 400)
            self.assertEqual(send(jpeg(previews.SIZE, "PNG")), 400)
            self.assertFalse(file.exists() or done.is_set())
            self.assertContains(browser.get("/users/bendik/picture/token/"), 'data-picture="/users/bendik/picture/token/"')
            self.assertEqual(send(jpeg(previews.SIZE)), 204)
        self.assertTrue(file.exists() and done.is_set())

    def test_tv_address_opens_the_display(self):
        self.assertContains(self.client.get("/tv/bendik/"), "data-tv>")
        self.assertNotContains(self.client.get("/users/bendik/"), "data-tv")
        self.assertEqual(self.client.get("/tv/nobody/").status_code, 404)

    def test_homepage_link_has_a_picture(self):
        self.assertContains(self.client.get("/"), 'content="http://testserver/static/share/home.jpg"')
