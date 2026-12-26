from django.urls import path

from discovery import api

urlpatterns = [
    path("api/walls/<str:username>/neighbors/", api.neighbors, name="neighbors-api"),
]
