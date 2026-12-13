from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch, MagicMock
from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from apps.intelligence.services.recommendation_adherence import catalog, aggregate
from apps.intelligence.services.recommendation_adherence import daily
from apps.intelligence.views_adherence import RecommendationAdherenceView


class CatalogTests(SimpleTestCase):
    def test_missing_and_inconsistent_persisted_pathway_fails_before_generation(self):
        for profile in ({"gender": "male", "pathway": "female"}, {"gender": "male", "pathway": None}, {"gender": "female", "pathway": "female"}):
            client = MagicMock()
            client.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [profile]
            with patch("apps.intelligence.services.recommendation_adherence.get_supabase_client", return_value=client), patch("apps.intelligence.services.recommendation_adherence.LifestyleContextBuilder.build_context") as context:
                with self.assertRaises(ValueError):
                    daily("alice", "male_hypogonadism", "2026-10-15", "jwt")
                context.assert_not_called()

    def fixture(self, pathway="female_pcos", user="alice"):
        return {"user_id": user, "pathway": pathway, "context_version": "v1", "safety_status": "MODIFY", "safety_notices": ["Avoid peanuts"],
                "nutrition": {"meal_concepts": [{"title": "Safe meal", "meal_type": "breakfast"}]},
                "fitness": {"weekly_schedule": [{"focus": "Walk", "day_name": "Thursday", "duration_mins": 20}]},
                "lifestyle": {"recommended_habits": [{"title": "Sleep routine", "category": "sleep"}]}}

    def test_stable_ids_independent_of_timestamps_or_legacy_statuses(self):
        for pathway in ("female_pcos", "male_hypogonadism"):
            p = self.fixture(pathway)
            one = catalog(p, "alice")
            p.update(generated_at="new date", item_statuses={"a": "COMPLETED"})
            self.assertEqual(one, catalog(p, "alice"))
            self.assertEqual(one[1][1]["weekday"], 3)
            p["context_version"] = "v2"
            self.assertNotEqual(one[0], catalog(p, "alice")[0])
            self.assertNotEqual(one[1][0]["id"], catalog(self.fixture(pathway, "bob"), "bob")[1][0]["id"])

    def test_safety_or_content_change_versions_snapshot(self):
        p = self.fixture()
        version, _ = catalog(p, "alice")
        for changed in ("safety_status", "safety_notices"):
            other = deepcopy(p)
            other[changed] = "BLOCK" if changed == "safety_status" else ["New contraindication"]
            self.assertNotEqual(version, catalog(other, "alice")[0])
        with self.assertRaises(ValueError):
            catalog(p, "bob")

    def test_aggregation_never_counts_planned_or_partial_as_completed(self):
        items = [{"id": str(n)} for n in range(5)]
        records = [{"item_id": str(n), "status": s} for n, s in enumerate(["completed", "partially_completed", "skipped", "deleted"])]
        self.assertEqual(aggregate(items, records), {"total": 5, "completed": 1, "partially_completed": 1, "skipped": 1, "pending": 2, "completion_percent": 20})
        self.assertEqual(aggregate([], [])["completion_percent"], 0)


class AdherenceAPITests(SimpleTestCase):
    def request(self, method, data=None, auth=True):
        request = getattr(APIRequestFactory(), method)("/", data or {}, format="json", HTTP_AUTHORIZATION="Bearer synthetic-jwt")
        if auth:
            force_authenticate(request, user=SimpleNamespace(id="alice", is_authenticated=True))
        return RecommendationAdherenceView.as_view()(request)

    def test_authentication_required(self):
        for method in ("get", "post", "delete"):
            with patch("apps.authentication.supabase_auth.SupabaseAuthentication.authenticate", return_value=None):
                self.assertIn(self.request(method, auth=False).status_code, (401,403))

    def test_invalid_write_never_touches_storage(self):
        with patch("apps.intelligence.views_adherence.get_supabase_client") as client:
            self.assertEqual(self.request("post", {"item_id": "invented"}).status_code, 400)
            client.assert_not_called()

    def test_both_pathways_and_errors(self):
        for pathway in ("female_pcos", "male_hypogonadism"):
            with patch("apps.intelligence.views_adherence.service.daily", return_value={"pathway": pathway}) as daily:
                response = self.request("get", {"module": pathway, "date": "2026-10-15"})
                self.assertEqual(response.data["pathway"], pathway)
                daily.assert_called_once_with("alice", pathway, "2026-10-15", "synthetic-jwt")
        with patch("apps.intelligence.views_adherence.service.daily", side_effect=ValueError()):
            self.assertEqual(self.request("get").status_code, 400)

    def test_atomic_rpc_uses_caller_token_and_maps_conflicts(self):
        data = {"item_id": "00000000-0000-4000-8000-000000000001", "mutation_id": "00000000-0000-4000-8000-000000000002", "scheduled_date": "2026-10-15", "expected_revision": 0, "status": "completed", "actual": {"duration_minutes": 12}}
        client = MagicMock()
        client.rpc.return_value.execute.return_value.data = {"revision": 1}
        with patch("apps.intelligence.views_adherence.get_supabase_client", return_value=client) as get:
            self.assertEqual(self.request("post", data).data, {"record": {"revision": 1}})
            get.assert_called_once_with("synthetic-jwt")
            self.assertNotIn("user_id", client.rpc.call_args.args[1])
            exc = RuntimeError("conflict")
            exc.code = "40001"
            client.rpc.return_value.execute.side_effect = exc
            self.assertEqual(self.request("post", data).status_code, 409)
