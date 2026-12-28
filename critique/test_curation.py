from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from musicbrainzngs import NetworkError

from chronology.models import Album
from critique import curation, press
from critique.cast import CRITICS, REVIEWERS
from critique.models import AlbumPress, Opinion, Paper
from critique.tests import CritiqueTestCase
from discovery.models import AlbumTaste

NOTE, REVIEW = "Track three. I timed it. Twice.", "It has a chorus.\n\nIt has two."
PRESS = [{"name": name, "url": f"https://{name.lower()}.example/review"} for name in ("Pitchfork", "NME", "Mojo")]


@override_settings(CURATED_WALLS=2, CURATED_REVIEWS=3)
class CurationTestCase(CritiqueTestCase):
    def setUp(self):
        super().setUp()
        patcher = patch("critique.press.find_reviews", return_value=PRESS)
        self.find_reviews = patcher.start()
        self.addCleanup(patcher.stop)
        self.group = self.album.release_group
        self.copy = self.hang(self.guest, self.group)
        for favorite in (self.album, self.copy):
            Album.objects.create(release=favorite.release, release_group=self.group, title="Loud", artist="The Band",
                                 released="1991-01-01", looked_up=True)
        AlbumTaste.objects.create(release_group=self.group, genres={"shoegaze": 0.7, "noise pop": 0.3}, loaded=True)
        self.curator = User.objects.create_user("curator")
        call_command("curator", "curator", stdout=StringIO())
        self.as_user(self.curator)

    def send(self, do, critic="gordon", note=NOTE, headline="Two", review=REVIEW, status=302):
        self.as_user(self.curator)
        response = self.client.post(f"/curator/{self.group}/{critic}/", {"do": do, "note": note, "headline": headline, "review": review})
        self.assertEqual(response.status_code, status)
        return response

    def said(self, wall="owner"):
        """What the critics have on this wall about the album, apart from letters."""
        return [(p["kind"], p["by"]["name"], p["text"]) for p in self.room(None, wall)["papers"] if p["by"]["house"] and p["album"]]


class DeskTests(CurationTestCase):
    def desk(self):
        self.as_user(self.curator)
        # The first visit starts looking for reviews, and the next one has them.
        self.client.get("/curator/")
        return self.client.get("/curator/").context

    def test_only_curators_get_in(self):
        for user, status in ((None, 302), (self.guest, 404), (self.curator, 200)):
            self.as_user(user)
            self.assertEqual(self.client.get("/curator/").status_code, status)
        self.as_user(self.guest)
        self.assertEqual(self.client.post(f"/curator/{self.group}/gordon/", {"do": "publish", "note": "Hi"}).status_code, 404)
        self.assertFalse(Opinion.objects.exists())

    def test_the_role_can_be_taken_away(self):
        call_command("curator", "CURATOR", "--remove", stdout=StringIO())
        self.assertEqual(self.client.get("/curator/").status_code, 404)

    def test_only_curators_see_the_link(self):
        self.assertContains(self.client.get("/accounts/profile/"), "/curator/")
        self.as_user(self.guest)
        self.assertNotContains(self.client.get("/accounts/profile/"), "/curator/")

    def test_suggests_the_closest_taste_first(self):
        suggestions = self.desk()["suggestions"]
        self.assertEqual((suggestions[0]["key"], suggestions[0]["why"]), ("ottoline", "Most at home here"))
        self.assertEqual((suggestions[1]["key"], suggestions[1]["why"]), ("gordon", "Would argue with Ottoline Reeve"))

    def test_a_pair_with_an_opinion_is_not_suggested_again(self):
        self.desk()
        self.send("save", critic="ottoline")
        desk = self.desk()
        self.assertNotIn("ottoline", [item["key"] for item in desk["suggestions"]])
        self.assertEqual(len(desk["drafts"]), 1)

    def test_an_album_on_few_walls_has_to_wait(self):
        lonely = self.hang(self.owner)
        Album.objects.create(release=lonely.release, release_group=lonely.release_group, title="Lonely", released="1990-01-01", looked_up=True)
        desk = self.desk()
        self.assertEqual({item["candidate"].group for item in desk["suggestions"]}, {self.group})
        self.assertEqual([c.album.title for c in desk["waiting"]], ["Lonely"])
        self.assertEqual(self.client.get(f"/curator/{lonely.release_group}/ottoline/").status_code, 404)

    def test_the_same_album_twice_on_one_wall_counts_once(self):
        self.copy.delete()
        self.hang(self.owner, self.group)
        self.assertEqual(self.desk()["suggestions"], [])

    def test_an_album_with_few_reviews_has_to_wait(self):
        self.find_reviews.return_value = PRESS[:2]
        self.assertEqual(self.desk()["suggestions"], [])
        self.assertEqual(self.client.get(f"/curator/{self.group}/ottoline/").status_code, 404)

    def test_when_the_lookup_fails_it_is_tried_again_later(self):
        self.find_reviews.side_effect = NetworkError("down")
        self.assertFalse(self.desk()["waiting"][0].press_known)
        self.assertEqual(self.find_reviews.call_count, 1)
        AlbumPress.objects.update(last_failure="2020-01-01T00:00Z")
        self.find_reviews.side_effect = None
        self.assertTrue(self.desk()["suggestions"])

    def test_the_brief_has_the_persona_and_the_reviews(self):
        self.desk()
        brief = self.client.get(f"/curator/{self.group}/ottoline/").context["brief"]
        for part in ("Ottoline Reeve", "Loud by The Band (1991)", "shoegaze", PRESS[0]["url"]):
            self.assertIn(part, brief)


