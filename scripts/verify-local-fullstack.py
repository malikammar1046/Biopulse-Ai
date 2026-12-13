"""Real HTTP smoke tests. Fails closed before writes unless all targets are local.

Creates only explicitly marked synthetic users/records and retains them locally.
No credentials are printed. Private account details go to ignored scratch storage.
"""
import importlib.util
import json
from pathlib import Path
import secrets
import sys
import time
import urllib.request
import urllib.error
from urllib.parse import urlparse
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("configure_local", ROOT / "scripts/configure-local.py")
configure = importlib.util.module_from_spec(spec)
spec.loader.exec_module(configure)
status = configure.checked_local_status()
SUPABASE = status["API_URL"]
BACKEND = "http://127.0.0.1:8000"
results = []

def request(url, method="GET", data=None, token=None, admin=False, raw=None, content_type="application/json", expected=(200,)):
    parsed = urlparse(url)
    assert parsed.hostname == "127.0.0.1" and parsed.port in (54321,8000,5173,8081), "Non-local request blocked"
    headers = {"Content-Type": content_type}
    if "/storage/v1/object/" in parsed.path and method == "POST":
        headers["x-upsert"] = "true"
    if parsed.port == 54321:
        headers["apikey"] = status["ANON_KEY"]
        headers["Authorization"] = "Bearer " + (status["SERVICE_ROLE_KEY"] if admin else token or status["ANON_KEY"])
        headers["Prefer"] = "return=representation"
    elif token:
        headers["Authorization"] = "Bearer " + token
    body = raw if raw is not None else json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            code = response.status
            raw_body = response.read()
    except urllib.error.HTTPError as exc:
        code, raw_body = exc.code, exc.read()
    if code not in expected:
        # Body may contain tokens on auth errors, so never echo it automatically.
        raise AssertionError(f"{method} {parsed.path} returned {code}; expected {expected}")
    try:
        return json.loads(raw_body)
    except (ValueError, UnicodeDecodeError):
        return raw_body

def passed(name):
    results.append(name)
    print("PASS:", name, flush=True)

