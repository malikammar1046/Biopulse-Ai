# Phase 2: Authenticated mobile recommendation integration

Implementation date: October 22, 2026 (Asia/Karachi).

## A. Files modified

| File | Change |
| --- | --- |
| `apps/mobile/services/recommendationService.ts` | New typed Django service using the existing safeRequest, bearer headers and active Supabase session. Runtime response checks, account/pathway verification, concurrent request deduplication, short-lived memory cache and session-change invalidation. |
| `apps/mobile/hooks/useRecommendations.ts` | Shared loading lifecycle, explicit refresh/retry, optional saved-plan retrieval, separate plan loading/error state and protection against account changes and late responses. |
| `apps/mobile/components/recommendations/RecommendationContent.tsx` | Shared card/header presentation, skeletons, retry, safety disclosures, nutrition targets/swaps, fitness schedule/recovery and sleep/stress/circadian habits. |
| `apps/mobile/app/(app)/recommendations.tsx` | Replaced eight medical mock cards with actual structured pillars and clinical items. Preserved category entry links and navigation; removed fabricated reminder success alerts. |
| `apps/mobile/app/(app)/meal-plan.tsx` | Removed static meal catalog and unsupported cuisine substitutions. Displays backend nutrition, meal concepts, ingredients and optional saved seven-day plans. Retains food logging through the existing food diary. |
| `apps/mobile/app/(app)/movement.tsx` | Removed static male/female routine catalogs and their obsolete detail modal. Recommendations tab renders the actual fitness pillar. Scheduled activities can open the existing editable logger; opening a log never saves it. Today, Week, history, deletion and activity submission remain connected to the existing health store. |
| `backend/apps/intelligence/views_lifestyle.py` | Added GET `saved_only=true` to the existing AI-plan endpoint. Returns only an existing plan whose record version, embedded version and pathway match the current context. Never calls the planner in this mode. |
| `apps/mobile/services/recommendationService.test.mjs` | Seventeen executable mocked service, hook, component/screen and existing logging service tests. Tests transpile and execute the actual source rather than duplicating its implementation. |
| `backend/apps/intelligence/tests/test_mobile_saved_plan.py` | Three tests for both pathways, missing/stale/mismatched plans, authentication and absence of generative calls. |
| `apps/mobile/services/parityAndFunctionalityRepair.test.mjs` | Updated two obsolete catalog assertions to check personalized backend integration and preserved logging/navigation. |
| `apps/mobile/services/screens24to29Architecture.test.mjs` | Updated meal and movement assertions to the current personalized-data design. |
| `apps/mobile/services/screens34to39Architecture.test.mjs` | Updated recommendation assertions to require backend categories, safety and loading rather than literal sample medical advice. |
| `docs/development/phase-2-recommendation-integration.md` | This implementation and verification report. |

No dependency, lockfile, database schema, production migration, prediction model, safety engine, caloric floor, allergen filter or prompt sanitizer was changed.

## Inspection and differences from the previous audit

- The initial working tree was clean. HEAD was `b53fafc`, the committed Phase 1 database/recommendation foundation repair. Its cycle normalization, profile cycle-length writes, nutrition log unification, context profile-column repair and schema/migration additions remain intact.
- The audit correctly described the three disconnected mobile recommendation screens. They still contained static recommendations when this task began.
- The audit's statement that the lifestyle table was absent from schema/migrations is now historical: Phase 1 added those definitions. Production database state was not re-audited in this phase.
- The cycle submission and unsupported profile-column findings were already addressed in Phase 1. These fixes were inspected and their regression tests retained.
- The audit's suggested phase numbering differs from this request. This implementation follows the user's Phase 2 scope and does not add granular adherence tracking.
- Important API finding: an ordinary AI-plan GET can generate a new plan on a cache miss or context change. It was not a retrieval-only endpoint. The additive saved-only mode closes that gap without changing existing generation behavior.
- A saved plan may come from deterministic backend fallback even though the backend reports a Hybrid engine type. The UI calls it a saved optional seven-day plan and explains that AI enrichment is optional; it does not certify Gemini provenance.
- Backend module normalization defaults an absent/unknown module to female in some cache paths. Mobile therefore requires a recognized authenticated profile pathway, rejects gender/pathway conflicts, sends the canonical module explicitly and verifies the returned pathway. It does not guess female when profile information is missing.
- The previously audited lightweight cache omission of tracking timestamps remains a backend limitation. Phase 2 preserves that strategy and offers an explicit rule refresh; it does not claim to implement an adaptive adherence loop.

## B. Integration architecture

Authenticated profile loaded by the existing AuthContext -> canonical profile pathway -> existing active Supabase JWT -> shared Django safeRequest -> SupabaseAuthentication and IsAuthenticated -> user-owned context/assessment -> existing deterministic safety and recommendation engines -> existing repository -> typed/validated mobile result -> shared renderer.

The service does not introduce another authentication system or read recommendation tables directly. User identity is taken from the active session, verified against the caller and the rule response, and never sent as an authorization override in a request body. Pathway aliases female/male normalize to female_pcos/male_hypogonadism. Missing or conflicting profile state produces an actionable error.