class OpinionTests(CurationTestCase):
    def setUp(self):
        super().setUp()
        AlbumPress.objects.create(release_group=self.group, reviews=PRESS, loaded_at="2100-01-01T00:00Z")

    def test_a_draft_stays_off_the_walls(self):
        self.send("save")
        self.assertNotIn(NOTE, [text for _, _, text in self.said()])

    def test_publishing_hangs_it_on_every_wall_with_the_album(self):
        self.send("publish")
        for wall in ("owner", "guest"):
            self.assertEqual(self.said(wall), [("note", "Gordon Pell", NOTE), ("review", "Gordon Pell", REVIEW)])
            self.assertEqual(len(self.said(wall)), 2)  # also the second time

    def test_it_replaces_the_ready_made_lines(self):
        before = self.said()
        self.assertTrue(before)
        self.send("publish")
        self.assertEqual({text for _, _, text in self.said()}, {NOTE, REVIEW})

    def test_ready_made_lines_that_someone_answered_stay(self):
        self.room(None)
        line = Paper.objects.filter(wall=self.owner, kind=Paper.NOTE, author=None).first()
        clipping = Paper.objects.create(kind=Paper.REVIEW, wall=self.owner, critic="ottoline", favorite=self.album, text="Old", paper="newsprint", pen="felt", hand="typed")
        self.write(self.guest, on=clipping.pk)
        self.send("publish")
        texts = [text for _, _, text in self.said()]
        self.assertIn("Old", texts)
        self.assertNotIn(line.text, texts)

    def test_changes_reach_the_walls(self):
        self.send("publish")
        self.said()
        self.send("save", note="Better.", review="", headline="")
        self.assertEqual(self.said(), [("note", "Gordon Pell", "Better.")])

    def test_what_an_owner_threw_away_stays_away(self):
        self.send("publish")
        note = next(p for p in self.room(self.owner)["papers"] if p["text"] == NOTE)
        self.change(self.owner, note, binned=True)
        self.client.delete("/api/walls/owner/bin/")
        self.send("save", note="Changed.")
        self.assertEqual([kind for kind, _, _ in self.said()], ["review"])

    def test_taking_it_back_and_publishing_again(self):
        self.send("publish")
        self.said()
        self.send("withdraw")
        self.assertNotIn(NOTE, [text for _, _, text in self.said()])
        self.send("publish")
        self.assertIn(NOTE, [text for _, _, text in self.said()])

    def test_no_more_than_two_critics_on_one_album(self):
        for critic in ("gordon", "ottoline", "abel"):
            self.send("publish", critic=critic, note=f"By {critic}", headline="", review="")
        first = self.said()
        self.assertEqual(len(first), 2)
        self.assertEqual(self.said(), first)

    def test_an_empty_opinion_cannot_be_published(self):
        self.send("publish", note=" ", headline="", review="", status=200)
        self.assertFalse(Opinion.objects.exists())
        self.send("publish")
        self.send("save", note="", headline="", review="", status=200)
        self.assertEqual(Opinion.objects.get().note, NOTE)

    def test_too_long_or_without_a_review(self):
        self.send("save", note="x" * 201, status=200)
        self.send("save", review="", status=200)

    def test_only_a_draft_can_be_thrown_away(self):
        self.send("publish")
        self.send("delete")
        self.assertTrue(Opinion.objects.exists())
        self.send("withdraw")
        self.send("delete")
        self.assertFalse(Opinion.objects.exists())

    def test_it_can_still_be_changed_when_the_album_is_less_popular(self):
        self.send("save")
        with override_settings(CURATED_WALLS=9):
            self.assertEqual(self.client.get(f"/curator/{self.group}/gordon/").status_code, 200)
            self.assertEqual(self.client.get(f"/curator/{self.group}/abel/").status_code, 404)

    def test_unknown_critics_and_albums(self):
        self.as_user(self.curator)
        for key in ("nobody", "pip"):  # Pip belongs to the cast, but doesn't review yet
            self.assertEqual(self.client.get(f"/curator/{self.group}/{key}/").status_code, 404)
        self.assertEqual(self.client.get(f"/curator/{uuid4()}/gordon/").status_code, 404)


