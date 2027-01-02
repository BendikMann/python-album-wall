from django.conf import settings
from django.contrib.auth.views import redirect_to_login
from django.urls import reverse

from accounts import throttle
from accounts.usernames import needs_username

# The images are also exempt because reading the user would stop covers from being
# cached once for everyone.
EXEMPT_URL_NAMES = {
    "choose-username", "logout", "album-cover", "album-art", "wall-api",
    # These answer with JSON, and say themselves that a username is missing.
    "critique-api", "papers-api", "paper-api", "bin-api",
}


class DeviceCookieMiddleware:
    """Marks a browser that has logged in, so that wrong tries by strangers don't shut it out. See accounts/throttle.py."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if device := getattr(request, "new_device", None):
            response.set_cookie(
                throttle.DEVICE_COOKIE, device, max_age=throttle.DEVICE_AGE, httponly=True, samesite="Lax",
                secure=settings.SESSION_COOKIE_SECURE,
            )
        return response


class ChooseUsernameMiddleware:
    """Send logged-in users who still have an email as username to pick a new one."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_view(self, request, view_func, view_args, view_kwargs):
        match = request.resolver_match
        if match.url_name in EXEMPT_URL_NAMES or "admin" in match.app_names:
            return None

        if request.user.is_authenticated and needs_username(request.user):
            next_url = request.get_full_path() if request.method == "GET" else reverse("profile")
            return redirect_to_login(next_url, login_url=reverse("choose-username"))

        return None
