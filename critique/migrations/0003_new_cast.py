from django.db import migrations
from django.db.models import Q

FORMER = ["crust", "hiss", "clerk", "vantongeren", "moth"]


def make_room(apps, schema_editor):
    """Takes down the ready-made lines of the critics who left, so that the new cast has a look at those albums.

    An album is left alone when someone answered one of its lines or threw one away. Letters and notes on reviews stay too.
    """
    Paper, HouseVisit = apps.get_model("critique", "Paper"), apps.get_model("critique", "HouseVisit")
    lines = Paper.objects.filter(critic__in=FORMER, author=None, opinion=None, kind__in=["note", "review"]).exclude(favorite=None)
    touched = lines.filter(Q(notes__isnull=False) | Q(binned_at__isnull=False)).values_list("favorite", flat=True)
    for wall, favorite in set(lines.exclude(favorite__in=set(touched)).values_list("wall", "favorite")):
        HouseVisit.objects.filter(wall=wall, occasion=f"album {favorite}").delete()
        lines.filter(wall=wall, favorite=favorite).delete()


class Migration(migrations.Migration):

    dependencies = [("critique", "0002_curated_opinions")]

    operations = [migrations.RunPython(make_room, migrations.RunPython.noop)]
