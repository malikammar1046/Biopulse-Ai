# Phase 3: personalized recommendation adherence and activity logging

Implementation date: 2026-10-22. Target: verified **local** Supabase `pmosense-local`, API `http://127.0.0.1:54321`, Django `http://127.0.0.1:8000`. No hosted Supabase, Azure, production migrations, or patient data were used.

## Inspection and minimum model

Read the local full-stack setup and Phase 2 reports, the Supabase skill, web AGENTS.md, recommendation contracts, repository/context/safety pipeline, mobile recommendation views and service, tracking services/store, food/movement screens, schema and local migration tests before implementation.

The existing `lifestyle_recommendations.item_statuses` is an undated, top-level recommendation dictionary. It cannot express individual meal/session/habit occurrences, actual activity amounts, or daily denominators. It remains intact for compatibility. The authoritative food and exercise tables are `nutrition_food_logs` and `fitness_logs`. Profile `sleep_hours` and onboarding stress/sleep answers are baseline inputs, not daily logs; no dated stress/sleep activity table existed. Phase 2 intentionally displayed guidance without claiming completion.

The minimum model adds two tables, with no duplicate food/workout storage:

| Table | Purpose |
| --- | --- |
| `recommendation_plan_items` | Immutable server-owned item snapshots: owner, canonical pathway, plan version, kind, title, engine details, position and optional weekday. |
| `recommendation_adherence` | One dated occurrence per item, state, optimistic revision, mutation token, habit details and optional links to canonical food/fitness rows. |

Nutrition concepts recur daily; workouts occur on the engine's named weekday; lifestyle habits offer daily check-ins while retaining their supplied timing instructions. These are calendar occurrences, not evidence an activity happened. Existing manual diary entries are never inferred to complete a recommendation. Clinical follow-up guidance remains visible, without inventing scheduled clinical tasks.

## Architecture

Supabase JWT → existing Django authentication → verified persisted profile gender/pathway → existing context builder → unchanged safety engine and deterministic recommendation engine → server-owned catalog → dated adherence API → transactional PostgreSQL operation → existing food/fitness tables or habit activity → persisted daily aggregation → shared mobile panel.

The tracking catalog is derived directly from the safety-filtered engine, rather than trusting a client-supplied or patient-writable recommendation JSON. This does not call Gemini, mutate model predictions, change clinical rules, or persist an adaptively regenerated plan. A catalog read computes current rule output and inserts only missing immutable item snapshots. Normal Phase 2 guidance/AI endpoints remain unchanged.

Plan version is SHA-256 of clinical context version, pathway, concrete engine items and safety status/notices. Item IDs are deterministic UUIDv5 values namespaced by user, pathway, version and item position. Changes to clinical context, safety or item content produce a new version. Timestamps and legacy status changes do not change identity. Snapshots preserve previous versions rather than rebinding historical logs to current advice.

### API

`GET /api/v1/intelligence/recommendation-adherence/?module=female_pcos|male_hypogonadism&date=YYYY-MM-DD`

Returns authenticated owner, canonical pathway, plan version, date, scheduled items, current records with canonical food/workout joins, earlier records from the same pathway, counts and disclaimer. An explicit matching pathway is required. Earlier entries can be edited/deleted but are labelled historical and excluded from current-plan totals. A different user's rows and another pathway's historical advice are excluded.

`POST /api/v1/intelligence/recommendation-adherence/` accepts:

```json
{
  "item_id": "server-provided UUID",
  "scheduled_date": "2026-10-15",
  "mutation_id": "new UUID retained for identical retries",
  "expected_revision": 0,
  "status": "completed",
  "actual": {
    "food_name": "Actual food consumed",
    "portion_description": "half bowl",
    "consumed_percent": 50,
    "calories": 230
  }
}
```

Workouts require actual positive whole `duration_minutes` (maximum 1440); optional activity name/notes describe what happened. Habits require notes describing the performed action, with optional actual minutes. Sleep habits additionally accept actual `sleep_hours` (0–24). Food requires actual food, portion and consumed percentage (1–100); nutrients are optional, non-negative and nullable when unknown. Planned calories/macros/duration are never copied into completed logs automatically. The UI supplies no allergen substitutions or medical recommendations.

