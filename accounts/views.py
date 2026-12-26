from django.contrib.auth import login
from django.contrib.auth.mixins import LoginRequiredMixin
from django.contrib.auth.models import User
from django.contrib.auth.views import RedirectURLMixin
from django.shortcuts import redirect
from django.urls import reverse_lazy
from django.views.generic import CreateView, TemplateView, UpdateView

from accounts.forms import ChooseUsernameForm, EmailUserCreationForm
from accounts.usernames import needs_username
from chronology.favorites import get_history_context, get_wall_context


class SignUpView(CreateView):
    form_class = EmailUserCreationForm
    success_url = reverse_lazy("my-wall")
    template_name = "registration/signup.html"

    def form_valid(self, form):
        response = super().form_valid(form)
        login(self.request, self.object, backend="django.contrib.auth.backends.ModelBackend")
        return response


class ChooseUsernameView(LoginRequiredMixin, RedirectURLMixin, UpdateView):
    form_class = ChooseUsernameForm
    next_page = "profile"
    template_name = "registration/choose_username.html"

    def dispatch(self, request, *args, **kwargs):
        if request.user.is_authenticated and not needs_username(request.user):
            return redirect("profile")
        return super().dispatch(request, *args, **kwargs)

    def get_object(self, queryset=None):
        # Not request.user: a rejected username would then show up in the page header.
        return User.objects.get(pk=self.request.user.pk)


class ProfileView(LoginRequiredMixin, TemplateView):
    template_name = "registration/profile.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context.update(get_wall_context(self.request.user))
        return context


class FavoriteHistoryView(LoginRequiredMixin, TemplateView):
    template_name = "registration/favorite_history.html"

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context.update(get_history_context(self.request.user, self.kwargs["year"]))
        return context
