"""The picture that a link to a wall shows in chats and on social media.

It is the real 3D wall. When a wall has changed, a Chrome or Edge without a window opens it on this
computer, draws the picture and sends it back. Without such a browser, a plain collage is used.
"""
import hashlib
import json
import logging
import os
import secrets
import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from django.conf import settings
from django.urls import reverse
from PIL import Image, ImageDraw, ImageFont, ImageOps

from chronology import cover_art
from chronology.models import Wall

logger = logging.getLogger(__name__)

SIZE = (1200, 630)
# More years than these don't fit in the picture.
NEWEST_STACKS = 24
RETRY_AFTER = 10 * 60
TIME_LIMIT = 60

_browser = ThreadPoolExecutor(max_workers=1, thread_name_prefix="wall-preview")
# Only some of the server's threads may wait for a picture, because the browser needs others.
_waiting = threading.BoundedSemaphore(2)
_lock = threading.Lock()
_queued, _failed, _expected = {}, {}, {}


def version(owner, stacks):
    """Changes whenever the picture would."""
    setting = Wall.objects.filter(owner=owner).values_list("setting", flat=True).first()
    shown = [
        [year, [(favorite.pk, album.art_version) for favorite, album in stack]]
        for year, stack in stacks[-NEWEST_STACKS:]
    ]
    first_year = stacks[0][0] if stacks else None
    text = json.dumps([_wall_code(), owner.get_username(), setting, first_year, shown])
    return hashlib.sha256(text.encode()).hexdigest()[:16]


@lru_cache
def _wall_code():
    return hashlib.sha256((Path(__file__).parent / "static/wall/wall.js").read_bytes()).hexdigest()


def local_address(request):
    """Where the browser on this computer finds this server."""
    if settings.LOCAL_ADDRESS or not settings.DEBUG:
        return settings.LOCAL_ADDRESS
    return f"http://127.0.0.1:{request.META['SERVER_PORT']}"


def link_details(request, owner, stacks):
    """The title, text and picture for links to a wall, or to the album in ?record=."""
    wall_page = request.build_absolute_uri(reverse("user-view", args=[owner.get_username()]))
    request_picture(owner, stacks, local_address(request))
    count = len(stacks)
    text = "The first record isn't on this wall yet."
    if stacks:
        newest = stacks[-1][1][0][1]
        years = f"from {stacks[0][0]} to {stacks[-1][0]}" if count > 1 else f"for {stacks[0][0]}"
        text = f"A favorite album for each year of music, {years}. The latest: {newest.title} by {newest.artist}."
    details = {
        "title": f"{owner.get_username()}’s records",
        "text": text,
        "address": wall_page,
        "image": f"{wall_page}preview.jpg?v={version(owner, stacks)}",
        "width": SIZE[0], "height": SIZE[1],
        "image_text": f"A wall with {count} {'stack' if count == 1 else 'stacks'} of records",
        "card": "summary_large_image",
    }

    record = request.GET.get("record", "")
    for year, stack in stacks:
        for favorite, album in stack:
            if str(favorite.pk) != record:
                continue
            details["title"] = f"{album.title} by {album.artist}"
            details["text"] = f"On {owner.get_username()}’s record wall, a favorite of {year}."
            details["address"] = f"{wall_page}?record={record}"
            if "front" in album.scans:
                cover = reverse("album-art", args=[album.release, "front"])
                details["image"] = request.build_absolute_uri(f"{cover}?v={album.art_version}")
                details["image_text"] = f"The cover of {album.title}"
                details["width"] = details["height"] = None  # A small scan isn't enlarged.
                details["card"] = "summary"
    return details


def request_picture(owner, stacks, address=None, timeout=0):
    """Starts drawing the picture if it is out of date. Returns the newest file there is, and if it is current."""
    current = version(owner, stacks)
    file = _file(owner, current)
    if not file.exists():
        future = _start(owner, current, address)
        if future and timeout and _waiting.acquire(blocking=False):
            try:
                wait([future], timeout)
            finally:
                _waiting.release()
    if file.exists():
        return file, True
    older = sorted(_folder().glob(f"{owner.pk}-*.jpg"), key=lambda found: found.stat().st_mtime)
    return (older[-1] if older else None), False


def _folder():
    return settings.MEDIA_ROOT / "previews"


def _file(owner, name):
    return _folder() / f"{owner.pk}-{name}.jpg"


def _start(owner, name, address):
    if not address or not settings.DRAW_PREVIEWS or not find_browser():
        return None
    key = (owner.pk, name)
    with _lock:
        if time.monotonic() - _failed.get(key, float("-inf")) < RETRY_AFTER:
            return None
        if key not in _queued:
            _queued[key] = _browser.submit(_draw, key, owner, address)
        return _queued[key]


