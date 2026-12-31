import json
from datetime import date
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4
from xml.etree import ElementTree

import musicbrainzngs
from django.test import TestCase, override_settings
from django.urls import reverse
from PIL import Image

from chronology import album_loader, cover_art, cover_design, editions
from chronology.models import Album
from chronology.testing import FakeMusicBrainz

load_details = album_loader.load_details


def jpeg(*colors, height=300):
    """A picture with a square of each color, from left to right."""
    image = Image.new("RGB", (height * len(colors), height))
    for number, color in enumerate(colors):
        image.paste(color, (number * height, 0, (number + 1) * height, height))
    file = BytesIO()
    image.save(file, "JPEG", quality=95)
    return file.getvalue()


def medium(kind="12\" Vinyl", tracks=()):
    return {"format": kind, "track-list": [
        {"number": number, "title": f"Track {number}", "track_or_recording_length": str(seconds * 1000)}
        for number, seconds in tracks
    ]}


def edition(id, *media, date="1997", packaging=None, art=0, back="false", status="Official"):
    release = {"id": id, "status": status, "date": date, "medium-list": list(media),
               "cover-art-archive": {"count": str(art), "back": back}}
    return release | ({"packaging": packaging} if packaging else {})


class EditionTests(TestCase):
    def _find(self, releases, media, release="saved"):
        with (
            patch.object(musicbrainzngs, "browse_releases", return_value={"release-list": releases}),
            patch.object(musicbrainzngs, "get_release_by_id", return_value={"release": {"medium-list": media}}) as get,
        ):
            found = editions.find_vinyl_edition(release, "group")
        self.looked_up = get.call_args.args[0]
        return found

    def test_uses_the_first_pressing_when_a_cd_was_saved(self):
        found = self._find(
            [
                edition("saved", medium("CD")),
                edition("deluxe", *[medium()] * 4, date="2017", packaging="Box", art=20, back="true"),
                edition("reissue", medium(), medium(), date="2008", packaging="Gatefold Cover", art=9, back="true"),
                edition("bootleg", medium(), date="1990", status="Bootleg"),
                edition("first", medium(), medium(), date="1997-06", art=1),
            ],
            [medium(tracks=[("A1", 200), ("A2", 200), ("B1", 300)]), medium(tracks=[("C1", 200), ("D1", 200)])],
        )

        self.assertEqual(self.looked_up, "first")
        self.assertEqual([[len(side["tracks"]) for side in disc["sides"]] for disc in found.discs], [[2, 1], [1, 1]])
        self.assertEqual([side["name"] for disc in found.discs for side in disc["sides"]], ["A", "B", "C", "D"])
        self.assertTrue(found.gatefold and found.gatefold_known)
        self.assertEqual(found.art_releases, ["reissue", "first"])

    def test_known_single_sleeve_is_not_a_gatefold(self):
        found = self._find(
            [edition("saved", medium(), medium(), packaging="Cardboard/Paper Sleeve")], [medium(), medium()]
        )

        self.assertEqual((found.gatefold, found.gatefold_known), (False, True))

    def test_album_that_never_came_out_on_vinyl_is_divided_over_discs(self):
        tracks = [(str(number), 240) for number in range(1, 19)]  # 72 minutes
        found = self._find([edition("saved", medium("CD"))], [medium("CD", tracks)])

        self.assertEqual(self.looked_up, "saved")
        self.assertEqual(len(found.discs), 2)
        self.assertEqual((found.gatefold, found.gatefold_known), (True, False))
        titles = [track["title"] for disc in found.discs for side in disc["sides"] for track in side["tracks"]]
        self.assertEqual(titles, [f"Track {number}" for number in range(1, 19)])
        self.assertTrue(all(side["tracks"] for disc in found.discs for side in disc["sides"]))

    def test_album_without_tracks_still_has_a_disc(self):
        found = self._find([], [])

        self.assertEqual([side["name"] for side in found.discs[0]["sides"]], ["A", "B"])


@override_settings(LOAD_ALBUMS_IN_BACKGROUND=True)
class LoadingOrderTests(FakeMusicBrainz, TestCase):
    """The threads are replaced, because each one would see its own empty database."""

    def setUp(self):
        super().setUp()
        self.started = []
        patcher = patch.object(album_loader, "_run", side_effect=lambda pool, function, release: self.started.append((pool, release)))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.album = Album.objects.create(release=uuid4(), release_group=uuid4(), title="Title", artist="Artist", looked_up=True)

    def test_front_goes_before_the_other_scans(self):
        release = self.album.release
        album_loader._start_details(self.album)
        self.assertEqual(self.started, [(album_loader._fronts, release)])

        with patch.object(cover_art, "save_front", side_effect=cover_art.CoverArtError("down")):
            album_loader.load_front_and_continue(release)
        self.assertEqual(self.started[1:], [(album_loader._details, release)])

    def test_album_with_a_front_only_needs_the_rest(self):
        self.album.scans = ["front"]
        album_loader._start_details(self.album)
        self.assertEqual(self.started, [(album_loader._details, self.album.release)])

    def test_front_is_not_loaded_twice_at_once(self):
        with patch.dict(album_loader._queued, {("load_details", str(self.album.release)): None}):
            album_loader._start_details(self.album)
        self.assertEqual(self.started, [])


