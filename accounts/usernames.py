def needs_username(user):
    """Accounts created before usernames existed have their email as username."""
    return "@" in user.get_username()
