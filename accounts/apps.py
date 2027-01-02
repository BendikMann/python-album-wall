from django.apps import AppConfig


class AccountsConfig(AppConfig):
    name = 'accounts'

    def ready(self):
        from accounts import throttle  # noqa: F401  It listens for logins that fail.
