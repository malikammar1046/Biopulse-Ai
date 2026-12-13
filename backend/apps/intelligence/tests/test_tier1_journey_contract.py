"""
backend/apps/intelligence/tests/test_tier1_journey_contract.py

Integration regression test verifying that the Tier 1 request contracts
emitted by the BioPulse mobile app (assessmentService.ts) execute cleanly
against Tier1AssessmentView and MaleTier1AssessmentView, returning authoritative
predictions, SHAP explanations, and calibrated screening thresholds without fallbacks.
"""

import uuid
from unittest.mock import patch, MagicMock
from django.test import TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.authentication.supabase_auth import SupabaseUser
from apps.intelligence.services.pcos_ml_service import pcos_ml_service, TIER1_SCREENING_THRESHOLD
from apps.intelligence.services.male_ml_service import male_ml_service, MALE_TIER1_SCREENING_THRESHOLD
from apps.intelligence.services.assessment_repository import init_sqlite_store
from apps.intelligence.views import Tier1AssessmentView, MaleTier1AssessmentView


@override_settings(BIOPULSE_ASSESSMENT_MAINTENANCE=False, ALLOW_LOCAL_SQLITE_FALLBACK=True)
class Tier1JourneyContractTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        pcos_ml_service.load()
        male_ml_service.load()

    def setUp(self):
        init_sqlite_store()
        self.factory = APIRequestFactory()

        self.female_user_id = str(uuid.uuid4())
        self.male_user_id = str(uuid.uuid4())

        self.female_user = SupabaseUser(
            id=self.female_user_id,
            email="female_patient@example.com",
            role="authenticated",
            raw_token="fake-jwt-token-female",
        )
        self.male_user = SupabaseUser(
            id=self.male_user_id,
            email="male_patient@example.com",
            role="authenticated",
            raw_token="fake-jwt-token-male",
        )

        # Mock external Supabase health service and clients for fast, hermetic test runs
        self.fetch_patcher = patch("apps.intelligence.services.intelligence_orchestrator.health_service.fetch_all")
        self.mock_fetch_all = self.fetch_patcher.start()
        mock_hd = MagicMock()
        mock_hd.profile = None
        mock_hd.cycle_records = []
        mock_hd.symptom_records = []
        mock_hd.food_logs = []
        mock_hd.water_logs = []
        mock_hd.fitness_logs = []
        mock_hd.medications = []
        mock_hd.medication_logs = []
        mock_hd.medical_reports = []
        self.mock_fetch_all.return_value = mock_hd

        self.sb_patcher1 = patch("apps.intelligence.services.clinical_state_repository.get_supabase_client", return_value=None)
        self.sb_patcher2 = patch("apps.intelligence.services.assessment_repository.get_supabase_client", return_value=None)
        self.sb_patcher3 = patch("apps.intelligence.services.observation_repository.get_supabase_client", return_value=None)
        self.sb_patcher1.start()
        self.sb_patcher2.start()
        self.sb_patcher3.start()

    def tearDown(self):
        self.fetch_patcher.stop()
        self.sb_patcher1.stop()
        self.sb_patcher2.stop()
        self.sb_patcher3.stop()

    def test_female_tier1_journey_success(self):
        """
        Verify that a female Tier 1 payload generated from the mobile questionnaire
        (including date_of_birth) is accepted by Tier1AssessmentView and returns
        HTTP 200 with calibrated threshold 0.25 and TreeSHAP factors.
        """
        view = Tier1AssessmentView.as_view()
        payload = {
            "date_of_birth": "2000-05-14",
            "age": 26,
            "weight_kg": 68.0,
            "height_cm": 162.0,
            "bmi": 25.9,
            "cycle_regularity": "irregular",
            "cycle_length_days": 42,
            "period_duration_days": 6,
            "hirsutism_score": 14,
            "acne_severity": "moderate",
            "hair_thinning": "yes",
            "weight_gain": "yes",
            "skin_darkening": "yes",
            "fast_food_frequency": 3,
            "exercise_frequency": 1,
        }

        request = self.factory.post("/api/v1/intelligence/assessment/tier1/", payload, format="json")
        force_authenticate(request, user=self.female_user)

        response = view(request)
        self.assertEqual(response.status_code, 200, f"Expected 200, got {response.status_code}: {response.data}")
        data = response.data

        self.assertEqual(data.get("module"), "female_pcos")
        self.assertEqual(data.get("assessment_level"), "tier_1")
        self.assertIn(data.get("risk_category"), ["lower", "intermediate", "higher"])
        self.assertIsInstance(data.get("probability"), float)
        self.assertAlmostEqual(data.get("threshold"), TIER1_SCREENING_THRESHOLD, places=2)
        self.assertEqual(data.get("threshold"), 0.25)

        # Confirm TreeSHAP explanations are included
        explanations = data.get("explanations", [])
        self.assertGreater(len(explanations), 0, "SHAP explanations must be returned for Tier 1")
        first_exp = explanations[0]
        self.assertIn("feature_name", first_exp)
        self.assertIn("shap_value", first_exp)

    def test_male_tier1_journey_success(self):
        """
        Verify that a male Tier 1 payload generated from the mobile questionnaire
        (including high_blood_pressure and diabetes) is accepted by MaleTier1AssessmentView
        and returns HTTP 200 with calibrated threshold 0.1808 and LinearSHAP factors.
        """
        view = MaleTier1AssessmentView.as_view()
        payload = {
            "age": 35,
            "weight_kg": 85.0,
            "height_cm": 178.0,
            "bmi": 26.8,
            "waist_circumference_cm": 96.0,
            "libido_loss": "yes",
            "erectile_dysfunction": "yes",
            "fatigue": "yes",
            "muscle_loss": "no",
            "mood_changes": "yes",
            "high_blood_pressure": 0,
            "diabetes": 0,
            "fast_food": 0,
            "exercise_frequency": "1_2_weekly",
        }

        request = self.factory.post("/api/v1/intelligence/assessment/male/tier1/", payload, format="json")
        force_authenticate(request, user=self.male_user)

        response = view(request)
        self.assertEqual(response.status_code, 200, f"Expected 200, got {response.status_code}: {response.data}")
        data = response.data

        self.assertEqual(data.get("module"), "male_hypogonadism")
        self.assertEqual(data.get("assessment_level"), "tier_1")
        self.assertIn(data.get("risk_category"), ["lower", "intermediate", "higher"])
        self.assertIsInstance(data.get("probability"), float)
        self.assertAlmostEqual(data.get("threshold"), MALE_TIER1_SCREENING_THRESHOLD, places=4)
        self.assertEqual(data.get("threshold"), 0.1808)

        # Confirm LinearSHAP explanations are included
        explanations = data.get("explanations", [])
        self.assertGreater(len(explanations), 0, "SHAP explanations must be returned for Male Tier 1")
        first_exp = explanations[0]
        self.assertIn("feature_name", first_exp)
        self.assertIn("shap_value", first_exp)

    def test_male_tier1_age_eligibility_enforcement(self):
        """
        Verify that Male Tier 1 rejects an age outside the calibrated 19-60 range
        with HTTP 400 and an ineligible notice.
        """
        view = MaleTier1AssessmentView.as_view()
        # Test age 65 (over 60)
        payload = {
            "age": 65,
            "weight_kg": 85.0,
            "height_cm": 178.0,
            "bmi": 26.8,
            "libido_loss": "yes",
            "erectile_dysfunction": "yes",
        }

        request = self.factory.post("/api/v1/intelligence/assessment/male/tier1/", payload, format="json")
        force_authenticate(request, user=self.male_user)

        response = view(request)
        self.assertEqual(response.status_code, 400, "Male age > 60 must be rejected with HTTP 400")
        self.assertEqual(response.data.get("reason"), "age_over_60")

    def test_male_mobile_adam_answers_map_to_ml_features(self):
        """
        Verify that mobile-style adam_answers (q1..q10), low_energy_flag,
        decreased_libido_flag, and sleep_hours map directly into male raw ML inputs.
        """
        from apps.intelligence.services.intelligence_orchestrator import extract_male_patient_raw_inputs

        mobile_payload = {
            "age": 38,
            "height_cm": 176.0,
            "weight_kg": 86.0,
            "waist_cm": 98.0,
            "high_blood_pressure": 0,
            "diabetes": 0,
            "sleep_hours": 5.5,
            "low_energy_flag": 1,
            "decreased_libido_flag": 1,
            "adam_answers": {
                "q1": True,
                "q2": True,
                "q5": True,
                "q6": True,
                "q9": True,
            },
        }
        raw = extract_male_patient_raw_inputs(None, mobile_payload)
        self.assertEqual(raw.get("low_interest"), 1)
        self.assertEqual(raw.get("low_energy"), 1)
        self.assertEqual(raw.get("low_mood"), 1)
        self.assertEqual(raw.get("sleep_trouble"), 1)
        self.assertEqual(raw.get("high_blood_pressure"), 0)
        self.assertEqual(raw.get("diabetes"), 0)
