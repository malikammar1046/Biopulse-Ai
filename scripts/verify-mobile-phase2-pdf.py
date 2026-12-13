"""Render synthetic local PDF acceptance artifacts using the current backend source."""
import importlib.util
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('localdev', ROOT / 'scripts/local-dev.py')
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)
os.environ.update(local.child_environment('backend'))
import sys
sys.path.insert(0, str(ROOT / 'backend'))
import django
django.setup()
from apps.health.services.health_pdf_generator import generate_user_health_pdf
import pymupdf

accounts = json.loads((ROOT / 'scratch/local-test-accounts.json').read_text())
target = ROOT / 'scratch/phase2-acceptance'
target.mkdir(exist_ok=True)
for gender in ('female', 'male'):
    account = accounts[gender]
    assert account['email'].endswith('@example.invalid')
    if '--http' in sys.argv:
        import requests
        response = requests.post('http://127.0.0.1:54321/auth/v1/token?grant_type=password',
            headers={'apikey': os.environ['SUPABASE_ANON_KEY']},
            json={'email': account['email'], 'password': account['password']}, timeout=30)
        response.raise_for_status()
        session = response.json()
        assert session['user']['user_metadata']['synthetic_local_fixture'] is True
        response = requests.get('http://127.0.0.1:8000/api/v1/health/summary/pdf/',
            headers={'Authorization': 'Bearer ' + session['access_token'], 'Accept': 'application/pdf'}, timeout=90)
        response.raise_for_status()
        assert response.headers['Content-Type'] == 'application/pdf'
        assert response.headers['Cache-Control'] == 'no-store, private'
        content = response.content
    else:
        content, _ = generate_user_health_pdf(account['id'])
    (target / f'{gender}-summary.pdf').write_bytes(content)
    document = pymupdf.open(stream=content, filetype='pdf')
    text = '\n'.join(page.get_text() for page in document)
    assert ('Female Reproductive' if gender == 'female' else 'Male Hormonal') in text
    assert 'INSUFFICIENT_INFO' not in text
    for index, page in enumerate(document):
        page.get_pixmap().save(str(target / f'{gender}-page-{index + 1}.png'))
    print(f'PASS: {gender} current-source PDF, {len(document)} rendered pages')
