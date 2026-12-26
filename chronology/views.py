from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.http import HttpResponse
from django.shortcuts import get_object_or_404, redirect
from django.utils.cache import patch_cache_control
from django.utils.decorators import method_decorator
from django.views.decorators.cache import cache_page
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.generic import TemplateView

import music_brainz_integration
from chronology import previews
from chronology.favorites import get_history_context, get_wall_context
from chronology.rooms import get_room


class HomeView(TemplateView):
    template_name = "chronology/home.html"

    def get(self, request, *args, **kwargs):
        if request.user.is_authenticated:
            return redirect("my-wall")
        return super().get(request, *args, **kwargs)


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


@login_required
def my_wall(request):
    """Where people arrive when they log in."""
    return redirect("user-view", request.user.username)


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
        context["room"] = get_room(wall_owner)
        return context