States: `completed`, `partially_completed`, `skipped`; no record is `pending`. Food consumed below 100% and workouts shorter than the prescribed duration are partial even if submitted as completed. Explicit partial is supported. Completion is self-reported adherence, not independently verified clinical behavior. A skipped occurrence has no linked performed food/workout log. `DELETE` with item/date/mutation/revision removes activity and returns it to pending using an internal `deleted` tombstone.

### Atomicity, authorization and edits

- Unique `(item_id, scheduled_date)` and an occurrence advisory transaction lock serialize concurrent submissions. Identical mutation retries return the existing revision. Stale revisions return HTTP 409 instead of overwriting newer edits.
- One PostgreSQL transaction saves canonical activity and adherence. Validation failure rolls back all writes. Editing replaces the linked log instead of creating another log.
- Clients have own-row SELECT access to the catalog/adherence tables, with no direct INSERT/UPDATE/DELETE grants. Catalog writes require the backend service role.
- A public security-invoker RPC delegates to a restricted function in non-exposed `pmosense_private`. The definer is necessary for the atomic protected writes; it checks `auth.uid()`, item ownership, persisted profile pathway, date/weekday and actual activity. Anonymous/PUBLIC execution is revoked. Search paths are fixed.
- Composite owner foreign keys prevent linking another account's canonical activity. Existing food/fitness RLS remains authoritative for diary operations.
- Diary edits bump adherence revisions; reducing workout duration below its plan makes it partial. Diary deletes clear links and completion while retaining a tombstone, preventing delayed retries from recreating deleted activity. Linked owner/date changes are rejected; edit the dated occurrence through adherence instead.
- Habit entries do not overwrite profile sleep/stress fields. Habit activity is stored only in adherence; no new stress/sleep baseline or parallel logging system was introduced.

### Mobile behavior

`DailyAdherencePanel` is reused in Recommendations, Meal Plan and Movement Recommendations. It supports date navigation, pending/completed/partial/skipped display, whole-plan daily counts, actual activity entry, edit/delete, earlier-version entries, loading/error/reload and accessible controls. Partial/skipped activities never increment completed count. Completion percentage is completed/current scheduled total; no artificial weighting is assigned to partial activity. Empty schedules return zero safely.

`adherenceService` reuses the authenticated API client, deduplicates concurrent daily reads, has a short 15-second user/pathway/date cache and a 60-second network timeout. Mutations and diary edits/deletes invalidate progress. Auth changes clear cache/pending state; responses from a previous account are rejected. The panel masks previous-owner state synchronously and closes forms on account/date changes. Conflicting/uncertain saves require an unchanged retry or reload, with no optimistic success.

Manual food/movement forms remain available and now support edits. Tracking state changes only after confirmed persistence. Food macro totals use recorded values rather than inventing carbohydrates/fat from calories; unknown nutrient values stay nullable. Tracking reads and mutation results are guarded against account changes. Existing Today/Week history is retained. Saved optional seven-day AI plans remain labelled read-only enrichment; Phase 3 adherence refers to authoritative rule-based items, not AI-only meals. No automatic Gemini calls or plan regeneration are added.

## Changed files in this phase

