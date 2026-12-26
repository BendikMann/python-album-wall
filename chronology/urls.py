from django.urls import path

from . import api, crate, sharing
from .views import get_cover_art, my_wall, UserView, UserYearView

urlpatterns = [
    path("api/walls/<str:username>/", api.wall, name="wall-api"),
    path("api/wall/", api.own_wall, name="own-wall-api"),
    path("api/favorites/", api.favorites, name="favorites-api"),
    path("api/favorites/<int:favorite_id>/", api.favorite, name="favorite-api"),
    path("api/records/", crate.records, name="records-api"),
    path("albums/records/<uuid:release>/back/", crate.back, name="record-back"),
    path("albums/art/<uuid:release>/<str:face>/", api.album_art, name="album-art"),
    path("albums/search/", crate.CrateView.as_view(), name="album-search"),
    path("albums/cover/<str:mbid>/", get_cover_art, name="album-cover"),
    path("my-wall/", my_wall, name="my-wall"),
    path("users/<str:username>/", UserView.as_view(), name="user-view"),
    path("users/<str:username>/preview.jpg", sharing.preview, name="wall-preview"),
    path("users/<str:username>/picture/<str:token>/", sharing.PictureView.as_view(), name="wall-picture"),
    path("tv/<str:username>/", sharing.TvView.as_view(), name="wall-tv"),
    path("users/<str:username>/<int:year>/", UserYearView.as_view(), name="user-year-view"),
]