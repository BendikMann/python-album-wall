"""Works out what an album looks like as vinyl: its discs, their sides, and whether the sleeve folds open."""
import re
from dataclasses import dataclass, field
from datetime import date

import musicbrainzngs

from chronology.models import Album

# About what fits on one record. Only used for albums that never came out on vinyl.
SECONDS_PER_DISC = 48 * 60


@dataclass
class Edition:
    discs: list
    gatefold: bool
    gatefold_known: bool
    # The releases to look for scans in, best first.
    art_releases: list = field(default_factory=list)


def find_vinyl_edition(release_id, release_group_id):
    release_id = str(release_id)
    response = musicbrainzngs.browse_releases(release_group=str(release_group_id), includes=["media"], limit=100)
    editions = [
        release for release in response.get("release-list", [])
        if _vinyl_discs(release) and release.get("status", "Official") == "Official"
    ]
    # The saved release if it is vinyl, otherwise the first pressing.
    editions.sort(key=lambda release: (
        release["id"] != release_id,
        _vinyl_discs(release) != len(release["medium-list"]),
        release.get("date") or "9999",
    ))
    chosen = editions[0] if editions else None

    details = musicbrainzngs.get_release_by_id(chosen["id"] if chosen else release_id, ["recordings", "media"])
    media = details.get("release", {}).get("medium-list", [])
    if chosen:
        discs = [_split_sides(_tracks(medium)) for medium in media if _is_vinyl(medium)]
        same_size = [release for release in editions if _vinyl_discs(release) == _vinyl_discs(chosen)]
    else:
        discs = _press_on_vinyl([track for medium in media for track in _tracks(medium)])
        same_size = []
    discs = discs or [[[], []]]

    packaging = [release.get("packaging") for release in same_size if release.get("packaging")]
    known = bool(packaging)
    gatefold = "Gatefold Cover" in packaging if known else len(discs) > 1

    # Python's sort is stable, so among equals the first pressing stays in front.
    with_art = sorted(same_size, key=lambda release: (
        release["id"] != release_id, -_art_score(release, gatefold)
    ))
    return Edition(
        discs=_name_sides(discs),
        gatefold=gatefold,
        gatefold_known=known,
        art_releases=[release["id"] for release in with_art if _art_score(release, gatefold)][:3],
    )


def preview(release_id):
    """An unsaved Album with the tracks of one release, from a single request."""
    release = musicbrainzngs.get_release_by_id(
        str(release_id), ["recordings", "media", "artists", "release-groups"]
    )["release"]
    media = release.get("medium-list", [])
    pressed = [_split_sides(_tracks(medium)) for medium in media if _is_vinyl(medium)]
    discs = pressed or _press_on_vinyl([track for medium in media for track in _tracks(medium)])
    group = release.get("release-group", {})
    first_date = str(group.get("first-release-date") or release.get("date") or "")
    return Album(
        release=release_id,
        title=release.get("title", ""),
        artist=release.get("artist-credit-phrase", ""),
        released=date(int(first_date[:4]), 1, 1) if first_date[:4].isdigit() else None,
        discs=_name_sides(discs),
    )


def _name_sides(discs):
    return [
        {"sides": [_side(_side_name(2 * number + side), tracks) for side, tracks in enumerate(sides)]}
        for number, sides in enumerate(discs)
    ]


def _is_vinyl(medium):
    return "vinyl" in medium.get("format", "").lower()


def _vinyl_discs(release):
    return sum(_is_vinyl(medium) for medium in release.get("medium-list", []))


def _art_score(release, gatefold):
    art = release.get("cover-art-archive", {})
    score = min(int(art.get("count") or 0), 20)
    if art.get("back") == "true":
        score += 20
    if score and gatefold and release.get("packaging") == "Gatefold Cover":
        score += 10
    return score


def _side_name(index):
    return chr(ord("A") + index) if index < 26 else str(index + 1)


def _side(name, tracks):
    return {
        "name": name,
        "tracks": [track | {"position": f"{name}{number}"} for number, track in enumerate(tracks, 1)],
    }


def _tracks(medium):
    tracks = []
    for track in medium.get("track-list", []):
        length = track.get("track_or_recording_length")
        tracks.append({
            "position": track.get("number") or track.get("position", ""),
            "title": track.get("title") or track.get("recording", {}).get("title", ""),
            "seconds": round(int(length) / 1000) if length else None,
        })
    return tracks


def _split_sides(tracks):
    """Uses positions such as A1 and B2 when there are any, and otherwise splits by length."""
    letters = [match[1].upper() if (match := re.match(r"([A-Za-z]+)", track["position"])) else "" for track in tracks]
    names = list(dict.fromkeys(letters))
    if len(names) == 2 and all(names):
        return [[track for track, letter in zip(tracks, letters) if letter == name] for name in names]

    if len(names) == 1 and names[0]:
        return [tracks, []]

    total = sum(_length(track) for track in tracks)
    first, played = [], 0
    for track in tracks:
        if first and played + _length(track) / 2 > total / 2:
            break
        first.append(track)
        played += _length(track)
    return [first, tracks[len(first):]]


def _length(track):
    return track["seconds"] or 210


def _press_on_vinyl(tracks):
    total = sum(_length(track) for track in tracks)
    count = max(1, -(-total // SECONDS_PER_DISC))
    discs, played = [[] for _ in range(count)], 0
    for track in tracks:
        middle = played + _length(track) / 2
        discs[min(int(middle * count / total), count - 1)].append(track)
        played += _length(track)
    return [_split_sides(disc) for disc in discs if disc]
