from types import SimpleNamespace
from unittest.mock import patch
from django.test import SimpleTestCase
from apps.health.services.health_pdf_generator import assemble_user_health_pdf_data, HealthSummaryPDFGenerator


class Query:
    def __init__(self, name, tables, calls):
        self.name, self.tables, self.calls = name, tables, calls
        self.filters, self.single = [], False

    def select(self, projection):
        self.calls.append((self.name, 'select', projection))
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        self.calls.append((self.name, key, value))
        return self

    def in_(self, key, values):
        self.filters.append((key, set(values)))
        return self

    def order(self, *args, **kwargs): return self
    def limit(self, *args): return self
    def maybe_single(self):
        self.single = True
        return self

    def execute(self):
        rows = self.tables.get(self.name, [])
        for key, value in self.filters:
            rows = [row for row in rows if row.get(key) in value] if isinstance(value, set) else [row for row in rows if row.get(key) == value]
        return SimpleNamespace(data=(rows[0] if rows else None) if self.single else rows)


class MobilePhase2PdfTests(SimpleTestCase):
    def test_only_verified_owned_labs_and_matching_assessment_pathway_are_exported(self):
        calls = []
        tables = {
            'profiles': [{'id': 'alice', 'full_name': 'Synthetic Male', 'pathway': 'male_hypogonadism'}],
            'medical_reports': [
                {'id': 'verified', 'user_id': 'alice', 'status': 'verified', 'report_date': '2026-11-09'},
                {'id': 'draft', 'user_id': 'alice', 'status': 'needs_verification'},
                {'id': 'other-user', 'user_id': 'bob', 'status': 'verified'},
            ],
            'report_results': [
                {'id': 'good', 'report_id': 'verified', 'test_name': 'Total Testosterone', 'result_value': '410', 'user_verified': True},
                {'id': 'unverified', 'report_id': 'verified', 'test_name': 'Unverified', 'user_verified': False},
                {'id': 'draft-child', 'report_id': 'draft', 'test_name': 'Draft', 'user_verified': True},
                {'id': 'foreign-child', 'report_id': 'other-user', 'test_name': 'Foreign', 'user_verified': True},
            ],
        }
        client = SimpleNamespace(table=lambda name: Query(name, tables, calls), postgrest=SimpleNamespace(auth=lambda token: None))
        assessment = {'probability': 0.1, 'explanations': [
            {'feature_name': 'Unprovided', 'value': 10, 'is_provided': False},
            {'feature_name': 'Recorded', 'value': 0, 'is_provided': True},
        ]}
        with patch('apps.health.services.health_pdf_generator._get_db_client', return_value=client), patch('apps.intelligence.services.assessment_repository.assessment_repository.get_active_assessment', return_value=assessment) as active:
            data = assemble_user_health_pdf_data('alice', auth_token='synthetic-token')
        self.assertEqual([row['id'] for row in data['lab_results']], ['good'])
        self.assertEqual(data['lab_results'][0]['report_date'], '2026-11-09')
        self.assertEqual([item['feature_name'] for item in data['assessment']['explanations']], ['Recorded'])
        self.assertEqual(data['assessment']['explanations'][0]['value'], 0)
        self.assertEqual(active.call_args.kwargs['module'], 'male_hypogonadism')
        active.assert_called_once()
        projections = [call[2] for call in calls if call[:2] == ('report_results', 'select')]
        self.assertNotIn('report_date', projections[0])

    def test_user_text_does_not_become_pdf_markup(self):
        pdf = HealthSummaryPDFGenerator({'patient_name': 'Synthetic <img src="file:///missing"/> & User', 'pathway': 'male_hypogonadism', 'profile': {}, 'assessment': {}}).generate()
        self.assertTrue(pdf.startswith(b'%PDF-'))

    def test_pdf_labels_keep_unknown_ranges_distinct_from_normal(self):
        generator = HealthSummaryPDFGenerator({
            'lab_results': [{'test_name': 'FSH', 'result_numeric': 6.2, 'status': 'insufficient_info'}],
            'assessment': {'explanations': [{'feature_name': 'Recorded factor', 'value': 0, 'direction': 'lower'}]},
        })
        labs = next(item for item in generator._build_labs_section() if hasattr(item, '_cellvalues'))
        self.assertEqual(labs._cellvalues[1][3].getPlainText(), 'Not provided')
        self.assertEqual(labs._cellvalues[1][4].getPlainText(), 'Needs review')
        factors = next(item for item in generator._build_shap_factors_section() if hasattr(item, '_cellvalues'))
        self.assertEqual(factors._cellvalues[1][1].getPlainText(), '0')
        self.assertIn('Lowers Risk', factors._cellvalues[1][2].getPlainText())
