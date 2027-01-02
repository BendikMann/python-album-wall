from django.urls import path
from django.contrib.auth.views import LoginView, PasswordChangeView, PasswordResetConfirmView, PasswordResetView

from .forms import ChangePasswordForm, EmailAuthenticationForm, LimitedPasswordResetForm, NewPasswordForm
from .views import ChooseUsernameView, SignUpView, ProfileView, FavoriteHistoryView

urlpatterns = [
    path("login/", LoginView.as_view(authentication_form=EmailAuthenticationForm), name="login"),
    path("password_reset/", PasswordResetView.as_view(form_class=LimitedPasswordResetForm), name="password_reset"),
    path("reset/<uidb64>/<token>/", PasswordResetConfirmView.as_view(
        # Logs in at once, so that an owner gets in while wrong tries by someone else have shut the login.
        form_class=NewPasswordForm, post_reset_login=True,
        post_reset_login_backend="accounts.backends.EmailOrUsernameBackend",
    ), name="password_reset_confirm"),
    path("password_change/", PasswordChangeView.as_view(form_class=ChangePasswordForm), name="password_change"),
    path("signup/", SignUpView.as_view(), name="signup"),
    path("username/", ChooseUsernameView.as_view(), name="choose-username"),
    path("profile/", ProfileView.as_view(), name="profile"),
    path("profile/history/<int:year>/", FavoriteHistoryView.as_view(), name="favorite-history"),
]
