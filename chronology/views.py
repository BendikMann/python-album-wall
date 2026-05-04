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
        selected_mbid = request.POST.get("selected_mbid", "").strip()
        selected_title = request.POST.get("selected_title", "").strip()
        query = request.POST.get("q", "").strip()

        redirect_params = {
            "q": query,
            "selected_mbid": selected_mbid,
            "selected_title": selected_title,
        }

        try:
            release_id = UUID(selected_mbid)
            favorite_album = FavoriteAlbum.objects.create(
                author=request.user,
                release=release_id,
                release_title=selected_title,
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
        selected_mbid = self.request.GET.get("selected_mbid", "").strip()
        selected_title = self.request.GET.get("selected_title", "").strip()

        context.update(
            {
                "query": query,
                "selected_mbid": selected_mbid,
                "selected_title": selected_title,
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
