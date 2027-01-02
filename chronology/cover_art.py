"""Scans from the Cover Art Archive, saved as square images in MEDIA_ROOT/albums/<release>/."""
import json
import re
import time
from http.client import HTTPException
from io import BytesIO
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from PIL import Image, ImageOps

ARCHIVE = "https://coverartarchive.org"
# The large one is saved last, because it tells saved_faces that a face is complete.
SIZES = {"small": 500, "large": 1200}
MAX_BYTES = 20 * 1024 * 1024

# Discs are counted from 1.
FACES = re.compile(r"front|back|inside-left|inside-right|sleeve-[1-9]\d?")
_INSIDE = re.compile(r"gatefold(?!.*outside)|inside|interior|inner (?!sleeve)|\bopen", re.IGNORECASE)
_EXTRAS = re.compile(r"\bobi\b|sticker|hype|shrink", re.IGNORECASE)


class CoverArtError(Exception):
    """The archive could not answer now. Missing art is not an error."""


def path(release, face, size):
    return settings.MEDIA_ROOT / "albums" / str(release) / f"{face}-{size}.jpg"


def saved_faces(release):
    folder = path(release, "front", "large").parent
    return sorted(file.name.removesuffix("-large.jpg") for file in folder.glob("*-large.jpg"))


def save_front(album):
    """Uses the front of the saved release, or else the one that stands for the whole album."""
    found = None
    for kind, mbid in (("release", album.release), ("release-group", album.release_group)):
        image = _get_image(f"{ARCHIVE}/{kind}/{mbid}/front-1200")
        if image and _is_square(image):
            found = image
            break
        # Cassettes have tall covers, which lose a lot when they are cut.
        found = found or image
    if found:
        _save(album.release, "front", _square(found))
    return found is not None


def save_other_sides(album, edition):
    """Looks through the editions for a back, the inside of the sleeve and the paper sleeves."""
    wanted = {"back"} | {f"sleeve-{number}" for number in range(1, len(edition.discs) + 1)}
    if edition.gatefold:
        wanted |= {"inside-left", "inside-right"}
    wanted -= set(saved_faces(album.release))

    # The saved release may be a CD. Its back still shows the right track list.
    releases = list(dict.fromkeys([*edition.art_releases, str(album.release)]))
    for release in releases:
        if not wanted:
            break
        listed = _get(f"{ARCHIVE}/release/{release}")
        if listed:
            wanted -= _save_from_release(album.release, release, _images(listed, release), wanted, len(edition.discs))


def _images(listed, release):
    """The images in the archive's list for a release. An error page instead of a list is a failure, not missing art."""
    try:
        answer = json.loads(listed)
    except ValueError as error:
        raise CoverArtError(f"{ARCHIVE}/release/{release}: the list of images can't be read") from error
    images = answer.get("images") if isinstance(answer, dict) else None
    return [image for image in images if isinstance(image, dict)] if isinstance(images, list) else []


def _save_from_release(album_release, art_release, images, wanted, disc_count):
    saved = set()

    def save(face, image):
        if face in wanted and face not in saved:
            _save(album_release, face, _square(image))
            saved.add(face)

    def fetch(image):
        # The address is built here, so that a wrong answer can't send the server anywhere else.
        try:
            number = int(image["id"])
        except (KeyError, TypeError, ValueError):
            return None
        return _get_image(f"{ARCHIVE}/release/{art_release}/{number}-1200.jpg")

    if "back" in wanted:
        for listed in sorted(images, key=_has_extras):
            if "Back" in listed.get("types", []) and not _INSIDE.search(listed.get("comment", "")):
                image = fetch(listed)
                if image and _is_spread(image):
                    # A sleeve lying open: the back is on the left of the front.
                    image = _halves(image)[0]
                if image and 0.85 < image.width / image.height < 1.35:
                    save("back", image)
                    break

    if "inside-left" in wanted or "inside-right" in wanted:
        _save_inside(images, fetch, save)

    # One image for each disc, but not both sides of the same sleeve.
    sleeves = [
        image for image in images
        if ("Liner" in image.get("types", []) or image.get("comment", "").strip().lower() in ("sleeve", "inner sleeve"))
        and not _INSIDE.search(image.get("comment", ""))
    ]
    if sleeves:
        step = 2 if len(sleeves) >= 2 * disc_count else 1
        for number, listed in enumerate(sleeves[::step][:disc_count], 1):
            if f"sleeve-{number}" in wanted:
                image = fetch(listed)
                if image and _is_square(image):
                    save(f"sleeve-{number}", image)
    return saved


