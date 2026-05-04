from django.urls import path

from .views import SignUpView, ProfileView, FavoriteHistoryView

urlpatterns = [
    path("signup/", SignUpView.as_view(), name="signup"),
    path("profile/", ProfileView.as_view(), name="profile"),
    path("profile/history/<int:year>/", FavoriteHistoryView.as_view(), name="favorite-history"),
]