Cache keys contain account, pathway and endpoint. Successful results are retained in memory for 60 seconds; no patient recommendation data is added to persistent storage. Identical concurrent reads share one request. Session events clear both cache and in-flight registries; an epoch rejects results from previous sessions. The hook masks old account data synchronously before effects run and ignores superseded responses. The existing HTTP client enforces timeouts and global 401 handling. Requests use a 30-second timeout and surface errors without fabricated fallback advice.

A normal recommendation read uses the backend cache/freshness mechanism. Pull-to-refresh or the movement refresh button adds `refresh=true` only to the deterministic recommendation endpoint. Retry repeats a normal read. Saved-plan requests use `saved_only=true` and never POST. Rule refresh and saved-plan retrieval run sequentially so the saved plan is checked against the resulting current context.

### Actual API contracts inspected

All six existing routes require Supabase bearer authentication and IsAuthenticated. Base path: `/api/v1/intelligence/`.

| Route/method | Request | Actual response and behavior |
| --- | --- | --- |
| `lifestyle-recommendations/` GET | `module`; optional `refresh=true` or `1` | Direct LifestyleRecommendationsResult object, including user_id, pathway, recommendations, nutrition, fitness, lifestyle, safety_notices, clinician_review, disclaimer and context_version. Cached or freshly generated/persisted deterministic output. No `{data: ...}` server envelope. |
| `lifestyle-recommendations/` POST | Body module (or query module); optional dietary_preference, activity_level, allergens list | Direct deterministic recommendation object for preview/overrides. Does not persist the preview in this view. Mobile does not use this mutation. |
| `lifestyle-ai-plan/` GET | module; existing refresh flag | Direct AILifestylePlan. Existing behavior may generate on a miss, so mobile does not use this form. |
| `lifestyle-ai-plan/` GET, new retrieval mode | module and `saved_only=true` | `{plan: AILifestylePlan}` or `{plan: null}` for absent, stale or mismatched saved content. Builds the authenticated context and reads the existing repository; does not invoke AILifestylePlanner. |
| `lifestyle-ai-plan/` POST | module, optional refresh and dietary_preference/activity_level/allergens | Direct AILifestylePlan; POST defaults to regeneration. Mobile Phase 2 never calls it. |
| `lifestyle-recipe/` GET | module | Direct latest saved recipe, or `{recipe: null}` if absent. Existing retrieval does not itself revalidate current recipe safety; Phase 2 does not consume it. |
| `lifestyle-recipe/` POST | module; meal_type Breakfast/Lunch/Dinner/Snack; preference or preference_tag; custom_notes or notes; optional dietary_preference/allergens | Direct generated recipe; deterministic recipe errors return HTTP 400 with error/error_code; general service errors return HTTP 500. Mobile Phase 2 does not generate recipes. |

Other existing view failures use error/detail with an HTTP error status. The existing mobile safeRequest wraps these in ApiResponse `{data, error, status}`.

Deploy the additive backend endpoint change together with the mobile update. An older backend ignores unknown saved_only query parameters and could generate a plan; this mobile build assumes the updated backend contract.

## C. Male versus female verification

| Pathway | Verified with mocked execution / local backend tests |
| --- | --- |
| Female PCOS | Canonical female_pcos request and JWT; actual nutrition/fitness renderer; sleep and stress guidance; allergen and clinician warnings; meal concepts and saved day-by-day plan presentation. |
| Male hypogonadism | Canonical male_hypogonadism request and JWT; actual male nutrition/fitness renderer and hormonal explanation; rendered output checked for absence of female PCOS/ovarian guidance; saved-plan retrieval scoped to the male pathway. |
| Both | Unknown/conflicting profile blocked; wrong response user/pathway rejected; logout and in-flight account switch protected; malformed nested responses rejected; retry after failure succeeds; saved-only requests do not invoke generation. |

These are development tests with mocked data plus deterministic/backend regression tests. No production patient account, real-device authenticated session or live test-account flow was validated.

## D. Feature implementation matrix

| Feature | Connection/status |
| --- | --- |
| Nutrition strategy/reasons | nutrition.strategy_title, strategy_summary, key_guidelines and recommendation evidence text |
| Daily calories/macros/fiber/hydration | nutrition.daily_targets; missing numerical values explicitly remain unavailable |
| Foods to emphasize/limit and disease-specific swaps | Backend key_guidelines and targeted_swaps; no invented food lists |
| Breakfast/lunch/dinner/snack concepts | nutrition.meal_concepts using backend meal_type; ingredients, descriptions, hormonal_benefit and nullable est_calories |
| Saved seven-day meals | Saved plan nutrition.daily_meals, day/day_name and breakfast/lunch/dinner/snack entries |
| Per-meal macros / AI ingredients | Not returned by these meal schemas; not fabricated. Daily macro targets are shown separately. |
| Fitness protocol/frequency/intensity | fitness protocol, weekly_frequency, targets and clinical benefit |
| Weekly activity details | fitness.weekly_schedule with day, focus, duration_mins, intensity, modality, key_movements and coaching_cue |
| Recovery and exercise restrictions | fitness.recovery_guidance and backend safety notices/status |
| Sleep/stress/breathing/circadian habits | lifestyle headline, sleep_target_hours, stress_management_protocol and all returned recommended_habits |
| Clinical follow-up | Actual clinical recommendation items, clinician review reason, missing-data disclosure and pathway disclaimer |
| Food logging | Existing manual diary and NutritionService.logFood retained. Meal-plan screen routes to the diary; it no longer writes fabricated catalog macros. |
| Fitness logging/history | Existing editable activity logger, Today/Week records and deletion retained. Schedule action opens details and requires explicit Save. |
| Loading/error/empty/retry | Shared skeletons, actionable errors, empty messages, retry, pull refresh and independent optional-plan loading/error state |
| Stress/sleep adherence | Deferred to Phase 3; no new logging system added |

