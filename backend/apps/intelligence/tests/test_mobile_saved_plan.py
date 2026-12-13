from types import SimpleNamespace
from unittest.mock import patch
from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from apps.intelligence.views_lifestyle import LifestyleAIPlanView


class MobileSavedPlanTests(SimpleTestCase):
    def request_saved(self, pathway, record):
        context = SimpleNamespace(demographics=SimpleNamespace(pathway=pathway), context_version="current")
        request = APIRequestFactory().get("/", {"module": pathway, "saved_only": "true"}, HTTP_AUTHORIZATION="Bearer test-jwt")
        force_authenticate(request, user=SimpleNamespace(id="alice", is_authenticated=True))
        with patch("apps.intelligence.views_lifestyle.LifestyleContextBuilder.build_context", return_value=context), patch("apps.intelligence.views_lifestyle.lifestyle_repository.get_active_recommendations", return_value=record) as repository, patch("apps.intelligence.views_lifestyle.AILifestylePlanner.generate_plan") as generate:
            response = LifestyleAIPlanView.as_view()(request)
            generate.assert_not_called()
            repository.assert_called_once_with(user_id="alice", module=pathway, auth_token="test-jwt")
            self.assertEqual(response.status_code, 200)
            return response.data

    def test_both_pathways_retrieve_current_saved_plan_without_generation(self):
        for pathway in ("female_pcos", "male_hypogonadism"):
            plan = {"pathway": pathway, "context_version": "current"}
            record = {"context_version": "current", "payload": {"ai_lifestyle_plan": plan}}
            self.assertEqual(self.request_saved(pathway, record), {"plan": plan})

    def test_missing_stale_and_wrong_pathway_plans_are_not_displayed(self):
        for record in (None, {"context_version": "old", "payload": {}}, {"context_version": "current", "payload": {"ai_lifestyle_plan": {"pathway": "female_pcos", "context_version": "current"}}}, {"context_version": "current", "payload": {"ai_lifestyle_plan": {"pathway": "male_hypogonadism", "context_version": "old"}}}):
            self.assertEqual(self.request_saved("male_hypogonadism", record), {"plan": None})

    def test_requires_authentication(self):
        request = APIRequestFactory().get("/", {"saved_only": "true"})
        response = LifestyleAIPlanView.as_view()(request)
        self.assertIn(response.status_code, (401, 403))
