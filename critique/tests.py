from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone

from chronology.models import FavoriteAlbum
from chronology.testing import FakeMusicBrainz
from critique import house, papers
from critique.models import HouseVisit, Paper

LOOK = {"note": {"paper": "yellow", "pen": "felt", "hand": "rushed"},
        "review": {"paper": "typing", "pen": "felt", "hand": "typed"},
        "letter": {"paper": "cream", "pen": "ballpoint", "hand": "neat"}}
SPOT = {"x": 0.2, "y": -0.3, "turn": 0.1}


class CritiqueTestCase(FakeMusicBrainz, TestCase):
    def setUp(self):
        super().setUp()
        self.owner, self.guest = User.objects.create_user("owner"), User.objects.create_user("guest")
        self.album = self.hang(self.owner)

    def hang(self, owner, group=None):
        return FavoriteAlbum.objects.create(author=owner, release=uuid4(), release_group=group or uuid4())

    def as_user(self, user):
        self.client.logout()
        if user:
            self.client.force_login(user)

    def room(self, viewer, wall="owner"):
        self.as_user(viewer)
        response = self.client.get(f"/api/walls/{wall}/critique/")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def write(self, author, kind="note", status=201, wall="owner", **body):
        self.as_user(author)
        body = {"kind": kind, "text": "Hm.", "look": LOOK[kind], **body}
        if kind == "note":
            body.setdefault("spot", SPOT)
            if "on" not in body:
                body.setdefault("album", self.album.pk)
        response = self.client.post(f"/api/walls/{wall}/papers/", body, content_type="application/json")
        self.assertEqual(response.status_code, status, response.content)
        return response.json()["paper"] if status == 201 else response.json()["error"]

    def change(self, person, paper, status=200, **body):
        self.as_user(person)
        response = self.client.patch(f"/api/papers/{paper['id']}/", body, content_type="application/json")
        self.assertEqual(response.status_code, status, response.content)
        return response.json()

    def ids(self, viewer, where="papers", people=True):
        found = self.room(viewer)
        found = found["mail"]["letters"] if where == "letters" else found[where]
        return [paper["id"] for paper in found if not (people and paper["by"]["house"])]


