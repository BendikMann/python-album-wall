from django.contrib.auth.models import Group, Permission, User
from django.core.management.base import BaseCommand, CommandError

ROLE = "Persona curator"


class Command(BaseCommand):
    help = "Lets someone write what the house critics say, at /curator/."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--remove", action="store_true", help="Take the role away again.")

    def handle(self, *args, **options):
        user = User.objects.filter(username__iexact=options["username"]).first()
        if user is None:
            raise CommandError(f"There is nobody called {options['username']}.")
        role, _ = Group.objects.get_or_create(name=ROLE)
        role.permissions.add(Permission.objects.get(content_type__app_label="critique", codename="curate"))
        if options["remove"]:
            user.groups.remove(role)
            self.stdout.write(f"{user} is no longer a persona curator.")
        else:
            user.groups.add(role)
            self.stdout.write(f"{user} is a persona curator now. The desk is at /curator/.")