PAGE = """
{{Infobox album | name = Loud}}
{{Music ratings
| ADM = 7.9/10
| MC = 81/100<ref name="MC">{{cite web|url=https://www.metacritic.com/loud|title=Loud}}</ref>
<!-- | rev0 = Hidden -->
| rev1 = [[AllMusic]]
| rev1Score = {{Rating|4.5|5}}<ref name="AM">{{cite web |last=Doe |title=Loud |url=https://www.allmusic.com/album/loud |publisher=AllMusic}}</ref>
| rev2 = ''[[Mojo (magazine)|Mojo]]''
| rev2Score = {{Rating|4|5}}<ref>{{cite magazine|title=Loud|magazine=Mojo|page=90}}</ref>
| rev3 = ''[[Pitchfork (website)|Pitchfork]]''
| rev3Score = 8.1/10<ref name="P4K" />
| rev4 = ''Bad''
| rev4Score = 1/5<ref>[javascript:alert(1) Bad]</ref>
| rev5 =
| rev5Score =
}}
Text.<ref name="P4K">{{cite web | url = https://pitchfork.com/reviews/loud/ | title = Loud }}</ref>
"""


class PressTests(SimpleTestCase):
    def test_reads_the_reviews_on_a_wikipedia_page(self):
        self.assertEqual(press.read_reviews(PAGE), [
            {"name": "AllMusic", "url": "https://www.allmusic.com/album/loud"},
            {"name": "Mojo", "url": ""},
            {"name": "Pitchfork", "url": "https://pitchfork.com/reviews/loud/"},
            {"name": "Bad", "url": ""},
        ])

    def test_unfinished_pages(self):
        for text in ("", "{{Music ratings | rev1 = [[AllMusic", "{{Album reviews}}"):
            self.assertEqual(press.read_reviews(text), [])

    def test_puts_both_sources_together(self):
        relations = [
            {"type": "review", "url": {"resource": "https://www.pitchfork.com/other"}},
            {"type": "review", "url": {"resource": "https://www.bbc.co.uk/music/loud"}},
            {"type": "review", "url": {"resource": "http://web.archive.org/web/2001/www.nme.com/loud.html"}},
            {"type": "discogs", "url": {"resource": "https://www.discogs.com/1"}},
            {"type": "wikidata", "url": {"resource": "https://www.wikidata.org/wiki/Q42"}},
        ]
        answers = [
            {"entities": {"Q42": {"sitelinks": {"enwiki": {"title": "Loud (album)"}}}}},
            {"parse": {"wikitext": PAGE}},
        ]
        with patch("critique.press._ask_musicbrainz", return_value=relations), patch("critique.press._get_json", side_effect=answers):
            names = [review["name"] for review in press.find_reviews(uuid4())]
        self.assertEqual(names, ["AllMusic", "Mojo", "Pitchfork", "Bad", "bbc.co.uk", "nme.com"])


class ClosenessTests(SimpleTestCase):
    def test_everyone_has_someone_else_to_argue_with(self):
        for key, critic in CRITICS.items():
            self.assertIn(critic.rival, REVIEWERS if critic.reviews else CRITICS)
            self.assertNotEqual(critic.rival, key)

    def test_from_nothing_to_everything(self):
        self.assertAlmostEqual(curation.closeness({"punk": 1}, {"punk": 0.2}), 1)
        self.assertEqual(curation.closeness({"punk": 1}, {"ambient": 1}), 0)
        self.assertEqual(curation.closeness({"punk": 1}, {}), 0)
