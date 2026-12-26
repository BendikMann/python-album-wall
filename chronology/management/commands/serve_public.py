import os
import shutil
import signal
import subprocess
import sys
from email.utils import parseaddr

from django.conf import settings
from django.core.mail import send_mail
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from waitress.server import create_server

from chronology import previews


class Command(BaseCommand):
    help = "Runs the public site: the web server, and the Cloudflare Tunnel that leads to it."

    def add_arguments(self, parser):
        parser.add_argument("--port", type=int, default=8000)
        parser.add_argument("--check", action="store_true", help="Only check the settings.")
        parser.add_argument("--test-email", metavar="ADDRESS", help="Only send a test email to this address.")
        parser.add_argument("--no-tunnel", action="store_true", help="When cloudflared already runs as a service.")

    def handle(self, *args, **options):
        problems = self.find_problems(needs_tunnel=not options["no_tunnel"])
        for problem in problems:
            self.stderr.write(f"- {problem}")
        if options["test_email"]:
            self.send_test_email(options["test_email"])
            return
        if problems:
            raise CommandError("Fix the settings above in .env first. .env.example explains them.")
        self.stdout.write("The settings are complete.")
        if not previews.find_browser():
            self.stdout.write("Chrome or Edge was not found, so links to walls show a simple collage. See WALL_BROWSER.")
        if options["check"]:
            return

        settings.LOCAL_ADDRESS = f"http://127.0.0.1:{options['port']}"
        call_command("migrate", interactive=False)
        call_command("collectstatic", interactive=False, verbosity=0)
        # Loaded here because it lists the static files when it starts.
        from album_wall.wsgi import application

        # Only programs on this computer can connect, so visitors have to come through the tunnel.
        server = create_server(
            application, host="127.0.0.1", port=options["port"], threads=8,
            trusted_proxy="127.0.0.1", trusted_proxy_headers={"x-forwarded-proto"},
        )
        # Being stopped by the system also has to stop the tunnel.
        signal.signal(signal.SIGTERM, lambda *_: sys.exit())
        tunnel = None
        if not options["no_tunnel"]:
            # The token goes through the environment, so that it isn't visible in the list of programs.
            tunnel = subprocess.Popen(
                [shutil.which("cloudflared"), "tunnel", "--no-autoupdate", "run"],
                env=os.environ | {"TUNNEL_TOKEN": settings.CLOUDFLARE_TUNNEL_TOKEN},
            )
        self.stdout.write(f"Album Wall runs at https://{settings.SITE_DOMAIN}. Press Ctrl+C to stop.")
        try:
            server.run()
        except KeyboardInterrupt:
            pass
        finally:
            server.close()
            if tunnel:
                tunnel.terminate()
                tunnel.wait()

    def find_problems(self, needs_tunnel):
        problems = []
        if not settings.SITE_DOMAIN:
            problems.append("SITE_DOMAIN is missing.")
        elif "/" in settings.SITE_DOMAIN or ":" in settings.SITE_DOMAIN:
            problems.append("SITE_DOMAIN must be only the name, such as albums.example.com.")
        if settings.DEBUG:
            problems.append("DJANGO_DEBUG must be off, because debug pages show private details.")
        if len(settings.SECRET_KEY) < 40 or settings.SECRET_KEY.startswith("django-insecure"):
            problems.append("DJANGO_SECRET_KEY must be a new, long random value.")
        if needs_tunnel:
            if not settings.CLOUDFLARE_TUNNEL_TOKEN:
                problems.append("CLOUDFLARE_TUNNEL_TOKEN is missing.")
            if not shutil.which("cloudflared"):
                problems.append("cloudflared is not installed.")
        if not settings.EMAIL_HOST_PASSWORD:
            problems.append("EMAIL_PASSWORD is missing, so password resets can't be sent.")
        if parseaddr(settings.DEFAULT_FROM_EMAIL)[1].endswith("@localhost"):
            problems.append("EMAIL_FROM is missing.")
        return problems

    def send_test_email(self, address):
        try:
            send_mail("Album Wall test", "Emails from Album Wall work.", None, [address])
        except OSError as error:  # Includes everything that the mail server can refuse.
            raise CommandError(f"The email was not sent: {error}") from error
        self.stdout.write(f"Sent a test email to {address}.")
