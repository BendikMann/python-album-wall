def needs_username(user):
    """Accounts created before usernames existed have their email as username."""
    return "@" in user.get_username()


# The limit of an email address. No username is longer, and SQLite refuses to compare very long names without capitals.
LOGIN_NAME_LENGTH = 254


def find_user(name):
    """The account that someone means when they log in with this email, or with this username."""
    from django.contrib.auth.models import User

    name = (name or "").strip()
    if not name or len(name) > LOGIN_NAME_LENGTH:
        return None
    return User.objects.filter(email__iexact=name).first() or User.objects.filter(username__iexact=name).first()