def _save_inside(images, fetch, save):
    named = [
        image for image in images
        if _INSIDE.search(image.get("comment", "")) and not {"Medium", "Front"} & set(image.get("types", []))
    ]
    # Without a comment, only a picture as wide as two covers is likely to be the inside.
    unnamed = [
        image for image in images
        if image not in named and {"Booklet", "Panel", "Tray", "Other"} & set(image.get("types", []))
        and not {"Medium", "Front", "Back"} & set(image.get("types", []))
    ]
    panels = []
    for listed in named[:4] + unnamed[:3]:
        image = fetch(listed)
        if not image:
            continue
        if _is_spread(image):
            left, right = _halves(image)
            save("inside-left", left)
            save("inside-right", right)
            return
        if listed in named and _is_square(image):
            panels.append(image)
    if len(panels) >= 2:
        save("inside-left", panels[0])
        save("inside-right", panels[1])


def _has_extras(listed):
    """Whether a strip of paper or a sticker covers part of the art."""
    return bool({"Obi", "Sticker"} & set(listed.get("types", [])) or _EXTRAS.search(listed.get("comment", "")))


def _is_spread(image):
    return 1.75 < image.width / image.height < 2.3


def _is_square(image):
    return 0.85 < image.width / image.height < 1.18


def _halves(image):
    middle = image.width // 2
    return image.crop((0, 0, middle, image.height)), image.crop((middle, 0, image.width, image.height))


def _square(image):
    side = min(image.size)
    return ImageOps.fit(image, (side, side), Image.Resampling.LANCZOS)


def _save(release, face, image):
    for size, pixels in SIZES.items():
        target = path(release, face, size)
        target.parent.mkdir(parents=True, exist_ok=True)
        smaller = image.copy()
        smaller.thumbnail((pixels, pixels), Image.Resampling.LANCZOS)
        # Written under another name first, so that nobody gets half an image.
        partial = target.with_suffix(".partial")
        smaller.save(partial, "JPEG", quality=88, icc_profile=image.info.get("icc_profile"))
        partial.replace(target)


def _get_image(address):
    content = _get(address)
    if content is None:
        return None
    try:
        image = Image.open(BytesIO(content))
        profile = image.info.get("icc_profile") if image.mode == "RGB" else None
        image = ImageOps.exif_transpose(image).convert("RGB")
    except Exception:
        # Pillow has many errors for files that are damaged or not pictures at all. Such a scan is as good as missing.
        return None
    if min(image.size) < 100:
        return None
    image.info = {"icc_profile": profile}
    return image


def _get(address):
    """Returns None when the archive doesn't have it."""
    # Its servers often drop a connection, and the next try mostly works.
    for wait in (1, 3):
        try:
            return _get_once(address)
        except CoverArtError:
            time.sleep(wait)
    return _get_once(address)


def _get_once(address):
    request = Request(address, headers={"User-Agent": "Album-Wall/0.1"})
    try:
        with urlopen(request, timeout=20) as response:
            content = response.read(MAX_BYTES + 1)
    except HTTPError as error:
        if error.code in (400, 404):
            return None
        raise CoverArtError(f"{address}: {error}") from error
    except (URLError, OSError, HTTPException) as error:
        # HTTPException is for a download that stops halfway, which is not an OSError.
        raise CoverArtError(f"{address}: {error}") from error
    return content if len(content) <= MAX_BYTES else None