def main():
    deadline = time.monotonic() + 180
    while True:
        try:
            target = request(BACKEND + "/__local__/environment/")
            break
        except (urllib.error.URLError, TimeoutError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(1)
    assert target == {"local_only": True,"supabase_url": SUPABASE,"sqlite_fallback": False,"llm_provider":"offline","django_database":"scratch/local-django.sqlite3"}
    passed("Django explicitly targets local Supabase with fallback and external AI disabled")
    private = ROOT / "scratch/local-test-accounts.json"
    assert configure.subprocess.run(["git","check-ignore","-q",str(private)],cwd=ROOT).returncode == 0
    accounts = json.loads(private.read_text()) if private.exists() else {}
    for gender, module in [("female","female_pcos"),("male","male_hypogonadism")]:
        account = accounts.get(gender)
        if not account:
            account = {"email":f"pmosense.synthetic.{gender}@example.invalid","password":secrets.token_urlsafe(24)}
            user = request(SUPABASE + "/auth/v1/admin/users", "POST", {**account,"email_confirm":True,"user_metadata":{"full_name":f"Synthetic {gender.title()} Tester","gender":gender,"pathway":gender,"synthetic_local_fixture":True}}, admin=True, expected=(200,201))
            account["id"] = user["id"]
            accounts[gender] = account
            private.write_text(json.dumps(accounts,indent=2))
        session = request(SUPABASE + "/auth/v1/token?grant_type=password", "POST", {"email":account["email"],"password":account["password"]})
        token = session["access_token"]
        account["access_token"] = token
        assert session["user"]["id"] == account["id"]
        assert session["user"]["user_metadata"].get("synthetic_local_fixture") is True
        private.write_text(json.dumps(accounts,indent=2))
        passed(gender + " real Supabase password authentication")
        uid = account["id"]
        profile = request(SUPABASE+f"/rest/v1/profiles?id=eq.{uid}&select=*", token=token)
        assert len(profile)==1 and profile[0]["gender"]==gender
        passed(gender + " signup trigger created the matching profile")
        patch = {"date_of_birth":"1995-01-01","height_cm":165 if gender=="female" else 178,"weight_kg":70 if gender=="female" else 85,"is_onboarded":True,"activity_level":"low","regular_exercise":False,"food_allergies":["peanut"],"dietary_preference":"balanced"}
        request(SUPABASE+f"/rest/v1/profiles?id=eq.{uid}","PATCH",patch,token=token)
        # Connectivity fixtures are explicitly synthetic, never represented as real model predictions.
        request(SUPABASE+"/rest/v1/rpc/save_screening_assessment","POST",{
            "p_user_id":uid,"p_module":module,"p_assessment_level":"tier_1","p_tiers_included":[1],
            "p_model_name":"synthetic-connectivity-fixture","p_model_version":"local-only", "p_probability":0.2,"p_probability_percent":20,"p_threshold":0.5,
            "p_risk_category":"lower","p_risk_label":"Synthetic test fixture","p_summary_text":"Not a clinical prediction",
            "p_input_availability":{},"p_input_features":{},"p_explanations":[],"p_limitations":["Synthetic local test only"],"p_next_available_tier":2,"p_disclaimer":"Synthetic local connectivity fixture; not clinical advice"
        },admin=True)
        rec = request(BACKEND+f"/api/v1/intelligence/lifestyle-recommendations/?module={module}&refresh=true",token=token)
        assert rec["user_id"]==uid and rec["pathway"]==module and rec["has_assessment"]
        assert rec["nutrition"]["daily_targets"]["daily_calories_kcal"] is not None, "Profile biometrics were not loaded"
        assert rec["fitness"]["weekly_schedule"] and rec["lifestyle"]["recommended_habits"]
        assert rec["disclaimer"] and isinstance(rec["safety_notices"],list)
        assert "peanut" in rec["freshness_inputs"]["allergens"]
        ingredients = " ".join(" ".join(m["key_ingredients"]) for m in rec["nutrition"]["meal_concepts"]).lower()
        assert "peanut" not in ingredients
        if gender=="male":
            assert "pcos" not in json.dumps(rec["fitness"]).lower()
        passed(gender + " authenticated pathway, biomarkers, safety, nutrition, fitness and lifestyle recommendations")
        saved = request(SUPABASE+f"/rest/v1/lifestyle_recommendations?user_id=eq.{uid}&module=eq.{module}&is_active=eq.true&select=id,payload_json",token=token)
        assert saved and saved[0]["payload_json"]["pathway"]==module
        passed(gender + " recommendation persisted in local PostgreSQL")
        assert request(BACKEND+f"/api/v1/intelligence/lifestyle-ai-plan/?module={module}&saved_only=true",token=token)=={"plan":None}
        passed(gender + " saved-plan read does not generate AI content")
        food = request(BACKEND+"/api/v1/health/nutrition/food-logs/","POST",{"meal_type":"breakfast","food_name":"Synthetic connectivity meal","calories":300,"protein_g":20,"carbs_g":35,"fat_g":10,"notes":"synthetic_local_fixture"},token=token,expected=(201,))
        assert request(SUPABASE+f"/rest/v1/nutrition_food_logs?id=eq.{food['id']}&select=id",token=token)
        passed(gender + " Django nutrition logging persisted to local Supabase")
        fitness = request(SUPABASE+"/rest/v1/fitness_logs","POST",{"user_id":uid,"activity_type":"walking","activity_name":"Synthetic connectivity walk","duration_minutes":15,"occurred_at":datetime.now(timezone.utc).date().isoformat(),"notes":"synthetic_local_fixture"},token=token,expected=(200,201))
        assert fitness[0]["duration_minutes"]==15
        passed(gender + " mobile-style fitness logging persisted locally")
        path=uid+"/synthetic-connectivity.png"
        import base64
        png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")
        request(SUPABASE+"/storage/v1/object/profile-avatars/"+path,"POST",token=token,raw=png,content_type="image/png",expected=(200,201))
        assert request(SUPABASE+"/storage/v1/object/public/profile-avatars/"+path,token=token,content_type="image/png")==png
        passed(gender + " local avatar Storage upload/download")
        request(SUPABASE+"/storage/v1/object/medical-reports/"+path,"POST",token=token,raw=png,content_type="image/png",expected=(200,201))
        assert request(SUPABASE+"/storage/v1/object/authenticated/medical-reports/"+path,token=token,content_type="image/png")==png
        passed(gender + " private local report Storage upload/download")
    female, male = accounts["female"],accounts["male"]
    assert request(SUPABASE+f"/rest/v1/profiles?id=eq.{female['id']}&select=id",token=male["access_token"])==[]
    assert request(SUPABASE+f"/rest/v1/lifestyle_recommendations?user_id=eq.{female['id']}&select=id",token=male["access_token"])==[]
    request(SUPABASE+"/rest/v1/fitness_logs","POST",{"user_id":female["id"],"activity_type":"walking","activity_name":"Forbidden synthetic write","duration_minutes":1},token=male["access_token"],expected=(401,403))
    passed("cross-account profile/recommendation reads and fitness writes denied")
    request(SUPABASE+"/storage/v1/object/authenticated/medical-reports/"+female["id"]+"/synthetic-connectivity.png", token=male["access_token"],expected=(400,403,404))
    passed("private report Storage denies another account")
    request(BACKEND+"/api/v1/intelligence/lifestyle-recommendations/",expected=(401,403))
    passed("Django recommendation endpoint rejects unauthenticated requests")
    (ROOT/"scratch/local-fullstack-results.json").write_text(json.dumps({"passed":results,"target":SUPABASE},indent=2))
    print("Verified",len(results),"real local HTTP checks. Account credentials remain in ignored scratch storage.")

if __name__=="__main__":
    main()
