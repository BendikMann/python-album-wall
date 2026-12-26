from uuid import UUID

from django.contrib.auth.mixins import LoginRequiredMixin
from django.contrib.auth.models import User
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.cache import patch_cache_control
from django.utils.decorators import method_decorator
from django.utils.http import urlencode
from django.views.decorators.cache import cache_page
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.generic import TemplateView
from musicbrainzngs import WebServiceError

import music_brainz_integration
from chronology import previews
from chronology.favorites import UndatedAlbumError, add_favorite, get_history_context, get_wall_context
from music_brainz_integration import search_album_titles


class HomeView(TemplateView):
    template_name = "chronology/home.html"


class AlbumSearchView(LoginRequiredMixin, TemplateView):
    template_name = "chronology/album_search.html"

    def post(self, request, *args, **kwargs):
        release_id = request.POST.get("release_id", "").strip()
        release_group_id = request.POST.get("release_group_id", "").strip()

        redirect_params = {
            "q": request.POST.get("q", "").strip(),
            "selected_mbid": release_id,
            "selected_title": request.POST.get("selected_title", "").strip(),
        }

        try:
            add_favorite(request.user, UUID(release_id), UUID(release_group_id))
            redirect_params["saved"] = "1"
        except UndatedAlbumError:
            redirect_params["save_error"] = "no-year"
        except ValueError:
            redirect_params["save_error"] = "1"

        return HttpResponseRedirect(
            f"{reverse('album-search')}?{urlencode(redirect_params)}"
        )

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        query = self.request.GET.get("q", "").strip()
        context.update(
            {
                "query": query,
                "selected_mbid": self.request.GET.get("selected_mbid", "").strip(),
                "selected_title": self.request.GET.get("selected_title", "").strip(),
                "saved": self.request.GET.get("saved", "") == "1",
                "save_error": self.request.GET.get("save_error", ""),
                "results": [],
                "error_message": "",
            }
        )

        if query:
            try:
                context["results"] = search_album_titles(query)
            except WebServiceError:
                context["error_message"] = "MusicBrainz search is temporarily unavailable."

        return context


# Cache for 24 hours
@cache_page(60 * 60 * 24)
def get_cover_art(request, mbid):
    coverid = request.GET.get("coverid", "front")
    size = request.GET.get("size", 500)

    content, content_type = music_brainz_integration.get_cover_art(mbid, coverid, size)
    response = HttpResponse(content, content_type=content_type)

    if content_type == "image/svg+xml":
        # The placeholder may be due to a temporary failure. Private responses are
        # skipped by cache_page, so only the browser keeps it, for five minutes.
        patch_cache_control(response, private=True, max_age=300)

    return response


def get_wall_owner(username):
    # Usernames with "@" are emails from older accounts, which have no public wall
    # until their owner picks a username.
    return get_object_or_404(User.objects.exclude(username__contains="@"), username=username)


# The wall saves its setting with a script, which reads the token from the cookie.
@method_decorator(ensure_csrf_cookie, name="dispatch")
class UserView(TemplateView):
    template_name = "chronology/wall.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        wall_owner = get_wall_owner(self.kwargs["username"])
        context["wall_owner"] = wall_owner
        context.update(get_wall_context(wall_owner))
        context["link"] = previews.link_details(self.request, wall_owner, context["stacks"])
        return context


class UserYearView(TemplateView):
    template_name = "chronology/favorite_history.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        wall_owner = get_wall_owner(self.kwargs["username"])
        context.update(get_history_context(wall_owner, self.kwargs["year"]))
        return context