class WritingTests(CritiqueTestCase):
    def test_a_note_is_signed_and_everyone_can_read_it(self):
        note = self.write(self.guest, text="  Bold. ", doodle=[{"pen": "red", "size": 2, "line": [0, 0, 1000, 1000]}])
        self.assertEqual((note["text"], note["by"]), ("Bold.", {"name": "guest", "is_you": True, "house": None}))
        self.as_user(None)
        shown = next(p for p in self.room(None)["papers"] if p["id"] == note["id"])
        self.assertEqual((shown["spot"], shown["doodle"], shown["yours_to_move"]), (SPOT, note["doodle"], False))

    def test_writing_needs_an_account_with_a_name(self):
        self.write(None, status=401)
        self.write(User.objects.create_user("old@example.com"), status=403)

    def test_csrf_is_checked(self):
        client = self.client_class(enforce_csrf_checks=True)
        client.force_login(self.guest)
        self.assertEqual(client.post("/api/walls/owner/papers/", {}, content_type="application/json").status_code, 403)

    def test_what_cannot_be_written(self):
        for body in (
            {"text": ""}, {"text": "x" * 201}, {"text": 5}, {"text": "\0"}, {"look": {}}, {"look": {**LOOK["note"], "pen": []}},
            {"spot": {"x": float(0), "y": "1", "turn": 0}}, {"spot": None}, {"doodle": "x"}, {"doodle": [{"pen": "red", "size": 2, "line": [1]}]},
            {"doodle": [{"pen": "red", "size": 2, "line": [1, 1001]}]}, {"doodle": [{"pen": "red", "size": True, "line": [1, 1]}]},
            {"doodle": [{"pen": "red", "size": 1, "line": [1, 1] * 4001}]}, {"kind": []}, {"kind": "poem"},
        ):
            with self.subTest(str(body)[:60]):
                self.as_user(self.guest)
                full = {"kind": "note", "text": "Hm.", "look": LOOK["note"], "spot": SPOT, "album": self.album.pk, **body}
                response = self.client.post("/api/walls/owner/papers/", full, content_type="application/json")
                self.assertEqual(response.status_code, 400, response.content)
        for raw in ("[]", "{", '{"kind": "note", "spot": {"x": NaN}}', "x" * 100_001):
            self.assertEqual(self.client.post("/api/walls/owner/papers/", raw, content_type="application/json").status_code, 400)
        # JSON has no limit to the size of a whole number, and such a number can't be compared with a float.
        for spot in ('{"x": 1%s, "y": 0, "turn": 0}' % ("0" * 400), '{"x": 0, "y": 0, "turn": -1%s}' % ("0" * 400)):
            raw = '{"kind": "note", "text": "Hm.", "look": {"paper": "yellow", "pen": "felt", "hand": "rushed"}, "album": %d, "spot": %s}'
            response = self.client.post("/api/walls/owner/papers/", raw % (self.album.pk, spot), content_type="application/json")
            self.assertEqual(response.status_code, 400, response.content)

    def test_a_note_needs_something_on_this_wall_to_stick_to(self):
        other = self.hang(self.guest)
        self.write(self.guest, album=other.pk, status=404)
        self.write(self.guest, album="1", status=404)
        sealed = self.write(self.guest, "letter")
        self.write(self.guest, on=sealed["id"], status=404)
        note = self.write(self.guest)
        self.write(self.guest, on=note["id"], status=404)

    def test_one_visitor_cannot_cover_an_album(self):
        for _ in range(papers.NOTES_BY_ONE_VISITOR):
            self.write(self.guest)
        self.write(self.guest, status=409)
        self.write(self.owner)

    def test_a_pen_runs_dry(self):
        with patch("critique.papers.EACH_HOUR", 2):
            self.write(self.owner)
            self.write(self.owner)
            self.write(self.owner, status=429)

    def test_only_the_owner_reviews_an_album(self):
        self.write(self.guest, "review", album=self.album.pk, status=403)
        review = self.write(self.owner, "review", album=self.album.pk, title="Yes")
        self.write(self.guest, on=review["id"])

    def test_a_new_review_replaces_the_old_one_and_keeps_its_notes(self):
        first = self.write(self.owner, "review", album=self.album.pk)
        note = self.write(self.guest, on=first["id"])
        second = self.write(self.owner, "review", album=self.album.pk)
        self.assertCountEqual(self.ids(self.guest), [second["id"], note["id"]])
        self.assertEqual(self.ids(self.owner, "bin"), [first["id"]])
        self.change(self.owner, first, binned=False)
        self.assertEqual(self.ids(self.owner, "bin"), [second["id"]])
        self.assertEqual(Paper.objects.get(pk=note["id"]).on_id, first["id"])

    def test_reviews_of_the_same_album_are_found_on_other_walls(self):
        theirs = self.hang(self.guest, self.album.release_group)
        review = self.write(self.guest, "review", wall="guest", album=theirs.pk, title="Mine", text="Good.")
        found = self.room(None)["elsewhere"][str(self.album.release_group)]
        self.assertEqual([(r["id"], r["username"], r["album"], r["text"]) for r in found], [(review["id"], "guest", theirs.pk, "Good.")])
        self.change(self.guest, review, binned=True)
        self.assertEqual(self.room(None)["elsewhere"], {})

    def test_deleting_an_album_or_an_account_takes_its_papers_along(self):
        self.write(self.guest)
        self.room(None)
        self.album.delete()
        self.assertFalse(Paper.objects.filter(kind="note").exists())
        self.write(self.guest, "letter")
        self.guest.delete()
        self.owner.delete()
        self.assertFalse(Paper.objects.exists())


