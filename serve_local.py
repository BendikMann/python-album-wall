"""Lets phones and computers on the same network use Album Wall: uv run python serve_local.py

For playing with people you know. documentation/cloudflare.md is about a public site.
"""
import os
import secrets
import socket

from dotenv import load_dotenv

PORT = 8000


def network_address():
    """This computer's address on the network with the internet connection. Nothing is sent."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(("8.8.8.8", 53))
        return probe.getsockname()[0]


def main():
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
    address = network_address()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "album_wall.settings")
    # Debug pages would show other people this computer's settings.
    os.environ["DJANGO_DEBUG"] = "0"
    os.environ["DJANGO_ALLOWED_HOSTS"] = f"{address},127.0.0.1,localhost"
    # Without a key in .env, everyone has to log in again after a restart.
    if not os.environ.get("DJANGO_SECRET_KEY"):
        os.environ["DJANGO_SECRET_KEY"] = secrets.token_urlsafe(50)

    import django
    from django.conf import settings
    from django.core.management import call_command
    from waitress import serve

    django.setup()
    # There is no HTTPS on a local network, and browsers don't send secure cookies without it.
    settings.SESSION_COOKIE_SECURE = settings.CSRF_COOKIE_SECURE = False
    settings.SECURE_CROSS_ORIGIN_OPENER_POLICY = None  # Browsers ignore it without HTTPS, with a warning.
    settings.LOCAL_ADDRESS = f"http://127.0.0.1:{PORT}"
    call_command("migrate", interactive=False, verbosity=0)
    call_command("collectstatic", interactive=False, verbosity=0)
    # Loaded here because it lists the static files when it starts.
    from album_wall.wsgi import application

    print(f"Album Wall runs at http://{address}:{PORT}/ for everyone on this network. Press Ctrl+C to stop.", flush=True)
    # Only this network and this computer, and no other connections such as a VPN.
    serve(application, listen=f"{address}:{PORT} 127.0.0.1:{PORT}", threads=16)


if __name__ == "__main__":
    main()
