from django.urls import path

from .views import AlbumSearchView, get_cover_art

urlpatterns = [
    path("albums/search/", AlbumSearchView.as_view(), name="album-search"),
    path("albums/cover/<str:mbid>/", get_cover_art, name="album-cover"),
]