## E. Test results

| Check | Result |
| --- | --- |
| `node --test apps/mobile/services/*.test.mjs` | 218 passed, 0 failed, 0 skipped. Includes 17 new mocked integration tests and the updated architecture checks. |
| Focused existing Phase 1/auth/dashboard/tracking Node tests | 27 passed before the full run; also covered by the final full run. |
| Django targeted final regression command below | 86 passed, 0 failed; Django system check reported no issues. |
| `npm run type-check --prefix apps/mobile` | Failed with two TS2307 errors in unchanged app/(app)/ocr-upload.tsx: installed expo-image-picker and expo-document-picker modules/types are missing. Both are already declared in package.json. No diagnostic points to a Phase 2 file. |
| `git diff --check` | Passed. |
| Dedicated mobile lint | Not run: no lint script is configured in the mobile package. |
| Expo/native build and visual/device QA | Not run; native runtime validation remains outstanding, and the full project TypeScript check is blocked by the picker dependencies. |
| Live authenticated development-account test | Skipped: no designated safe development test account/session was available. No production database migrations or patient-data tests were performed. |

Final Django command (with DISABLE_SUPABASE_NETWORK=true, DISABLE_INTELLIGENCE_PREWARM=true and DATABASE_URL empty, using the local SQLite test database):

```text
python backend/manage.py test apps.intelligence.tests.test_lifestyle_recommendations apps.intelligence.tests.test_lifestyle_cache_safety apps.intelligence.tests.test_ai_lifestyle_planner apps.intelligence.tests.test_male_lifestyle_recipe apps.intelligence.tests.test_mobile_saved_plan apps.intelligence.tests.test_lifestyle_architecture_upgrades apps.health.tests.test_phase1_database_integrity --noinput
```

Tests cover underlying meal/fitness persistence requests and failure propagation using mocks, and preserve the existing dashboard/tracking architecture checks. They do not establish end-to-end persistence on a real device or prove deployed RLS behavior. Expected safety rejection/error logging in backend regression cases did not cause test failures.

The first full mobile run had five failures requiring the removed hardcoded catalogs and medical text. Those tests were updated to assert the new backend-driven behavior; the final run passes. The final TypeScript dependency failures remain visible and unresolved.

## F. Remaining issues and deployment limits

1. Restore the two existing picker dependencies in the development environment and rerun the full TypeScript check. No dependency versions were changed during Phase 2.
2. Deploy backend and mobile together, then validate both pathways with designated development accounts and real-device network conditions. Production validation is not claimed.
3. Perform native visual/accessibility QA for small screens, large text, loading, offline errors and account switching. Shared cards retain the existing rounded white-card/pale-background design, but have not been visually verified on a device.
4. The backend may return no clinical items, no meals, missing targets or no current saved plan. Those states are displayed honestly. No automatic Gemini generation or replacement food is offered.
5. Existing backend cache invalidation is not an adherence-aware feedback loop. Tracking changes may require explicit rule refresh until a future backend caching design is approved.
6. Saved optional plans do not provide reliable Gemini-versus-deterministic provenance in the current schema. The interface explains the distinction without asserting a specific provider generated the content.
7. Manual meal logging is retained via the existing food diary. Automatic one-tap logging of a concept's meal macros is intentionally absent because the backend concept schema does not supply those macros.

## G. Phase 3 readiness

Phase 2 provides authenticated, typed, safety-filtered read models and separate existing food/activity logging flows. Phase 3 needs an agreed granular adherence model before adding any tables or API mutations:

- Stable server-owned identifiers for meal concepts, workout sessions, habits and day/plan versions.
- A defined association between the existing nutrition_food_logs/fitness_logs and recommendation/plan identifiers; avoid duplicating existing tracking data.
- Explicit completed/skipped/partial states, occurrence dates, units, timezone semantics and idempotent mutations.
- A designed stress/sleep logging model and UI; none is introduced here.
- Ownership/RLS verification, clinician visibility rules, history retention and stale-plan semantics.
- Agreed cache invalidation and adaptive feedback policy using tracking/adherence timestamps, without bypassing deterministic clinical safety.
- Dashboard aggregation and adherence reporting built from persisted user actions, never inferred from a displayed schedule.

No Phase 3 data model or adherence writes have been implemented.
