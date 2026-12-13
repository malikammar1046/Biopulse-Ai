"""Versioned tracking catalog, derived only from the safety-filtered rule engine.

No recommendation generation with an LLM, logging mirror, or clinical calculations.
"""
import hashlib
import json
import uuid
from datetime import date

from .lifestyle_context_builder import LifestyleContextBuilder
from .lifestyle_safety_rules import LifestyleSafetyEngine
from .lifestyle_recommendation_engine import LifestyleRecommendationEngine
from .lifestyle_repository import get_supabase_client

PATHWAYS = {"female_pcos", "male_hypogonadism"}


def catalog(payload, user_id):
    """Content-addressed snapshots; timestamps and legacy statuses never change IDs."""
    pathway = payload["pathway"]
    if pathway not in PATHWAYS or payload["user_id"] != user_id:
        raise ValueError("Recommendation ownership/pathway mismatch")
    entries = []
    for kind, values in (
        ("meal", payload["nutrition"]["meal_concepts"]),
        ("workout", payload["fitness"]["weekly_schedule"]),
        ("habit", payload["lifestyle"]["recommended_habits"]),
    ):
        for value in values:
            entries.append({"kind": kind, "details": value})
    # Include clinical context and safety: unchanged text from a different clinical
    # context must not reuse an earlier plan version.
    fingerprint = {"context": payload["context_version"], "pathway": pathway,
                   "items": entries, "safety": payload["safety_notices"],
                   "safety_status": payload["safety_status"]}
    version = hashlib.sha256(json.dumps(fingerprint, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    rows = []
    for index, entry in enumerate(entries):
        d = entry["details"]
        weekday = None
        if entry["kind"] == "workout":
            days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
            name = d["day_name"].strip().lower()
            if name not in days:
                raise ValueError("Workout schedule has no supported weekday")
            weekday = days.index(name)
        rows.append({"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"pmosense:adherence:v1:{user_id}:{pathway}:{version}:{index}")),
                     "user_id": user_id, "pathway": pathway, "plan_version": version,
                     "kind": entry["kind"], "weekday": weekday, "details": d,
                     "title": d.get("title") or d.get("focus"), "position": index})
    return version, rows


def aggregate(items, records):
    """One item/occurrence = one unit. Partial is separate, never counted complete."""
    by_item = {r["item_id"]: r for r in records}
    counts = {s: 0 for s in ("pending", "completed", "partially_completed", "skipped")}
    for item in items:
        record = by_item.get(item["id"])
        counts[record["status"] if record and record["status"] != "deleted" else "pending"] += 1
    return {**counts, "total": len(items),
            "completion_percent": round(100 * counts["completed"] / len(items)) if items else 0}


def daily(user_id, pathway, scheduled_date, token):
    if pathway not in PATHWAYS:
        raise ValueError("Explicit disease pathway is required")
    day = date.fromisoformat(scheduled_date)
    caller = get_supabase_client(token)
    if caller is None:
        raise RuntimeError("Recommendation tracking storage unavailable")
    profiles = caller.table("profiles").select("gender,pathway").eq("id", user_id).execute().data or []
    gender = str(profiles[0].get("gender", "")).lower() if profiles else ""
    profile_pathway = profiles[0].get("pathway") if profiles else None
    resolved_pathway = {"female": "female_pcos", "male": "male_hypogonadism", **{p: p for p in PATHWAYS}}.get(profile_pathway)
    if resolved_pathway != pathway or gender not in ("female", "male") or (gender == "male") != (pathway == "male_hypogonadism"):
        raise ValueError("Profile and requested pathway differ")
    context = LifestyleContextBuilder.build_context(user_id=user_id, module=pathway, auth_token=token)
    if context.demographics.pathway != pathway:
        raise ValueError("Profile and requested pathway differ")
    payload = LifestyleRecommendationEngine.generate(context, LifestyleSafetyEngine.evaluate_safety(context)).to_dict()
    version, rows = catalog(payload, user_id)
    admin = get_supabase_client()
    if admin is None or caller is None:
        raise RuntimeError("Recommendation tracking storage unavailable")
    if rows:
        # Immutable insert-on-conflict: clients cannot create or edit this catalog.
        admin.table("recommendation_plan_items").upsert(rows, on_conflict="id", ignore_duplicates=True).execute()
    items = [r for r in rows if r["weekday"] is None or r["weekday"] == day.weekday()]
    records = caller.table("recommendation_adherence").select("*,item:recommendation_plan_items!inner(*),food:nutrition_food_logs(*),workout:fitness_logs(*)").eq("user_id", user_id).eq("scheduled_date", day.isoformat()).eq("item.pathway", pathway).execute().data or []
    current = [r for r in records if r["item_id"] in {i["id"] for i in items}]
    return {"user_id": user_id, "pathway": pathway, "plan_version": version,
            "scheduled_date": day.isoformat(), "items": items, "records": current,
            "previous_plan_records": [r for r in records if r not in current],
            "progress": aggregate(items, current), "disclaimer": payload["disclaimer"]}
