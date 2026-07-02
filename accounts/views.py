from django.contrib.auth.mixins import LoginRequiredMixin
from django.contrib.auth.forms import UserCreationForm
from django.urls import reverse_lazy
from django.views.generic import CreateView, TemplateView

from chronology.models import FavoriteAlbum
from music_brainz_integration import get_release_information


class SignUpView(CreateView):
    form_class = UserCreationForm
    success_url = reverse_lazy("login")
    template_name = "registration/signup.html"


class ProfileView(LoginRequiredMixin, TemplateView):
    template_name = "registration/profile.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        favorites = FavoriteAlbum.objects.filter(author=self.request.user).order_by("-submission_date")

        latest_favorites_by_year = {}
        for favorite in favorites:
            release = get_release_information(favorite.release)

            if release.date.year not in latest_favorites_by_year:
                latest_favorites_by_year[release.date.year] = release

        l = list(latest_favorites_by_year.values())
        l.sort(key=lambda x: x.date)

        context["yearly_favorite_cards"] = l

        return context


class FavoriteHistoryView(LoginRequiredMixin, TemplateView):
    template_name = "registration/favorite_history.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        year = self.kwargs["year"]
        favorites = FavoriteAlbum.objects.filter(
            author=self.request.user,
        ).order_by("-submission_date")

        releases = [get_release_information(favorite.release) for favorite in favorites]

        for idx in range(len(releases)):
            releases[idx].__setattr__('submission_date', favorites[idx].submission_date)

        releases = [r for r in releases if r.date.year == year]

        context["year"] = year
        context["releases"] = releases
        return context

