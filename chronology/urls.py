from django.urls import path

from .views import AlbumSearchView, get_cover_art, UserView, UserYearView

urlpatterns = [
    path("albums/search/", AlbumSearchView.as_view(), name="album-search"),
    path("albums/cover/<str:mbid>/", get_cover_art, name="album-cover"),
    path("users/<str:username>/", UserView.as_view(), name="user-view"),
    path("users/<str:username>/<int:year>/", UserYearView.as_view(), name="user-year-view"),
]