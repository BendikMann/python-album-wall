"""Slows down guessing at passwords: a few wrong tries for one name, or many from one visitor, and the door stays shut for a while."""
import hashlib

from django.conf import settings
from django.contrib.auth.signals import user_logged_in, user_login_failed
from django.core.cache import cache
from django.dispatch import receiver


def _keys(request, name):
    """The counters of a try, each with its limit: one for the name, and one for where it comes from."""
    keys = []
    name = (name or "").strip().casefold()
    if name:
        keys.append((f"login-tries-name-{hashlib.sha256(name.encode(errors='replace')).hexdigest()}", settings.LOGIN_TRIES_PER_NAME))
    if visitor := _visitor(request):
        keys.append((f"login-tries-visitor-{visitor}", settings.LOGIN_TRIES_PER_VISITOR))
    return keys


def _visitor(request):
    if request is None:
        return None
    if getattr(settings, "SECURE_PROXY_SSL_HEADER", None):
        # Behind Cloudflare every request comes from the tunnel on this computer. Cloudflare writes this header
        # itself, so visitors can't choose it. Without it everyone would share one counter, so there is none.
        return request.META.get("HTTP_CF_CONNECTING_IP")
    return request.META.get("REMOTE_ADDR")


def is_limited(request, name):
    return any(cache.get(key, 0) >= limit for key, limit in _keys(request, name))


def _name(credentials):
    return credentials.get("username") or credentials.get("email") or ""


@receiver(user_login_failed)
def count_failure(credentials, request=None, **kwargs):
    for key, _ in _keys(request, _name(credentials)):
        cache.add(key, 0, timeout=settings.LOGIN_TRIES_MINUTES * 60)
        try:
            cache.incr(key)
        except ValueError:  # The time ended between the two calls.
            pass


@receiver(user_logged_in)
def forget_failures(request, user, **kwargs):
    # Only for the name. A visitor who guesses at many accounts doesn't start again by logging in to their own.
    for name in (user.get_username(), user.email):
        for key, _ in _keys(None, name):
            cache.delete(key)
