import io

from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import HttpResponseRedirect, HttpResponse
from django.urls import reverse
from django.utils.http import urlencode
from django.views.decorators.cache import cache_page
from django.views.generic import TemplateView
from musicbrainzngs.musicbrainz import ResponseError
from uuid import UUID

import music_brainz_integration
from chronology.models import FavoriteAlbum
from music_brainz_integration import search_album_titles


class AlbumSearchView(LoginRequiredMixin, TemplateView):
    template_name = "chronology/album_search.html"

    def post(self, request, *args, **kwargs):
        context = self.get_context_data(**kwargs)

        query = self.request.POST.get("q", "").strip()
        release_id = self.request.POST.get("release_id", "").strip()
        release_group_id = self.request.POST.get("release_group_id", "").strip()

        redirect_params = {
            "q": query,
            "selected_mbid": release_id,
            "selected_release_group_id": release_group_id,
        }

        try:
            release_id = UUID(release_id)
            favorite_album = FavoriteAlbum.objects.create(
                author=request.user,
                release=release_id,
                release_group=release_group_id,
            )

            redirect_params["saved"] = "1"
        except ValueError:
            redirect_params["save_error"] = "1"

        return HttpResponseRedirect(
            f"{reverse('album-search')}?{urlencode(redirect_params)}"
        )

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        query = self.request.GET.get("q", "").strip()
        selected_release_id = self.request.GET.get("selected_mbid", "").strip()
        selected_release_group_id = self.request.GET.get("release_group_id", ""),
        context.update(
            {
                "query": query,
                "selected_mbid": selected_release_id,
                "selected_release_group_id": selected_release_group_id,
                "saved": self.request.GET.get("saved", "") == "1",
                "save_error": self.request.GET.get("save_error", "") == "1",
                "results": [],
                "error_message": "",
            }
        )

        if query:
            try:
                context["results"] = search_album_titles(query)
            except ResponseError:
                context["error_message"] = "MusicBrainz search is temporarily unavailable."

        return context

# Cache for 24 hours
@cache_page(60 * 60 * 24)
def get_cover_art(context, mbid):

    album_id = mbid
    coverid = context.GET.get("coverid", 'front')
    size = context.GET.get("size", 500)

    response = music_brainz_integration.get_cover_art(album_id, coverid, size)

    return HttpResponse(response, content_type='image/jpeg')

    pass
