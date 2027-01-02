import logging

from django import forms
from django.conf import settings
from django.contrib.auth.forms import (
    AuthenticationForm, PasswordChangeForm, PasswordResetForm, SetPasswordForm, UserCreationForm
)
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.validators import RegexValidator
from django.db.models import Q

from accounts import throttle
from accounts.backends import LOGIN_NAME_LENGTH
from chronology.models import Wall

logger = logging.getLogger(__name__)

PASSWORD_HELP = "At least 8 characters, not only numbers, and nothing easy to guess."


class UsernameField(forms.CharField):
    """A public name for wall links. It cannot contain "@", so it is never an email."""

    default_validators = [
        RegexValidator(r"\A[A-Za-z0-9_-]+\Z", "Use only letters, numbers, hyphens and underscores."),
    ]

    def __init__(self, **kwargs):
        kwargs.setdefault("label", "Username")
        kwargs.setdefault("max_length", 30)
        kwargs.setdefault("help_text", "Shown in the link to your wall. Letters, numbers, hyphens and underscores only.")
        kwargs.setdefault("widget", forms.TextInput(attrs={"autocomplete": "username"}))
        super().__init__(**kwargs)


class EmailAuthenticationForm(AuthenticationForm):
    error_messages = {
        **AuthenticationForm.error_messages,
        "invalid_login": "That email and password don't go together. Check the capitals in your password.",
        "too_many_tries": "Too many wrong tries. Try again later, or use “Forgot your password?” below to get in now.",
    }
    # The limit of an email address. Django's own form only sets the limit in the page, which a script ignores.
    username = forms.CharField(
        label="Email",
        max_length=LOGIN_NAME_LENGTH,
        widget=forms.EmailInput(attrs={"autofocus": True, "autocomplete": "email"}),
    )


    def clean(self):
        # Checked here as well as in the backend, so that the page can say why.
        if throttle.is_limited(self.request, self.cleaned_data.get("username")):
            raise forms.ValidationError(self.error_messages["too_many_tries"], code="too_many_tries")
        return super().clean()


class ShortPasswordHelp:
    """Says what a new password needs in one line, instead of Django's list."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for name in ("password1", "new_password1"):
            if name in self.fields:
                self.fields[name].help_text = PASSWORD_HELP
        for name in ("password2", "new_password2"):
            if name in self.fields:
                self.fields[name].help_text = ""
                self.fields[name].label = "The same password again"


class NewPasswordForm(ShortPasswordHelp, SetPasswordForm):
    pass


class ChangePasswordForm(ShortPasswordHelp, PasswordChangeForm):
    pass


class EmailUserCreationForm(ShortPasswordHelp, UserCreationForm):
    username = UsernameField()
    email = forms.EmailField(
        label="Email",
        required=True,
        widget=forms.EmailInput(attrs={"autocomplete": "email"}),
    )
    # The room the new wall hangs in.
    setting = forms.SlugField(max_length=40, required=False, widget=forms.HiddenInput)

    class Meta(UserCreationForm.Meta):
        model = User
        fields = ("username", "email")

    def clean_email(self):
        email = self.cleaned_data["email"].strip()
        # Accounts from before usernames have their address as username, and some have nothing in email.
        if User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).exists():
            raise forms.ValidationError("An account with this email already exists.")
        return email

    def save(self, commit=True):
        user = super().save(commit)
        if commit and self.cleaned_data["setting"]:
            Wall.objects.create(owner=user, setting=self.cleaned_data["setting"])
        return user


def _under_hourly_limit(key, limit):
    cache.add(key, 0, timeout=60 * 60)
    try:
        return cache.incr(key) <= limit
    except ValueError:  # The hour ended between the two calls.
        return True


class LimitedPasswordResetForm(PasswordResetForm):
    """Stop people from flooding a mailbox, or using up the email allowance."""

    def send_mail(self, subject_template_name, email_template_name, context, *args, **kwargs):
        user_id = context["user"].pk
        allowed = _under_hourly_limit(
            f"password-reset-{user_id}", settings.PASSWORD_RESETS_PER_ADDRESS
        ) and _under_hourly_limit("password-reset-total", settings.PASSWORD_RESETS_IN_TOTAL)
        if not allowed:
            logger.warning("Password reset email for user %s not sent: hourly limit reached", user_id)
            return
        super().send_mail(subject_template_name, email_template_name, context, *args, **kwargs)


class ChooseUsernameForm(forms.ModelForm):
    username = UsernameField()

    class Meta:
        model = User
        fields = ("username",)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.previous_username = self.instance.username
        self.initial["username"] = ""

    def clean_username(self):
        username = self.cleaned_data["username"]
        if User.objects.filter(username__iexact=username).exclude(pk=self.instance.pk).exists():
            raise forms.ValidationError("A user with that username already exists.")
        return username

    def save(self, commit=True):
        # Without this, an account that only had its email as username could no longer log in with it.
        if not self.instance.email:
            self.instance.email = self.previous_username
        return super().save(commit)