class LoadDetailsTests(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.album = Album.objects.create(
            release=uuid4(), release_group=uuid4(), title="Rock & <Roll>", artist="Ártist \x0b音楽",
            released=date(1997, 5, 21), looked_up=True,
        )
        self.archive = {}
        side = {"name": "A", "tracks": [{"position": "A1", "title": "One & <two>", "seconds": 61}]}
        self.edition = editions.Edition([{"sides": [side, {"name": "B", "tracks": []}]}], True, True, ["vinyl"])

    def _load(self):
        with (
            patch("chronology.cover_art._get", side_effect=self._get) as get,
            patch("chronology.editions.find_vinyl_edition", return_value=self.edition),
        ):
            load_details(self.album.release)
        self.album.refresh_from_db()
        return [call.args[0] for call in get.call_args_list]

    def _get(self, address):
        content = self.archive.get(address.removeprefix(cover_art.ARCHIVE + "/"))
        if isinstance(content, Exception):
            raise content
        return content

    def _list(self, *images):
        images = [{"id": number, "types": types, "comment": comment} for number, types, comment in images]
        self.archive["release/vinyl"] = json.dumps({"images": images}).encode()

    def _art(self, face, **query):
        return self.client.get(reverse("album-art", args=[self.album.release, face]), query)

    def _color(self, face):
        with Image.open(cover_art.path(self.album.release, face, "small")) as image:
            self.assertEqual(image.width, image.height)
            return "".join("1" if value > 128 else "0" for value in image.getpixel((image.width // 2, 5)))

    def test_scans_become_square_sides(self):
        self.archive[f"release-group/{self.album.release_group}/front-1200"] = jpeg("red")
        self._list((1, ["Front"], ""), (2, ["Back"], ""), (3, ["Booklet"], "gatefold"), (4, ["Liner"], ""))
        self.archive |= {
            "release/vinyl/2-1200.jpg": jpeg("blue", "red"),  # the whole sleeve, lying open
            "release/vinyl/3-1200.jpg": jpeg("lime", "white"),
            "release/vinyl/4-1200.jpg": jpeg("yellow"),
        }

        self._load()

        self.assertEqual(self.album.scans, ["back", "front", "inside-left", "inside-right", "sleeve-1"])
        colors = {face: self._color(face) for face in self.album.scans}
        self.assertEqual(colors, {
            "front": "100", "back": "001", "inside-left": "010", "inside-right": "111", "sleeve-1": "110",
        })
        self.assertTrue(self.album.details_loaded)
        self.assertEqual(self.album.palette["background"][:3], "#fe")
        # Browsers keep a picture for a month. A scan keeps its address when the drawings change, and a drawing doesn't.
        self.assertEqual(cover_design.art_version(self.album, "back"), str(self.album.art_version))
        self.assertTrue(cover_design.art_version(self.album, "sleeve-9").endswith(f".{cover_design.DESIGN}"))
        response = self._art("back", v=cover_design.art_version(self.album, "back"))
        self.assertEqual(response["Content-Type"], "image/jpeg")
        self.assertIn("max-age=2592000", response["Cache-Control"])
        response.close()

    def test_prefers_a_back_without_a_paper_strip_and_ignores_the_outside(self):
        self._list((1, ["Back"], "Back + Obi"), (2, ["Back"], ""), (3, ["Other"], "Gatefold Outside"),
                   (4, ["Other"], "Gatefold Inside"), (5, ["Other"], "sleeve"))
        self.archive |= {
            "release/vinyl/1-1200.jpg": jpeg("red"),
            "release/vinyl/2-1200.jpg": jpeg("blue"),
            "release/vinyl/3-1200.jpg": jpeg("red", "red"),
            "release/vinyl/4-1200.jpg": jpeg("lime", "white"),
            "release/vinyl/5-1200.jpg": jpeg("yellow"),
        }

        self._load()

        self.assertEqual({face: self._color(face) for face in self.album.scans}, {
            "back": "001", "inside-left": "010", "inside-right": "111", "sleeve-1": "110",
        })

    def test_tall_cassette_cover_is_only_used_without_a_square_one(self):
        with Image.open(BytesIO(jpeg("red"))) as image:
            image.resize((200, 300)).save(tall := BytesIO(), "JPEG")
        self.archive[f"release/{self.album.release}/front-1200"] = tall.getvalue()
        self.archive[f"release-group/{self.album.release_group}/front-1200"] = jpeg("blue")
        self._load()
        self.assertEqual(self._color("front"), "001")

        self.archive.pop(f"release-group/{self.album.release_group}/front-1200")
        for size in cover_art.SIZES:
            cover_art.path(self.album.release, "front", size).unlink()
        Album.objects.update(scans=[], details_loaded=False)
        self._load()
        self.assertEqual(self._color("front"), "100")

    @patch("chronology.cover_art.time.sleep")
    def test_a_dropped_connection_is_tried_again(self, sleep):
        with patch("chronology.cover_art._get_once", side_effect=[cover_art.CoverArtError("reset"), b"yes"]):
            self.assertEqual(cover_art._get("address"), b"yes")

    def test_lost_scans_are_downloaded_again(self):
        self.archive[f"release/{self.album.release}/front-1200"] = jpeg("red")
        self._load()
        for size in cover_art.SIZES:
            cover_art.path(self.album.release, "front", size).unlink()

        self.assertEqual(self._art("front")["Content-Type"], "image/svg+xml")
        self._load()

        self.assertEqual(self.album.scans, ["front"])

    def test_unusable_images_are_left_out(self):
        self._list((1, ["Back"], ""), (2, ["Tray"], ""), (3, ["Liner"], ""))
        self.archive |= {
            "release/vinyl/1-1200.jpg": b"not an image",
            "release/vinyl/2-1200.jpg": jpeg("red"),
            "release/vinyl/3-1200.jpg": jpeg("red", "red", "red"),
        }

        self._load()

        self.assertEqual(self.album.scans, [])
        self.assertTrue(self.album.details_loaded)

    def test_a_damaged_image_or_list_does_not_stop_the_rest(self):
        # A PNG whose data ends early. Pillow opens it, and then says "broken PNG file" with a SyntaxError.
        file = BytesIO()
        Image.new("RGB", (300, 300), "red").save(file, "PNG")
        broken = bytearray(file.getvalue())
        broken[33:37] = (10).to_bytes(4)
        with self.assertRaises(SyntaxError), Image.open(BytesIO(broken)) as image:
            image.load()
        self.archive[f"release/{self.album.release}/front-1200"] = bytes(broken)
        self._list((1, ["Back"], ""))
        images = json.loads(self.archive["release/vinyl"])["images"]
        self.archive["release/vinyl"] = json.dumps({"images": [{"types": ["Back"]}, "x", {"id": "y", "types": ["Back"]}, *images]}).encode()
        self.archive["release/vinyl/1-1200.jpg"] = jpeg("blue")

        self._load()

        self.assertEqual(self.album.scans, ["back"])
        self.assertTrue(self.album.details_loaded)

    def test_an_answer_that_is_not_a_list_of_images_is_tried_again_later(self):
        self.archive["release/vinyl"] = b"<html>Bad gateway</html>"
        with self.assertLogs("chronology.album_loader", "WARNING"):
            self._load()
        self.assertFalse(self.album.details_loaded)
        self.assertFalse(album_loader._is_due(self.album))

    def test_an_unexpected_error_waits_before_the_next_try(self):
        with (
            patch("chronology.cover_art.save_front", side_effect=RuntimeError("surprise")),
            self.assertLogs("chronology.album_loader", "ERROR"),
        ):
            self._load()
        self.assertFalse(self.album.details_loaded)
        self.assertFalse(album_loader._is_due(self.album))

    def test_failure_keeps_the_front_and_tries_the_rest_again(self):
        self.archive[f"release/{self.album.release}/front-1200"] = jpeg("red")
        self.archive["release/vinyl"] = cover_art.CoverArtError("down")
        with self.assertLogs("chronology.album_loader", "WARNING"):
            self._load()
        self.assertEqual((self.album.scans, self.album.details_loaded), (["front"], False))
        self.assertFalse(album_loader._is_due(self.album))

        self._list()
        addresses = self._load()

        self.assertTrue(self.album.details_loaded)
        self.assertFalse(any("front" in address for address in addresses))

    def test_missing_sides_are_drawn(self):
        self._load()

        for face in ("front", "back", "inside-left", "inside-right", "sleeve-1", "sleeve-9"):
            with self.subTest(face=face):
                response = self._art(face)
                self.assertEqual(response["Content-Type"], "image/svg+xml")
                self.assertIn("default-src 'none'", response["Content-Security-Policy"])
                text = "".join(ElementTree.fromstring(response.content).itertext())
                self.assertIn("<Roll>", text)
        self.assertIn("One & <two>", "".join(ElementTree.fromstring(self._art("back").content).itertext()))

    def test_unknown_art_is_not_found(self):
        self.assertEqual(self._art("spine").status_code, 404)
        # Discs are counted from 1, so there is no sleeve before the first.
        for face in ("sleeve-0", "sleeve-00", "sleeve-100", "sleeve-"):
            self.assertEqual(self._art(face).status_code, 404, face)
        self.assertEqual(self.client.get(reverse("album-art", args=[uuid4(), "front"])).status_code, 404)
