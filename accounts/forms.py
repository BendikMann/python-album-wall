import logging

from django import forms
from django.conf import settings
from django.contrib.auth.forms import AuthenticationForm, PasswordResetForm, UserCreationForm
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.validators import RegexValidator

logger = logging.getLogger(__name__)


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
    username = forms.CharField(
        label="Email",
        widget=forms.EmailInput(attrs={"autofocus": True, "autocomplete": "email"}),
    )


class EmailUserCreationForm(UserCreationForm):
    username = UsernameField()
    email = forms.EmailField(
        label="Email",
        required=True,
        widget=forms.EmailInput(attrs={"autocomplete": "email"}),
    )

    class Meta(UserCreationForm.Meta):
        model = User
        fields = ("username", "email")

    def clean_email(self):
        email = self.cleaned_data["email"].strip()
        if User.objects.filter(email__iexact=email).exists():
            raise forms.ValidationError("An account with this email already exists.")
        return email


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