class MailTests(CritiqueTestCase):
    def test_only_the_owner_sees_letters_until_one_is_pinned_up(self):
        letter = self.write(self.guest, "letter", text="Secret words")
        for viewer in (self.guest, None):
            room = self.room(viewer)
            self.assertEqual((room["mail"]["letters"], room["mail"]["count"]), ([], 2))  # with one from the house
            self.assertNotIn("Secret words", str(room))
        self.assertEqual(self.ids(self.owner, "letters"), [letter["id"]])

        self.assertTrue(self.change(self.owner, letter, opened=True)["opened"])
        self.assertNotIn("Secret words", str(self.room(None)))
        self.change(self.owner, letter, pinned=True)
        self.assertEqual(self.client.get(f"/api/walls/{self.owner.username}/").json()["pinned_letters"], 1)
        self.assertEqual(self.ids(None), [letter["id"]])
        self.write(self.guest, on=letter["id"])
        self.change(self.owner, letter, pinned=False)
        self.assertEqual(self.client.get(f"/api/walls/{self.owner.username}/").json()["pinned_letters"], 0)
        self.assertEqual(self.ids(None), [])

    def test_the_sender_cannot_reach_into_the_pile(self):
        letter = self.write(self.guest, "letter")
        for body in ({"opened": True}, {"pinned": True}, {"binned": True}):
            self.change(self.guest, letter, status=404, **body)

    def test_nobody_floods_a_mailbox_or_writes_to_themselves(self):
        self.write(self.owner, "letter", status=403)
        for _ in range(papers.SEALED_BY_ONE_VISITOR):
            letter = self.write(self.guest, "letter")
        self.write(self.guest, "letter", status=409)
        self.change(self.owner, letter, opened=True)
        self.write(self.guest, "letter")

    def test_the_wall_has_room_for_some_letters(self):
        with patch("critique.papers.PINNED", 1):
            first, second = self.write(self.guest, "letter"), self.write(self.guest, "letter")
            self.change(self.owner, first, pinned=True)
            self.change(self.owner, second, pinned=True, status=409)
            self.change(self.owner, first, binned=True)
            self.change(self.owner, second, pinned=True)
            self.assertFalse(self.change(self.owner, first, binned=False)["pinned"])


class BinTests(CritiqueTestCase):
    def test_the_owner_throws_a_note_away_and_fishes_it_out(self):
        note = self.write(self.guest)
        self.change(self.owner, note, binned=True)
        self.assertEqual(self.ids(None), [])
        self.assertEqual((self.ids(self.owner, "bin"), self.ids(self.guest, "bin")), ([note["id"]], []))
        self.change(self.guest, note, binned=False, status=404)
        self.change(self.owner, note, spot=SPOT, status=409)
        self.change(self.owner, note, binned=False)
        self.assertEqual(self.ids(None), [note["id"]])

    def test_writers_have_a_bin_of_their_own(self):
        note = self.write(self.guest)
        self.change(self.guest, note, binned=True)
        self.assertEqual((self.ids(self.owner, "bin"), self.ids(self.guest, "bin")), ([], [note["id"]]))
        self.change(self.owner, note, binned=False, status=404)

    def test_nobody_else_can_touch_a_note(self):
        note = self.write(self.guest)
        stranger = User.objects.create_user("stranger")
        self.change(stranger, note, binned=True, status=404)
        self.change(stranger, note, spot=SPOT, status=404)
        self.change(None, note, binned=True, status=401)

    def test_taking_the_trash_out_is_final_and_leaves_the_rest(self):
        kept, thrown, by_guest = self.write(self.guest), self.write(self.guest), self.write(self.guest)
        self.change(self.owner, thrown, binned=True)
        self.change(self.guest, by_guest, binned=True)
        self.assertEqual(self.client.delete("/api/walls/owner/bin/").json(), {"gone": 1})
        self.as_user(self.owner)
        self.assertEqual(self.client.delete("/api/walls/owner/bin/").json(), {"gone": 1})
        self.change(self.owner, thrown, binned=False, status=404)
        self.assertEqual(self.ids(None), [kept["id"]])
        self.as_user(None)
        self.assertEqual(self.client.delete("/api/walls/owner/bin/").status_code, 401)

    def test_notes_go_with_the_page_they_are_on(self):
        review = self.write(self.owner, "review", album=self.album.pk)
        note = self.write(self.guest, on=review["id"])
        self.change(self.owner, note, binned=True)
        self.change(self.owner, review, binned=True)
        self.assertEqual(self.ids(None), [])
        self.change(self.owner, note, binned=False, status=409)
        self.change(self.owner, review, binned=False)
        self.change(self.owner, note, binned=False)
        self.assertCountEqual(self.ids(None), [review["id"], note["id"]])

    def test_notes_can_be_stuck_somewhere_else(self):
        note = self.write(self.guest)
        moved = self.change(self.owner, note, spot={"x": 9, "y": 0, "turn": 7})["spot"]
        self.assertEqual(moved, {"x": 0.56, "y": 0, "turn": 0.7168})


