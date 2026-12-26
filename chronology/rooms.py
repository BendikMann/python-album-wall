from chronology.models import Wall


def room(request):
    """The room that a page is in: the one of your own wall. Views can choose another."""
    user = getattr(request, "user", None)
    if user is None or not user.is_authenticated:
        return {"room": ""}
    return {"room": get_room(user)}


def get_room(owner):
    return Wall.objects.filter(owner=owner).values_list("setting", flat=True).first() or "cabin"
