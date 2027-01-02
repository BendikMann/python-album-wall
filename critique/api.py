"""Notes, reviews, letters and the bin. See documentation/critique.md."""
import json
from functools import wraps

from django.contrib.auth.models import User
from django.db import transaction
from django.http import Http404, JsonResponse
from django.utils.cache import patch_cache_control
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from accounts.usernames import needs_username
from chronology.views import get_wall_owner
from critique.papers import RefusedError, change, critique_as_json, paper_as_json, take_out, write
from critique.stationery import BadPaperError

MOST_BYTES = 100_000


def _error(message, status):
    return JsonResponse({"error": message}, status=status)


def _explained(view):
    @wraps(view)
    def explain(request, *args, **kwargs):
        try:
            response = view(request, *args, **kwargs)
        except Http404:
            return _error("There is no wall with this name.", 404)
        except BadPaperError as error:
            return _error(str(error), 400)
        except RefusedError as error:
            return _error(str(error), error.status)
        patch_cache_control(response, private=True, no_store=True)
        return response
    return explain


def _writer(request):
    """Everything is signed, so only people with a name can write."""
    if not request.user.is_authenticated:
        raise RefusedError("Critics sign their work. Log in first.", 401)
    if needs_username(request.user):
        raise RefusedError("Choose a username first. Critics sign their work.", 403)
    return User.objects.get(pk=request.user.pk)


def _body(request):
    if len(request.body) > MOST_BYTES:
        raise BadPaperError("That doesn't fit on any paper we have.")
    try:
        body = json.loads(request.body)
    except (ValueError, RecursionError):  # the second is for brackets nested thousands deep
        body = None
    if not isinstance(body, dict):
        raise BadPaperError("That can't be read.")
    return body


@require_GET
@_explained
def critique(request, username):
    return JsonResponse(critique_as_json(get_wall_owner(username), request.user))


@require_POST
@_explained
def papers(request, username):
    writer = _writer(request)
    paper, answers = write(writer, get_wall_owner(username), _body(request))
    return JsonResponse({
        "paper": paper_as_json(paper, writer), "answers": [paper_as_json(answer, writer) for answer in answers],
    }, status=201)


@require_http_methods(["PATCH"])
@_explained
def paper(request, paper_id):
    person = _writer(request)
    return JsonResponse(paper_as_json(change(paper_id, person, _body(request)), person))


@require_http_methods(["DELETE"])
@_explained
@transaction.atomic
def trash(request, username):
    return JsonResponse({"gone": take_out(get_wall_owner(username), _writer(request))})
