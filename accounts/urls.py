from django.urls import path
from django.contrib.auth.views import LoginView

from .forms import EmailAuthenticationForm
from .views import ChooseUsernameView, SignUpView, ProfileView, FavoriteHistoryView

urlpatterns = [
    path("login/", LoginView.as_view(authentication_form=EmailAuthenticationForm), name="login"),
    path("signup/", SignUpView.as_view(), name="signup"),
    path("username/", ChooseUsernameView.as_view(), name="choose-username"),
    path("profile/", ProfileView.as_view(), name="profile"),
    path("profile/history/<int:year>/", FavoriteHistoryView.as_view(), name="favorite-history"),
]
