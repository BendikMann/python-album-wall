"""Finds out who reviewed an album, in a thread of the web server like discovery.loader.

MusicBrainz has a few links to reviews and knows the Wikipedia page. That page usually has a box with the reviews.
"""
import json
import logging
import re
import threading
from datetime import timedelta
from html import unescape
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

import musicbrainzngs
from django.conf import settings
from django.db import connection
from django.utils import timezone

import discovery.genres  # noqa: F401  It makes the library read JSON.
from critique.models import AlbumPress

logger = logging.getLogger(__name__)

RETRY_AFTER = timedelta(minutes=5)
# New albums keep getting reviews for a while.
LOOK_AGAIN_AFTER = timedelta(days=30)
MOST_BYTES = 5_000_000

_running = threading.Lock()


def start(groups):
    """Loads what is missing for these albums, without waiting for it."""
    missing = missing_groups(groups)
    if not missing:
        return
    if not settings.LOAD_ALBUMS_IN_BACKGROUND:
        load(missing)
    elif _running.acquire(blocking=False):
        threading.Thread(target=_run, args=[missing], name="album-press", daemon=True).start()


def _run(groups):
    try:
        load(groups)
    except Exception:
        logger.exception("Looking for reviews failed")
    finally:
        connection.close()
        _running.release()


def missing_groups(groups):
    now = timezone.now()
    settled = AlbumPress.objects.filter(loaded_at__gt=now - LOOK_AGAIN_AFTER) | AlbumPress.objects.filter(
        last_failure__gt=now - RETRY_AFTER
    )
    settled = set(settled.values_list("release_group", flat=True))
    return [group for group in groups if group not in settled]


def load(groups):
    for group in groups:
        try:
            found = {"reviews": find_reviews(group), "loaded_at": timezone.now(), "last_failure": None}
        except (musicbrainzngs.WebServiceError, OSError, ValueError) as error:
            logger.warning("Could not look for reviews of %s, so trying again later: %s", group, error)
            found = {"last_failure": timezone.now()}
        AlbumPress.objects.update_or_create(release_group=group, defaults=found)


def find_reviews(group):
    """Returns [{"name", "url"}], one for each publication."""
    reviews, wikidata = [], None
    for relation in _ask_musicbrainz(group):
        address = relation.get("url", {}).get("resource", "")
        if relation.get("type") == "review" and _is_link(address):
            reviews.append({"name": _site(address), "url": address})
        elif relation.get("type") == "wikidata":
            wikidata = address.rsplit("/", 1)[-1]
    if wikidata and re.fullmatch(r"Q\d+", wikidata) and (page := _find_page(wikidata)):
        # These have proper names, so they win over the same address from MusicBrainz.
        reviews = read_reviews(_read_page(page)) + reviews
    unique, sites = {}, set()
    for review in reviews:
        site = _site(review["url"])
        if review["name"].casefold() not in unique and (not site or site not in sites):
            unique[review["name"].casefold()] = review
            sites.add(site)
    return list(unique.values())


def _ask_musicbrainz(group):
    try:
        response = musicbrainzngs.musicbrainz._mb_request(f"release-group/{group}", args={"inc": "url-rels", "fmt": "json"})
    except musicbrainzngs.ResponseError as error:
        if getattr(error.cause, "code", None) == 404:
            return []
        raise
    return response.get("relations", [])


def _find_page(wikidata):
    entity = _get_json("https://www.wikidata.org/w/api.php", {
        "action": "wbgetentities", "ids": wikidata, "props": "sitelinks", "sitefilter": "enwiki",
    }).get("entities", {}).get(wikidata, {})
    return entity.get("sitelinks", {}).get("enwiki", {}).get("title")


def _read_page(title):
    page = _get_json("https://en.wikipedia.org/w/api.php", {
        "action": "parse", "page": title, "prop": "wikitext", "redirects": 1, "formatversion": 2,
    })
    return page.get("parse", {}).get("wikitext", "")


def _get_json(address, query):
    request = Request(f"{address}?{urlencode({**query, 'format': 'json'})}", headers={"User-Agent": "Album-Wall/0.1"})
    try:
        with urlopen(request, timeout=10) as response:
            return json.loads(response.read(MOST_BYTES))
    except HTTPError as error:
        if error.code == 404:
            return {}
        raise


def read_reviews(wikitext):
    """Reads the box with reviews of a Wikipedia page: {{Music ratings | rev1 = [[AllMusic]] | rev1score = …<ref>…</ref> }}."""
    wikitext = re.sub(r"<!--.*?-->", "", wikitext, flags=re.DOTALL)
    named = {
        name.strip(): text
        for name, text in re.findall(r"<ref\s+name\s*=\s*\"?([^\"/>]+)\"?\s*>(.*?)</ref>", wikitext, re.DOTALL | re.IGNORECASE)
    }
    reviews = []
    for box in _boxes(wikitext):
        fields = {}
        for part in _split(box)[1:]:
            name, _, value = part.partition("=")
            fields[name.strip().lower()] = value.strip()
        for name, value in fields.items():
            number = re.fullmatch(r"rev(\d+)", name)
            if number and (publication := _plain(value)):
                score = value + fields.get(f"rev{number[1]}score", "")
                reviews.append({"name": publication[:80], "url": _find_link(score, named)})
    return reviews


def _boxes(wikitext):
    for match in re.finditer(r"\{\{\s*(?:music|album)[ _](?:ratings|reviews)\b", wikitext, re.IGNORECASE):
        depth = 0
        for brace in re.finditer(r"\{\{|\}\}", wikitext[match.start():]):
            depth += 1 if brace[0] == "{{" else -1
            if depth == 0:
                yield wikitext[match.start() + 2:match.start() + brace.start()]
                break


def _split(box):
    """The parts between the | of the box itself, and not those of links and boxes inside it."""
    parts, depth, start = [], 0, 0
    for mark in re.finditer(r"\{\{|\[\[|\}\}|\]\]|\|", box):
        if mark[0] == "|":
            if depth == 0:
                parts.append(box[start:mark.start()])
                start = mark.end()
        else:
            depth += 1 if mark[0] in ("{{", "[[") else -1
    return [*parts, box[start:]]


def _plain(value):
    value = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<[^>]+>", "", value, flags=re.DOTALL | re.IGNORECASE)
    value = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", value)
    value = re.sub(r"\{\{[^{}]*\}\}", "", value)
    return " ".join(unescape(value).replace("''", "").split())


def _find_link(text, named):
    for name in re.findall(r"<ref\s+name\s*=\s*\"?([^\"/>]+)\"?\s*/>", text, re.IGNORECASE):
        text += named.get(name.strip(), "")
    link = re.search(r"\|\s*url\s*=\s*([^\s|}]+)", text) or re.search(r"\[(https?://[^\s\]]+)", text)
    return link[1] if link and _is_link(link[1]) else ""


def _is_link(address):
    try:
        return urlsplit(address).scheme in ("http", "https") and bool(urlsplit(address).hostname)
    except ValueError:
        return False


def _site(address):
    # A saved copy counts as the site that it is a copy of.
    if copy := re.match(r"https?://web\.archive\.org/web/[^/]+/(?:https?://)?([^/:?#]+)", address):
        return copy[1].lower().removeprefix("www.")
    return urlsplit(address).hostname.removeprefix("www.") if address else ""
