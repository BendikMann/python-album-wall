"""Slows down guessing at passwords, without letting a stranger lock someone out of their own account.

It follows OWASP's Authentication Cheat Sheet and NIST SP 800-63B, section 3.2.2:

- Wrong tries are counted for the account, not only for the address they come from, which a guesser can change.
- Each time the limit is reached, the wait is twice as long as the time before.
- A browser that has logged in to the account before has a "device cookie" and a count of its own. So someone who
  guesses at an email on purpose only shuts out browsers that were never logged in to it, not its owner at home.
  (https://owasp.org/www-community/Slow_Down_Online_Guessing_Attacks_with_Device_Cookies)
- An owner who is shut out anyway gets in with the link from "Forgot your password?", see accounts/urls.py.
- Many wrong tries from one address are stopped as well, for a guesser who tries one password on many accounts.
- The page says the same for a name that has an account and one that doesn't.
"""
import hashlib
import secrets

from django.conf import settings
from django.contrib.auth.signals import user_logged_in, user_login_failed
from django.core import signing
from django.core.cache import cache
from django.dispatch import receiver

from accounts.usernames import find_user

DEVICE_COOKIE = "device"
DEVICE_AGE = 365 * 24 * 60 * 60
_SALT = "accounts.throttle.device"
# How long the number of waits is remembered, and the longest wait.
_DAY = 24 * 60 * 60


def _counters(request, name):
    """The counts that a try belongs to, as (key, limit): one for the account or this browser, and one for the address."""
    counters = []
    name = (name or "").strip().casefold()
    if name:
        device = _device(request, name)
        if device:
            counters.append((f"login-device-{device}", settings.LOGIN_TRIES_PER_NAME))
        else:
            counters.append((f"login-name-{hashlib.sha256(name.encode(errors='replace')).hexdigest()}", settings.LOGIN_TRIES_PER_NAME))
    if visitor := _visitor(request):
        counters.append((f"login-visitor-{visitor}", settings.LOGIN_TRIES_PER_VISITOR))
    return counters


def _device(request, name):
    """The number of this browser, if it has logged in to the account with this name before."""
    if request is None or DEVICE_COOKIE not in request.COOKIES:
        return None
    try:
        device = signing.loads(request.COOKIES[DEVICE_COOKIE], salt=_SALT, max_age=DEVICE_AGE)
        account, number = int(device["account"]), str(device["number"])
    except (signing.BadSignature, KeyError, TypeError, ValueError):
        return None
    user = find_user(name)
    return number if user is not None and user.pk == account else None


def _visitor(request):
    if request is None:
        return None
    if getattr(settings, "SECURE_PROXY_SSL_HEADER", None):
        # Behind Cloudflare every request comes from the tunnel on this computer. Cloudflare writes this header
        # itself, so visitors can't choose it. Without it everyone would share one count, so there is none.
        return request.META.get("HTTP_CF_CONNECTING_IP")
    return request.META.get("REMOTE_ADDR")


def is_limited(request, name):
    return any(cache.get(f"{key}-shut") for key, _ in _counters(request, name))


def _name(credentials):
    return credentials.get("username") or credentials.get("email") or ""


@receiver(user_login_failed)
def count_failure(credentials, request=None, **kwargs):
    window = settings.LOGIN_TRIES_MINUTES * 60
    for key, limit in _counters(request, _name(credentials)):
        if cache.get(f"{key}-shut"):
            continue  # A try that was refused without looking at the password doesn't make the wait longer.
        cache.add(key, 0, timeout=window)
        try:
            tries = cache.incr(key)
        except ValueError:  # The time ended between the two calls.
            continue
        if tries >= limit:
            # Twice as long each time: a quarter of an hour, half an hour, an hour, and so on up to a day.
            times = cache.get(f"{key}-times", 0)
            cache.set(f"{key}-shut", True, timeout=min(window * 2 ** times, _DAY))
            cache.set(f"{key}-times", times + 1, timeout=_DAY)
            cache.delete(key)


@receiver(user_logged_in)
def forget_failures(request, user, **kwargs):
    # Only for the account or this browser. Someone who guesses at many accounts doesn't start again
    # by logging in to their own, and a guesser doesn't start again when the owner logs in at home.
    for name in {user.get_username(), user.email} - {""}:
        for key, _ in _counters(request, name)[:1]:
            cache.delete_many([key, f"{key}-shut", f"{key}-times"])
    if request is not None:
        # A new one after every login. DeviceCookieMiddleware sends it.
        request.new_device = signing.dumps({"account": user.pk, "number": secrets.token_urlsafe(16)}, salt=_SALT)