def _draw(key, owner, address):
    token, done = secrets.token_urlsafe(32), threading.Event()
    _expected[token] = (_file(owner, key[1]), owner.pk, done)
    try:
        _open_page(address + reverse("wall-picture", args=[owner.get_username(), token]), done)
        _failed.pop(key, None)
    except Exception:
        logger.exception("The preview of the wall of user %s could not be drawn.", owner.pk)
        _failed[key] = time.monotonic()
    finally:
        _expected.pop(token, None)
        with _lock:
            _queued.pop(key, None)


def _open_page(url, done):
    with TemporaryDirectory(prefix="album-wall-", ignore_cleanup_errors=True) as profile:
        command = [
            find_browser(), "--headless=new", f"--user-data-dir={profile}", "--window-size=1200,630",
            "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
            "--mute-audio",
            # Computers without a graphics card can draw the wall too, only slower. It opens only our own page.
            "--enable-unsafe-swiftshader",
        ]
        if hasattr(os, "geteuid") and os.geteuid() == 0:
            command.append("--no-sandbox")  # Chrome refuses to start as root with it, for example in a container.
        process = subprocess.Popen([*command, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            deadline = time.monotonic() + TIME_LIMIT
            while not done.wait(0.5):
                if process.poll() is not None:
                    raise RuntimeError(f"The browser stopped with code {process.returncode}.")
                if time.monotonic() > deadline:
                    raise TimeoutError("The browser took too long.")
        finally:
            process.kill()
            process.wait()


def is_expected(token, owner):
    return token in _expected and _expected[token][1] == owner.pk


def receive(token, content):
    """Saves the picture that the browser drew. Raises ValueError if it isn't one."""
    file, owner_id, done = _expected[token]
    try:
        with Image.open(BytesIO(content), formats=["JPEG"]) as image:
            if image.size != SIZE:
                raise ValueError("The picture has the wrong size.")
            picture = image.convert("RGB")
    except OSError as error:
        raise ValueError("This is not a picture.") from error
    file.parent.mkdir(parents=True, exist_ok=True)
    partial = file.with_suffix(".partial")
    picture.save(partial, "JPEG", quality=88)
    partial.replace(file)
    for older in file.parent.glob(f"{owner_id}-*.jpg"):
        if older != file:
            older.unlink(missing_ok=True)
    done.set()


@lru_cache
def find_browser():
    """The path of a Chrome, Chromium or Edge. Windows always has Edge."""
    if settings.WALL_BROWSER:
        return settings.WALL_BROWSER
    for name in ("google-chrome", "chrome", "chromium", "chromium-browser", "microsoft-edge", "msedge"):
        if found := shutil.which(name):
            return found
    programs = [Path(os.environ[name]) for name in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA") if name in os.environ]
    places = [folder / "Google/Chrome/Application/chrome.exe" for folder in programs]
    places += [folder / "Microsoft/Edge/Application/msedge.exe" for folder in programs]
    places += [
        Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
    ]
    return next((str(place) for place in places if place.exists()), None)


def collage(owner, stacks):
    """A simple stand-in: the newest covers in rows, and the owner's name."""
    picture = Image.new("RGB", SIZE, "#2a1c12")
    draw = ImageDraw.Draw(picture)
    side, gap = 232, 24
    albums = [stack[0][1] for _, stack in stacks[-8:]]
    for number, album in enumerate(albums):
        x, y = 48 + (number % 4) * (side + gap), 48 + (number // 4) * (side + gap)
        front = cover_art.path(album.release, "front", "small")
        draw.rectangle((x + 6, y + 8, x + side + 6, y + side + 8), fill="#120b06")
        if front.exists():
            with Image.open(front) as cover:
                picture.paste(ImageOps.fit(cover.convert("RGB"), (side, side)), (x, y))
        else:
            draw.rectangle((x, y, x + side, y + side), fill=album.palette.get("background", "#8f4a2e"))
            _write(draw, (x + 16, y + 16), album.title, 26, side - 32, album.palette.get("ink", "#f4ead6"))
    if albums:
        _write(draw, (48, 566), f"{owner.get_username()}'s records", 40, 1100, "#efe2c6")
    else:
        _write(draw, (80, 270), f"{owner.get_username()}'s records", 80, 1040, "#efe2c6")
    content = BytesIO()
    picture.save(content, "JPEG", quality=88)
    return content.getvalue()


def _write(draw, place, text, size, width, color):
    font = ImageFont.load_default(size)
    while draw.textlength(text, font) > width and len(text) > 2:
        text = text.rstrip("…")[:-1] + "…"
    draw.text(place, text, fill=color, font=font)