| File | Change |
| --- | --- |
| `backend/apps/intelligence/services/recommendation_adherence.py` | Catalog identity, profile/pathway checks, dated retrieval and reusable progress aggregation. |
| `backend/apps/intelligence/views_adherence.py` | Authenticated GET/POST/DELETE, validation and conflict/error mapping. |
| `backend/apps/intelligence/urls.py` | Adherence route. |
| `backend/apps/intelligence/tests/test_recommendation_adherence.py` | Identity/version, aggregation, authentication, pathway and RPC tests. |
| `supabase/migrations/20261026000000_recommendation_adherence.sql` | Catalog/adherence tables, ownership FKs, indexes, RLS/grants, atomic RPC, diary edit/delete triggers. |
| `supabase/tests/recommendation_adherence_test.sql` | Transactional synthetic ownership, grants, duplicate retry, validation, partial and deletion tests. |
| `supabase/tests/local_schema_integrity_test.sql` | Expected local ledger count updated to 20. |
| `scripts/check-local-supabase-migrations.py` | Expected count updated; original baseline/provenance checks retained. |
| `apps/mobile/services/adherenceService.ts` | Typed daily/actual contracts, auth isolation, deduplication/cache/invalidation. |
| `apps/mobile/services/adherenceService.test.mjs` | Both pathways, caching, auth switching, retry/error/empty and mutation contract tests. |
| `apps/mobile/components/recommendations/DailyAdherencePanel.tsx` | Shared actual-activity forms and daily progress. |
| `apps/mobile/components/recommendations/RecommendationContent.tsx` | Reuse panel in movement recommendations. |
| `apps/mobile/app/(app)/recommendations.tsx`, `meal-plan.tsx` | Category-specific adherence integration. |
| `apps/mobile/app/(app)/nutrition.tsx`, `movement.tsx` | Existing diary editing and confirmed-save behavior. |
| `apps/mobile/services/nutritionService.ts`, `trackingService.ts` | Diary updates, nullable nutrients, progress invalidation. |
| `apps/mobile/services/index.ts` | Export the reusable adherence service/contracts. |
| `apps/mobile/store/healthStore.tsx` | Confirmed persisted tracking, actual macro mapping/totals and account guards. |
| `apps/mobile/services/recommendationService.test.mjs` | Preserve Phase 2 renderer/logging tests with new component dependencies; diary edit tests. |
| `scripts/verify-local-adherence.py` | Real synthetic local API/DB integration. |
| `scripts/verify-local-adherence-browser.mjs` | Actual mobile-browser forms for both pathways. |
| `scripts/verify-local-browser.mjs` | Extend existing browser regression with manual diary editing. |
| This report | Architecture, validation and deployment boundaries. |

The working tree already contained Phase 2, local-environment and reconstructed historical migration changes. They were preserved, not reverted or recreated. Original archived migration provenance checks continue to pass. No dependency was added for Phase 3.

## Local commands and verification

Start separate terminals using the verified local configuration:

```powershell
supabase start
python scripts/configure-local.py
supabase migration up --local
python scripts/local-dev.py backend
python scripts/local-dev.py mobile
# Optional web client in another terminal:
python scripts/local-dev.py web
```

The Supabase CLI was located at `C:\Users\hp\scoop\apps\supabase\current\supabase.exe`; Docker at `C:\Program Files\Docker\Docker\resources\bin\docker.exe`. CLI help was checked before migration/test/advisor commands. `supabase migration new recommendation_adherence` created the migration, then its timestamp was moved after the reconstructed local ledger's existing October 25 entry. Only `migration up --local` was used. During implementation, function definitions were refined transactionally through `docker exec ... psql` after checking the container's project/workdir identity; the final definitions are in the single version-controlled migration. No migration history repair or database reset occurred.

Verification commands:

```powershell
python scripts/verify-local-fullstack.py
python scripts/verify-local-adherence.py
supabase test db --local
supabase db advisors --local --type security --level warn
python scripts/local-dev.py check
python scripts/local-dev.py test apps.authentication.tests.test_supabase_auth apps.intelligence.tests.test_lifestyle_recommendations apps.intelligence.tests.test_lifestyle_cache_safety apps.intelligence.tests.test_ai_lifestyle_planner apps.intelligence.tests.test_male_lifestyle_recipe apps.intelligence.tests.test_mobile_saved_plan apps.intelligence.tests.test_lifestyle_architecture_upgrades apps.health.tests.test_phase1_database_integrity apps.intelligence.tests.test_recommendation_adherence
node --test apps/mobile/services/*.test.mjs
npm run type-check --prefix apps/mobile
npm run type-check --prefix apps/web
node scripts/verify-local-browser.mjs
node scripts/verify-local-adherence-browser.mjs
python scripts/check-local-supabase-migrations.py
git diff --check
```

### Results

