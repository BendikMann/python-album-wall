from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied

from accounts import throttle

LOGIN_NAME_LENGTH = 254


class EmailOrUsernameBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        login_value = (username or kwargs.get(User.USERNAME_FIELD) or "").strip()
        # No address or name is longer, and SQLite refuses to compare very long ones without capitals.
        if not login_value or password is None or len(login_value) > LOGIN_NAME_LENGTH:
            return None
        if throttle.is_limited(request, login_value):
            # This also stops the backends after this one, and counts as one more wrong try.
            raise PermissionDenied

        user = User.objects.filter(email__iexact=login_value).first()
        if user is None:
            user = User.objects.filter(username__iexact=login_value).first()

        if user is not None and user.check_password(password) and self.user_can_authenticate(user):
            return user

        return None
