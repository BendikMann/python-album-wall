"""What people can write on and with. frontend/src/critique/stationery.ts knows what each of these looks like."""
import math

PAPERS = {
    "note": {"yellow", "pink", "blue", "green", "card", "receipt", "napkin"},
    "review": {"typing", "legal", "newsprint"},
    "letter": {"cream", "airmail", "hotel", "graph"},
}
PENS = {"ballpoint", "felt", "red", "green", "violet", "gold"}
HANDS = {"neat", "rushed", "careful", "loud", "typed"}
LENGTHS = {"note": 200, "review": 6000, "letter": 2000}
TITLE = 120

MOST_STROKES, MOST_POINTS = 80, 4000
SIDE = 1000  # a doodle's places are whole numbers from 0 to this


class BadPaperError(ValueError):
    """The message can be shown to whoever wrote it."""


def _can_be_saved(text):
    # JSON can hold half of a character that takes two ("\\ud83d"), which no database can save.
    try:
        text.encode()
    except UnicodeEncodeError:
        return False
    return True


def read_text(value, most):
    if not isinstance(value, str) or "\0" in value or not _can_be_saved(value):
        raise BadPaperError("That can't be written down.")
    value = value.replace("\r\n", "\n").strip()
    if len(value) > most:
        raise BadPaperError(f"That doesn't fit. The paper ends after {most} characters.")
    return value


def read_look(kind, value):
    look = value if isinstance(value, dict) else {}
    chosen = {name: look.get(name) for name in ("paper", "pen", "hand")}
    for name, known in (("paper", PAPERS[kind]), ("pen", PENS), ("hand", HANDS)):
        if not isinstance(chosen[name], str) or chosen[name] not in known:
            raise BadPaperError(f"Choose a {'handwriting' if name == 'hand' else name} first.")
    return chosen


def read_doodle(value):
    """A list of strokes: {"pen": "red", "size": 2, "line": [x, y, x, y, ...]}."""
    if not isinstance(value, list) or len(value) > MOST_STROKES:
        raise BadPaperError("That drawing has too many lines for one piece of paper.")
    strokes, points = [], 0
    for stroke in value:
        line = stroke.get("line") if isinstance(stroke, dict) else None
        if (
            not isinstance(line, list) or len(line) < 2 or len(line) % 2
            or not isinstance(stroke.get("pen"), str) or stroke["pen"] not in PENS
            or type(stroke.get("size")) is not int or not 1 <= stroke["size"] <= 4
            or any(type(n) is not int or not 0 <= n <= SIDE for n in line)
        ):
            raise BadPaperError("That drawing can't be read.")
        points += len(line) // 2
        strokes.append({"pen": stroke["pen"], "size": stroke["size"], "line": line})
    if points > MOST_POINTS:
        raise BadPaperError("That drawing is too detailed for one piece of paper.")
    return strokes


def _is_finite(number):
    if type(number) not in (int, float):
        return False
    try:
        return math.isfinite(number)
    except OverflowError:  # a whole number with hundreds of digits
        return False


def read_spot(value):
    """Notes may hang over the edge of what they are on, but have to touch it."""
    spot = value if isinstance(value, dict) else {}
    numbers = [spot.get(name) for name in ("x", "y", "turn")]
    if not all(_is_finite(n) for n in numbers):
        raise BadPaperError("Choose where to stick it.")
    x, y, turn = numbers
    return {
        "x": round(min(0.56, max(-0.56, x)), 4),
        "y": round(min(0.56, max(-0.56, y)), 4),
        "turn": round(math.remainder(turn, math.tau), 4),
    }
