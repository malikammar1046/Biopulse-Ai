"""Synthetic Phase 3 integration. Guarded local targets; no clinical patient data."""
import importlib.util
import json
from pathlib import Path
from datetime import date, timedelta
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("fullstack", ROOT / "scripts/verify-local-fullstack.py")
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)  # verifies Docker project, workdir and local URL
request = local.request
BASE = local.BACKEND + "/api/v1/intelligence/recommendation-adherence/"
DB = local.SUPABASE + "/rest/v1/"
accounts = json.loads((ROOT / "scratch/local-test-accounts.json").read_text())
checks = []


def passed(message):
    checks.append(message)
    print("PASS:", message)


def body(item, day, revision=0, status="completed", actual=None):
    return {"item_id": item["id"], "scheduled_date": day, "mutation_id": str(uuid4()),
            "expected_revision": revision, "status": status, "actual": actual or {}}


def main():
    fixtures = {}
    for gender, module in [("female", "female_pcos"), ("male", "male_hypogonadism")]:
        a = accounts[gender]
        login = request(local.SUPABASE + "/auth/v1/token?grant_type=password", "POST", {"email": a["email"], "password": a["password"]})
        assert login["user"]["user_metadata"]["synthetic_local_fixture"] is True
        token = login["access_token"]
        a["access_token"] = token
        # Fixed historical Thursday: repeatable regardless of clock, no future writes.
        day = "2026-10-15"
        url = BASE + f"?module={module}&date={day}"
        d = request(url, token=token)
        assert d["user_id"] == a["id"] and d["pathway"] == module and d["disclaimer"]
        assert all(i["user_id"] == a["id"] and i["pathway"] == module for i in d["items"])
        assert d["items"] and {i["kind"] for i in d["items"]} == {"meal", "workout", "habit"}
        repeat = request(url, token=token)
        assert [i["id"] for i in d["items"]] == [i["id"] for i in repeat["items"]]
        passed(gender + " stable server catalog IDs, pathway and weekday scheduling")
        # Remove only these synthetic occurrence records through the public operation.
        for r in d["records"]:
            request(BASE, "DELETE", body({"id": r["item_id"]}, day, r["revision"]), token=token)
        d = request(url, token=token)
        assert d["progress"]["completed"] == 0 and d["progress"]["pending"] == d["progress"]["total"]
        meal = next(i for i in d["items"] if i["kind"] == "meal")
        workout = next(i for i in d["items"] if i["kind"] == "workout")
        habit = next(i for i in d["items"] if i["kind"] == "habit" and i["details"]["category"] == "Stress")
        sleep = next(i for i in d["items"] if i["kind"] == "habit" and i["details"]["category"] == "Sleep")
        rev = lambda item: next((r["revision"] for r in d["records"] if r["item_id"] == item["id"]), 0)
        m = body(meal, day, rev(meal), actual={"food_name": "Synthetic actual meal", "portion_description": "half bowl", "consumed_percent": 50, "calories": 230, "protein_g": 12})
        # Concurrent identical requests must return one record, one food log.
        with ThreadPoolExecutor(max_workers=2) as pool:
            one, two = list(pool.map(lambda _: request(BASE, "POST", m, token=token), range(2)))
        assert one["record"]["id"] == two["record"]["id"] and one["record"]["status"] == "partially_completed"
        mid = one["record"]["food_log_id"]
        food = request(DB + f"nutrition_food_logs?id=eq.{mid}", token=token)
        assert len(food) == 1 and food[0]["calories"] == 230 and food[0]["portion_description"] == "half bowl"
        passed(gender + " atomic meal save, actual nutrients, partial state, concurrent retry deduplication")
        m2 = body(meal, day, one["record"]["revision"], actual={"food_name": "Synthetic actual meal edited", "portion_description": "one bowl", "consumed_percent": 100, "calories": 400})
        edited = request(BASE, "POST", m2, token=token)["record"]
        assert edited["food_log_id"] == mid and edited["status"] == "completed"
        request(BASE, "POST", m, token=token, expected=(409,))
        passed(gender + " meal editing keeps canonical log; stale revisions rejected")
        bad = body(workout, day, rev(workout), actual={"duration_minutes": -1})
        request(BASE, "POST", bad, token=token, expected=(400,))
        assert not request(DB+f"recommendation_adherence?item_id=eq.{workout['id']}&scheduled_date=eq.{day}&status=neq.deleted",token=token)
        w = request(BASE, "POST", body(workout, day, rev(workout), actual={"duration_minutes": 3, "activity_name": "Synthetic short session"}), token=token)["record"]
        assert w["status"] == "partially_completed"
        fid = w["fitness_log_id"]
        assert request(DB + f"fitness_logs?id=eq.{fid}", token=token)[0]["duration_minutes"] == 3
        passed(gender + " workout actual duration, partial state and failed transaction rollback")
        h = request(BASE, "POST", body(habit, day, rev(habit), actual={"notes": "Synthetic breathing and relaxation practice", "duration_minutes": 5}), token=token)["record"]
        s = request(BASE, "POST", body(sleep, day, rev(sleep), actual={"notes": "Synthetic sleep routine followed", "sleep_hours": 7}), token=token)["record"]
        assert h["status"] == "completed" and s["actual"]["sleep_hours"] == 7
        progress = request(url, token=token)["progress"]
        assert progress["completed"] == 3 and progress["partially_completed"] == 1
        assert progress["total"] == sum(progress[s] for s in ["completed", "partially_completed", "skipped", "pending"])
        passed(gender + " persisted habit/sleep activity and accurate daily aggregation")
        # Direct diary edits invalidate revision; direct deletes remove completion.
        request(DB+f"fitness_logs?id=eq.{fid}","PATCH",{"duration_minutes":2},token=token)
        request(BASE,"POST",body(workout,day,w["revision"],actual={"duration_minutes":10}),token=token,expected=(409,))
        request(DB+f"fitness_logs?id=eq.{fid}","DELETE",token=token,expected=(200,204))
        assert not request(DB+f"recommendation_adherence?fitness_log_id=eq.{fid}",token=token)
        skipped = request(BASE,"POST",body(meal,day,edited["revision"],status="skipped"),token=token)["record"]
        assert skipped["status"] == "skipped" and not request(DB+f"nutrition_food_logs?id=eq.{mid}",token=token)
        deletion = body(habit,day,h["revision"])
        tombstone = request(BASE,"DELETE",deletion,token=token)["record"]
        assert tombstone["status"] == "deleted"
        assert request(BASE,"DELETE",deletion,token=token)["record"]["revision"] == tombstone["revision"]
        passed(gender + " diary edits/deletes reconcile adherence; skip removes logs; deletion retries safe")
        fixtures[gender] = (meal, day, token)
        wrong = "male_hypogonadism" if gender == "female" else "female_pcos"
        request(BASE+f"?module={wrong}&date={day}",token=token,expected=(400,))
        passed(gender + " mismatched profile/pathway request rejected")
    female_item, day, _ = fixtures["female"]
    male_token = fixtures["male"][2]
    request(BASE,"POST",body(female_item,day,status="skipped"),token=male_token,expected=(403,))
    assert request(DB+f"recommendation_plan_items?id=eq.{female_item['id']}",token=male_token) == []
    assert request(DB+f"recommendation_adherence?user_id=eq.{accounts['female']['id']}",token=male_token) == []
    request(BASE+"?module=female_pcos",expected=(401,403))
    passed("cross-account catalog, adherence reads/writes and unauthenticated API rejected")
    (ROOT/"scratch/local-test-accounts.json").write_text(json.dumps(accounts,indent=2))
    (ROOT/"scratch/local-adherence-results.json").write_text(json.dumps({"checks":checks,"target":local.SUPABASE},indent=2))
    print("Verified",len(checks),"local Phase 3 integration checks")


if __name__ == "__main__":
    main()
