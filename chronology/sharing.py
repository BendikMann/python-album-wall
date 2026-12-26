"""What chats and social media show for a link to a wall, and the pages behind it."""
from django.http import FileResponse, Http404, HttpResponse, HttpResponseBadRequest
from django.utils.cache import patch_cache_control
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET
from django.views.generic import TemplateView

from chronology import previews
from chronology.favorites import get_stacks
from chronology.views import UserView, get_wall_owner


class TvView(UserView):
    """The wall for a TV or a live desktop: always on display, without controls."""

    extra_context = {"tv": True}


@require_GET
def preview(request, username):
    owner = get_wall_owner(username)
    stacks, _ = get_stacks(owner)
    file, is_current = previews.request_picture(owner, stacks, previews.local_address(request), timeout=8)
    if file:
        response = FileResponse(file.open("rb"), content_type="image/jpeg")
    else:
        response = HttpResponse(previews.collage(owner, stacks), content_type="image/jpeg")
    asked_for_this = is_current and request.GET.get("v") == previews.version(owner, stacks)
    patch_cache_control(response, public=True, max_age=60 * 60 * 24 * 30 if asked_for_this else 60)
    return response


@method_decorator(csrf_exempt, name="dispatch")
class PictureView(TemplateView):
    """Opened only by the browser that previews.py starts, which has the token for one picture."""

    template_name = "chronology/wall_picture.html"

    def dispatch(self, request, *args, **kwargs):
        self.owner = get_wall_owner(kwargs["username"])
        if not previews.is_expected(kwargs["token"], self.owner):
            raise Http404
        return super().dispatch(request, *args, **kwargs)

    def get_context_data(self, **kwargs):
        return super().get_context_data(wall_owner=self.owner, **kwargs)

    def post(self, request, *args, **kwargs):
        try:
            previews.receive(kwargs["token"], request.body)
        except ValueError as error:
            return HttpResponseBadRequest(str(error))
        return HttpResponse(status=204)
