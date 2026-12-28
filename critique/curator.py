"""The pages where a curator writes what the house critics say. See documentation/critique.md."""
from django import forms
from django.contrib import messages
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import Http404
from django.shortcuts import redirect
from django.views.generic import FormView, TemplateView

from critique import curation
from critique.cast import CRITICS, REVIEWERS
from critique.models import Opinion
from critique.stationery import LENGTHS, TITLE, BadPaperError, read_text


class CuratorMixin(LoginRequiredMixin):
    def dispatch(self, request, *args, **kwargs):
        if request.user.is_authenticated and not request.user.has_perm("critique.curate"):
            raise Http404
        return super().dispatch(request, *args, **kwargs)


class DeskView(CuratorMixin, TemplateView):
    template_name = "critique/desk.html"

    def get_context_data(self, **kwargs):
        return super().get_context_data(**kwargs, **curation.get_desk())


class OpinionForm(forms.ModelForm):
    class Meta:
        model = Opinion
        fields = ["note", "headline", "review"]
        labels = {"note": "Sticky note", "headline": "Headline of the review", "review": "Review"}
        widgets = {
            "note": forms.Textarea(attrs={"rows": 4, "maxlength": LENGTHS["note"]}),
            "headline": forms.TextInput(attrs={"maxlength": TITLE}),
            "review": forms.Textarea(attrs={"rows": 14, "maxlength": LENGTHS["review"]}),
        }

    def _read(self, name, most):
        try:
            return read_text(self.cleaned_data[name], most)
        except BadPaperError as error:
            raise forms.ValidationError(str(error)) from error

    def clean_note(self):
        return self._read("note", LENGTHS["note"])

    def clean_review(self):
        return self._read("review", LENGTHS["review"])

    def clean(self):
        cleaned = super().clean()
        if self.errors:
            return cleaned
        if cleaned["headline"] and not cleaned["review"]:
            self.add_error("review", "There is a headline, but no review under it.")
        will_hang = self.instance.published_at or self.data.get("do") == "publish"
        if will_hang and self.data.get("do") != "withdraw" and not (cleaned["note"] or cleaned["review"]):
            self.add_error(None, "Write a note, a review or both before it goes on the walls.")
        return cleaned


class OpinionView(CuratorMixin, FormView):
    template_name = "critique/opinion.html"
    form_class = OpinionForm

    def setup(self, request, *args, **kwargs):
        super().setup(request, *args, **kwargs)
        self.opinion = self.candidate = None

    def _load(self):
        group, key = self.kwargs["group"], self.kwargs["critic"]
        if key not in REVIEWERS:
            raise Http404
        self.candidate = next(iter(curation.get_candidates([group])), None)
        self.opinion = Opinion.objects.filter(critic=key, release_group=group).first()
        # What was already written stays within reach when an album becomes less popular.
        if self.candidate is None or not (self.candidate.is_ready or self.opinion):
            raise Http404
        self.opinion = self.opinion or Opinion(critic=key, release_group=group)

    def get(self, request, *args, **kwargs):
        self._load()
        return super().get(request, *args, **kwargs)

    def post(self, request, *args, **kwargs):
        self._load()
        if request.POST.get("do") == "delete":
            if self.opinion.pk and not self.opinion.published_at:
                self.opinion.delete()
                messages.success(request, "The draft is gone.")
            return redirect("curator")
        return super().post(request, *args, **kwargs)

    def get_form_kwargs(self):
        return {**super().get_form_kwargs(), "instance": self.opinion, "label_suffix": ""}

    def form_valid(self, form):
        opinion, do = form.save(commit=False), self.request.POST.get("do")
        opinion.written_by = self.request.user
        critic = CRITICS[opinion.critic].name
        if do == "publish":
            curation.publish(opinion)
            message = f"{critic} has spoken. Walls with this album show it the next time someone opens them."
        elif do == "withdraw":
            curation.withdraw(opinion)
            message = f"{critic} took it back. It is a draft again."
        else:
            curation.save(opinion)
            message = "Saved, and changed on the walls." if opinion.published_at else "Saved as a draft."
        messages.success(self.request, message)
        return redirect("opinion", opinion.release_group, opinion.critic)

    def get_context_data(self, **kwargs):
        key = self.opinion.critic
        written = dict(Opinion.objects.filter(release_group=self.opinion.release_group).values_list("critic", "published_at"))
        others = [
            {"key": other, "critic": critic, "is_ready": self.candidate.is_ready or other in written,
             "state": "" if other not in written else "on the walls" if written[other] else "draft"}
            for other, critic, _ in self.candidate.critics() if other != key
        ]
        return super().get_context_data(
            **kwargs, opinion=self.opinion, candidate=self.candidate, critic=CRITICS[key], others=others,
            brief=curation.write_brief(self.candidate, CRITICS[key]),
            hanging=self.opinion.papers.filter(binned_at=None).values("wall").distinct().count() if self.opinion.pk else 0,
        )
