from django import forms
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User
from django.core.validators import RegexValidator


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
