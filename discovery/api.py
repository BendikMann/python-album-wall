from django.http import Http404, JsonResponse
from django.utils.cache import patch_cache_control
from django.views.decorators.http import require_GET

from chronology.views import get_wall_owner
from discovery import loader
from discovery.neighbors import neighbors_as_json


@require_GET
def neighbors(request, username):
    try:
        owner = get_wall_owner(username)
    except Http404:
        return JsonResponse({"error": "There is no wall with this name."}, status=404)
    if loader.missing_groups():
        loader.start()
    response = JsonResponse(neighbors_as_json(owner, request.user))
    patch_cache_control(response, private=True, no_cache=True)
    return response