class HouseTests(CritiqueTestCase):
    def test_every_wall_gets_talked_about(self):
        room = self.room(None)
        kinds = [paper["kind"] for paper in room["papers"]]
        self.assertEqual((sorted(kinds), room["mail"]["count"]), (["note", "review"], 1))
        self.assertTrue(all(paper["by"]["house"] for paper in room["papers"]))
        User.objects.create_user("empty")
        self.assertEqual(self.room(None, "empty")["mail"]["count"], 1)

    def test_nothing_comes_back_after_the_trash_was_taken_out(self):
        for paper in self.room(self.owner)["papers"]:
            self.change(self.owner, paper, binned=True)
        self.client.delete("/api/walls/owner/bin/")
        self.assertEqual(self.room(self.owner)["papers"], [])

    def test_a_new_favorite_gets_a_note_and_looking_twice_writes_nothing(self):
        self.room(None)
        new = self.hang(self.owner)
        self.assertIn(new.pk, [paper["album"] for paper in self.room(None)["papers"]])
        before = Paper.objects.count(), HouseVisit.objects.count()
        self.room(None)
        self.assertEqual((Paper.objects.count(), HouseVisit.objects.count()), before)

    def test_a_long_wall_hears_every_line_once_and_gets_more_mail(self):
        for _ in range(12):
            self.hang(self.owner)
        with patch("critique.house.about_album", return_value=[]):
            texts = [paper["text"] for paper in self.room(None)["papers"] if paper["kind"] == "note"]
        self.assertEqual(len(texts), len(set(texts)))

    def test_a_review_is_answered_once(self):
        self.as_user(self.owner)
        body = {"kind": "review", "text": "Short.", "look": LOOK["review"], "album": self.album.pk}
        answers = [self.client.post("/api/walls/owner/papers/", body, content_type="application/json").json()["answers"] for _ in range(2)]
        self.assertEqual([len(a) for a in answers], [1, 0])
        self.assertIn(answers[0][0]["text"], house.ON_SHORT_REVIEWS)

    def test_every_line_fits_on_its_paper(self):
        from critique import stationery
        for lines in (house.ANYTHING, house.ON_REVIEWS, house.ON_SHORT_REVIEWS, house.ON_LONG_REVIEWS):
            for line in lines:
                self.assertLessEqual(len(line), stationery.LENGTHS["note"])
        for critic in house.CRITICS.values():
            stationery.read_look("note", {"paper": critic.paper, "pen": critic.pen, "hand": critic.hand})
        for text in house.YEARS.values():
            text.format(years=5, first=1990, last=2000, favorite="Blue")

    def test_very_long_titles_do_not_break_anything(self):
        from chronology.models import Album
        self.room(None)
        new = self.hang(self.owner)
        Album.objects.create(release=new.release, release_group=new.release_group, title="{x} " * 240, artist="{0}" * 300,
                             released=timezone.now().date() - timedelta(days=20000), looked_up=True)
        for paper in self.room(None)["papers"]:
            self.assertLessEqual(len(paper["text"]), 6000 if paper["kind"] == "review" else 200)
