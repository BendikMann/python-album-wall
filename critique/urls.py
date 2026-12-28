from django.urls import path

from critique import api, curator

urlpatterns = [
    path("api/walls/<str:username>/critique/", api.critique, name="critique-api"),
    path("api/walls/<str:username>/papers/", api.papers, name="papers-api"),
    path("api/walls/<str:username>/bin/", api.trash, name="bin-api"),
    path("api/papers/<int:paper_id>/", api.paper, name="paper-api"),
    path("curator/", curator.DeskView.as_view(), name="curator"),
    path("curator/<uuid:group>/<slug:critic>/", curator.OpinionView.as_view(), name="opinion"),
]
