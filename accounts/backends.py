from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied

from accounts import throttle
from accounts.usernames import LOGIN_NAME_LENGTH, find_user  # noqa: F401  The length is also used by the form.


class EmailOrUsernameBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        login_value = (username or kwargs.get(User.USERNAME_FIELD) or "").strip()
        if not login_value or password is None or len(login_value) > LOGIN_NAME_LENGTH:
            return None
        if throttle.is_limited(request, login_value):
            # This also stops the backends after this one.
            raise PermissionDenied

        user = find_user(login_value)
        if user is None:
            # Takes as long as checking a real password, so that the wait doesn't say if there is an account.
            User().set_password(password)
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