| Check | Result |
| --- | --- |
| Django authentication/recommendation/safety/AI/Phase 1/adherence regression | **105 passed**; final Phase 3 targeted suite also **8 passed**. Negative-case test logs are expected; no external AI was called. |
| Mobile Node service, renderer and architecture regression | **226 passed**, zero failed/skipped. Includes both pathways, concurrent reads, account switching, malformed responses, persistence and diary edits. |
| Local Supabase pgTAP/RLS | **85 assertions passed** across two files; all 20 migrations recorded, all public tables protected by RLS, owner isolation and tombstone/revision behavior verified. |
| Existing real full-stack HTTP smoke | **22 checks passed**: local auth/profile, both recommendation pathways, canonical food/fitness persistence, Storage and isolation. |
| Real Phase 3 HTTP/PostgreSQL integration | **15 checks passed** for synthetic male/female users. |
| Actual Expo Web adherence forms | **8 checks passed**, four per pathway: meal partial/edit, breathing, sleep hours, workout partial/skip/delete. |
| Existing Vite/Expo Web diary regression | **18 checks passed** in the final stable sequential run: both Vite SDK logins and mobile pathway guidance, diary saves and actual meal/workout edits. |
| TypeScript | Mobile `tsc --noEmit` and web `tsc -b` passed. |
| Django system check | No issues. |
| Local environment guards | **7 tests passed**; Vite and Expo mode separation checks passed. |
| Android JavaScript bundle | HTTP 200, **12,635,168 bytes**; compilation only, no native device execution. |
| Migration provenance / diff / protected config hashes | Passed; original historical provenance retained, no whitespace errors, protected production files unchanged. |
| Security advisors | No new findings; one pre-existing legacy function search-path warning, detailed below. |

No standalone mobile lint script is configured; no new lint dependency was added. Native device and production deployment validation were not run.

Both real synthetic local accounts verified catalog stability/pathway, actual portions/nutrients, concurrent identical submissions producing one canonical log, explicit edits without duplicate logs, stale revision rejection, failed-save rollback, actual workout duration, separate stress/breathing and sleep habits, persisted counts, skip/delete consistency and cross-account denial. Database tests insert only synthetic users inside rollback transactions. HTTP/browser fixtures remain synthetic local development data in the local Docker database; credentials/results/screenshots stay in gitignored `scratch`.

Initial checks caught a pgTAP overload error in two new table assertions and missing new imports in renderer/service mocks; these were corrected without removing coverage. Early browser attempts exposed modal/reload timing assumptions in the test driver; waits now target visible inputs and reloaded controls. An intermediate local function update had a PL/pgSQL CASE-parenthesization syntax error; its transaction rolled back, the expression was corrected, and the subsequent function update and all 85 database assertions passed. Some broad browser runs timed out during tab navigation while backend restart/hot reload and concurrent checks were in progress. Failure capture was added; the final stable sequential run passed all unchanged product assertions. These intermediate failures are not counted as successful tests.

## Limits and future deployment requirements

- This is local development validation, not production or native-device clinical validation. Native Android/iOS device execution is still required; Expo Web browser coverage does not prove native runtime behavior.
- Saved AI-only meal occurrences are intentionally outside the daily rule-based denominator. A future extension needs explicit AI snapshot provenance, safety validity and schedule anchoring before linking them as authoritative tracked items. Manual actual meals can still be logged independently.
- No offline write queue, multi-log allocation to a single occurrence, automated clinical completion inference or efficacy claim is included. Retry is explicit and idempotent; daily occurrence dates are calendar dates. Canonical linked meal rows use noon UTC on that date rather than pretending to know the consumption timestamp.
- Earlier plan activity remains editable and auditable but is not advice to repeat an outdated plan. Progress counts current version only, with earlier entries visibly separated. Rounding completion percent does not change counts.
- Existing local advisor warning: `public.migrate_legacy_food_allergies` has a mutable search path. It predates this phase. New functions have fixed paths and no new security advisor warning was introduced.
- No Phase 4 dashboard redesign or Phase 5 adaptive plan regeneration was implemented. Existing dashboards continue consuming persisted canonical logs.
- **Do not push this reconstructed migration history to the hosted project.** A production release requires a separately reviewed additive migration based on the actual hosted schema/ledger, constraint/data compatibility analysis, backup/rollback plan, RLS/RPC/grant review, staging synthetic-account verification and coordinated backend/mobile release. Cloud execution requires explicit approval. New tables must exist before enabling adherence endpoints. Verify service-role configuration remains server-only and old clients continue working.
- Local setup, hosted environment files and Azure deployment configuration remain separate. Protected production file hashes were rechecked unchanged. No hosted API or production data was used for these tests.
