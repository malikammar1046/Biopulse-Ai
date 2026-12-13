# PMOSense local full-stack setup

Verified October 22, 2026 (Asia/Karachi). Scope: local development, synthetic data only. Phase 3 has not been started.

## Readiness

**Ready for Phase 3 local development.** Real local Supabase authentication, Django JWT verification, both recommendation pathways, existing meal/activity forms, PostgreSQL persistence and Storage access have been verified. Vite and Expo Web were tested in a real browser; Metro also compiled the Android bundle successfully.

Native Android/iOS execution on a device or emulator was not available and is not claimed. Device networking still needs verification on the device you use. Synthetic assessment fixtures verify connectivity and personalization plumbing, not medical accuracy or ML prediction quality. No Azure deployment or cloud Supabase operation was performed.

## Running services and data flow

| Component | Local address | Configuration |
| --- | --- | --- |
| Supabase API/Auth/REST/Storage | http://127.0.0.1:54321 | supabase/config.toml, project pmosense-local |
| Supabase Studio | http://127.0.0.1:54323 | Same local Docker project |
| Supabase mail viewer | http://127.0.0.1:54324 | Local intercepted mail |
| Django | http://127.0.0.1:8000 | backend/.env.local + config.settings_local |
| Vite web | http://127.0.0.1:5173 | apps/web/.env.development.local |
| Expo Metro / Expo Web | http://127.0.0.1:8081 | apps/mobile/.env.development.local |

Both frontends use the same local public/anon credential. Django uses the matching local backend key and JWT signing configuration. Frontends send their authenticated user's JWT to Django; Django reads/writes the same user's records in local Supabase. Rule-based recommendations remain authoritative. Local optional AI uses the existing offline provider; no Gemini enrichment is automatically generated.

Django's own ORM uses **scratch/local-django.sqlite3**, a separate development file for existing Django tables/catalogs. Clinical profiles, assessments, recommendations, nutrition logs, fitness logs and uploaded test files use local Supabase. Existing repository SQLite mirrors may exist locally; the live HTTP checks explicitly disabled fallback and confirmed resulting rows in PostgreSQL.

## Why separate configuration was necessary

- The root .env contains hosted Supabase configuration. Default Django startup previously loaded that file unconditionally.
- SUPABASE_SECRET_KEY takes precedence over SUPABASE_SERVICE_ROLE_KEY in existing backend clients. Both aliases must be set to the same local backend key; setting only SERVICE_ROLE_KEY would leave a hosted alias active.
- Expo has a hosted-project fallback in lib/supabase.ts. Its actual Django URL variable is **EXPO_PUBLIC_BACKEND_URL**, not the older EXPO_PUBLIC_BACKEND_API_URL shown in the root example.
- Vite reads an existing apps/web/.env. A generic .env.local could also affect production builds. The new frontend files are development-mode-specific instead.

The default production startup path remains unchanged unless PMOSENSE_ENV_FILE is explicitly selected. The local settings module selects backend/.env.local, refuses a non-loopback Supabase target, checks backend key aliases and rejects a nonlocal Django database configuration. Its development-only target endpoint is http://127.0.0.1:8000/__local__/environment/ and reveals no credentials.

## Configuration and credentials

Run from the repository root with Docker Desktop and local Supabase running:

```powershell
python scripts/configure-local.py
```

The script verifies the Docker container's project/workdir/volume, calls supabase status securely, checks that its API is 127.0.0.1:54321 and writes:

- backend/.env.local: local backend/public keys, JWT configuration, dedicated Django SQLite path, local CORS/allowed hosts, offline AI and no live-request SQLite fallback.
- apps/web/.env.development.local: local public key, Supabase URL and Django /api URL.
- apps/mobile/.env.development.local: local public key, Supabase URL and EXPO_PUBLIC_BACKEND_URL.

All three files are gitignored. The generator verifies ignore rules before writing; keys are not printed. Backend keys are never written into frontend configs. Passwords and synthetic account sessions are retained only in ignored scratch/local-test-accounts.json. Open that file privately if you want to log into the apps manually; do not paste or commit its contents.

Protected root .env, apps/web/.env and backend/.env.production.example were fingerprinted before setup and verified byte-for-byte unchanged. Their hashes are in ignored scratch/local-production-config-hashes.json. Azure settings and deployment files were not changed. The Vite production dotenv resolver retains the original separate values; Expo's production resolver excludes .env.development.local.

Use the explicit local commands below. Existing generic root development commands intentionally retain their old configuration behavior and should not be assumed to select this local environment. The verified Django, Vite and Metro servers are currently running in the background; open their URLs directly rather than starting duplicates.

## Exact startup commands

Verified with Supabase CLI 2.114.0, Docker Desktop engine 29.6.1, Node 24.16.0 and Python 3.14 with the existing Django/Supabase dependencies installed. The helper scripts require Python 3.11+ and python-dotenv. Supabase/Docker must be on PATH; on this Windows machine the helpers also detect the standard Scoop Supabase and Docker Desktop executable locations.

### 1. Supabase and configuration

```powershell
supabase start
supabase status
python scripts/configure-local.py
python scripts/check-local-supabase-migrations.py
supabase migration up --local
```

View status credentials only in your private terminal. Do not commit redirected status output. No link, push, remote reset, production pull or Azure command is needed.

The current local history has **19 migrations**. The earlier migration-repair report recorded the original 18-migration verification. Full-stack integration found that the backend profile projection and mobile profile writer already expect nullable numeric waist_cm and hip_cm, but the old snapshot did not define them. Migration 20261025000000_local_profile_measurement_columns.sql adds only those two optional columns, derived from PatientProfile and userService's existing contracts. It was created with migration new and applied using migration up --local; no hosted schema was touched. This prevents the existing full/base profile SELECT projections from failing and losing biometrics/allergy context. The offline history check and SQL tests were updated for the 19th migration.

### 2. Django ORM initialization, then Django server

One-time setup, or after deleting the dedicated local Django SQLite file:

```powershell
python scripts/local-dev.py migrate
python scripts/local-dev.py check
```

In its own terminal:

```powershell
python scripts/local-dev.py backend
```

This runs manage.py runserver 0.0.0.0:8000 --noreload with config.settings_local. Existing Django migrations are applied only to scratch/local-django.sqlite3, including the repository's existing doctor catalog fixtures. No patient database or production migration is used. Initial imports can take time on this Windows host; wait until Django is ready before opening the clients. The HTTP smoke test also waits for local Django readiness.

### 3. Web

In another terminal:

```powershell
python scripts/local-dev.py web
```

This uses the existing npm run dev script with host 127.0.0.1, port 5173 and strictPort. Open http://127.0.0.1:5173.

### 4. Expo / React Native

In another terminal:

```powershell
python scripts/local-dev.py mobile
```

This uses the existing npm run start script with --port 8081 --offline. On this SDK, --offline already selects LAN mode; combining it with --localhost is invalid. The launcher uses the development env and refuses a second server if port 8081 is occupied. Open http://127.0.0.1:8081 for the verified Expo Web client, or use the development runtime for native testing.

For a clean dependency checkout:

```powershell
npm ci --prefix apps/mobile
npm ci --prefix apps/web
```

The existing mobile installation was incomplete, and its picker declarations targeted SDK 57 while the project uses Expo SDK 52. Image/document pickers were aligned with the installed SDK's bundledNativeModules definitions (~16.0.6 / ~13.0.3). React Native Web and Metro web runtime were added at SDK-compatible versions. Expo's web Babel preset also required explicit Flow/export/runtime transform dependencies that were only nested under another preset; those development dependencies are now pinned and the lockfile updated. Both web and Android bundles now compile. No app redesign or medical engine change was made.

### Android emulator or physical phone

The default files target the desktop browser. A phone's 127.0.0.1 is the phone, not this computer.

For the standard Android emulator host alias:

```powershell
python scripts/configure-local.py --mobile-host 10.0.2.2
```

For a physical device, replace the example with this computer's actual private LAN IPv4 address:

```powershell
python scripts/configure-local.py --mobile-host 192.168.1.20
```

Restart the local servers/Metro after regeneration so the new env is bundled. Expo then uses that host for Supabase:54321 and Django:8000. Both still refer to the same Docker project/keys. Django keeps its canonical loopback Supabase URL so JWT issuer verification remains correct; its allowed hosts include the selected device-facing host. The phone must share the development network, and Windows private-network firewall rules must permit the necessary development ports. No firewall or insecure Docker TCP setting was changed in this task.

Run configure-local.py without arguments and restart to restore the verified desktop configuration. Native hardware connectivity is not represented as verified by the browser/bundle checks.

## Synthetic accounts and real HTTP verification

With Supabase and Django running:

```powershell
python scripts/verify-local-fullstack.py
```

This verifies the local-only Django target before any test write. It creates/reuses two explicitly marked local accounts:

- pmosense.synthetic.female@example.invalid
- pmosense.synthetic.male@example.invalid

Passwords are randomly generated and never printed. The test uses local admin account provisioning, then real password authentication and signed user JWTs. Signup triggers create profiles. It saves synthetic, clearly labelled assessment snapshots through the backend-only assessment RPC; these are not real model predictions. The rule recommendation endpoint returns the correct user/pathway and calculated targets, respects the peanut exclusion and persists its output in local PostgreSQL. Saved-plan reads return no plan without triggering AI generation.

The script verifies Django nutrition logging, direct client-style fitness logging, avatar upload/download, authenticated private report upload/download, rejected cross-account data access and rejected unauthenticated Django requests. It makes **22 real local HTTP checks**. Fixtures are retained deliberately for manual development; rerunning adds only labelled synthetic records. It does not delete existing users or patient records.

If you later reset the disposable local Supabase database, the ignored account file becomes stale. Remove only that local synthetic credential file after confirming your reset, then rerun the smoke test. Never use this fixture procedure with a hosted URL.

## Browser verification

With all four services running and the HTTP fixtures created:

```powershell
node scripts/verify-local-browser.mjs
```

This uses the project's existing puppeteer-core and installed Chrome. Set CHROME_BIN to an installed Chromium/Edge executable if needed. Test contexts are separate from your personal browser profile. Credentials are read from the ignored file, not embedded in the script or printed.

The final **14 browser checks passed**:

| Client | Female | Male |
| --- | --- | --- |
| Vite actual served Supabase SDK | Password login, own-profile isolation and authenticated Django recommendations | Same, correct hypogonadism pathway |
| Expo Web login + recommendation screen | Actual login form, restored session, backend nutrition and disclaimer content | Same, correct male output |
| Expo Lifestyle category | Actual sleep, stress and circadian guidance | Actual male-context guidance |
| Expo meal-plan screen | Rule-based meal concepts from Django | Male personalized concepts |
| Expo movement screen | Backend fitness protocol | Male personalized protocol |
| Existing Expo activity form | Saved a synthetic 17-minute activity to local fitness_logs | Same, own user_id |
| Existing Expo nutrition form | Saved a synthetic 310-kcal meal to local nutrition_food_logs | Same, own user_id |

The browser test blocks nonlocal page requests and fails if a hosted Supabase/Azure API is attempted. Only a decorative Google Fonts request was blocked; no hosted application API was attempted. Django's observed Supabase SDK destinations were exclusively 127.0.0.1:54321. PostgreSQL and Storage reads confirmed local persistence. No client service-role key was used.

No web UI source was changed. Reticle MCP tools were unavailable; the web AGENTS.md config/backend verification exception applies. Runtime verification was performed through real browser requests and Expo forms rather than claiming a Reticle verdict.

## Test results and commands

| Check | Final result |
| --- | --- |
| Real local HTTP smoke test | 22 passed |
| Vite + Expo Web browser checks | 14 passed, both accounts |
| Android Metro bundle HTTP request | 200, 1,484 modules, approximately 12.6 MB development JS; compilation only |
| Local SQL/RLS pgTAP | 65 passed, no failed assertions |
| Django auth/recommendation/Phase 1 regression selection | 97 passed, system checks clean |
| Mobile Node regression suite | 218 passed, 0 failed, 0 skipped |
| Web npm test | All eight configured test commands completed successfully |
| Mobile TypeScript | Passed |
| Web TypeScript | Passed |
| Local environment launch-guard tests | 7 passed |
| Development versus production dotenv resolution | Both Vite/Expo checks passed |
| Offline migration provenance/order check | Passed, 19 versions |
| git diff --check | Passed |

Re-run commands:

```powershell
python scripts/test_local_environment.py
node scripts/verify-local-env-modes.mjs
python scripts/check-local-supabase-migrations.py
supabase test db --local
node --test apps/mobile/services/*.test.mjs
npm test --prefix apps/web
npm run type-check --prefix apps/mobile
npm run type-check --prefix apps/web
```

Django selection:

```powershell
python scripts/local-dev.py test apps.authentication.tests.test_supabase_auth apps.intelligence.tests.test_lifestyle_recommendations apps.intelligence.tests.test_lifestyle_cache_safety apps.intelligence.tests.test_ai_lifestyle_planner apps.intelligence.tests.test_male_lifestyle_recipe apps.intelligence.tests.test_mobile_saved_plan apps.intelligence.tests.test_lifestyle_architecture_upgrades apps.health.tests.test_phase1_database_integrity
```

The regression test command uses config.settings_local_test: isolated SQLite and disabled Supabase network. This is separate from the real HTTP run, where live-request fallback is false and actual Supabase persistence is required. Expected safety-rejection/unauthenticated error logs in negative regression cases are not test failures.

Android compilation check used the local Metro URL /node_modules/expo-router/entry.bundle?platform=android&dev=true&hot=false&transform.engine=hermes&transform.bytecode=0 and recorded only its HTTP status/byte count, not the bundle contents.

Earlier failed checks were resolved: incomplete isexe/dependency installation, mismatched picker packages, missing web Babel transforms, unsupported --offline/--localhost combination, an early Django-not-ready connection, and a browser response matcher that initially selected an OPTIONS preflight. The HTTP test also correctly permits an empty safety_notices list while asserting the disclaimer and actual allergen filtering. No valid backend guidance was replaced to satisfy a test.

## Files and local artifacts

Version-controlled additions/changes:

- backend/config/settings.py: optional explicit env-file selection; default deployment loading unchanged.
- backend/config/settings_local.py, settings_local_test.py, urls_local.py: opt-in local guard, isolated regressions and credential-free development target endpoint.
- scripts/configure-local.py and local-dev.py: credential-safe generation and guarded launch commands.
- scripts/stop-local-dev.py: Windows cleanup restricted to recorded launchers whose command line matches this checkout and component.
- scripts/verify-local-fullstack.py, verify-local-browser.mjs, verify-local-env-modes.mjs, test_local_environment.py: real/local and offline verification.
- apps/mobile/package.json and package-lock.json: SDK-compatible runtime/web/Babel dependency repair.
- supabase/migrations/20261025000000_local_profile_measurement_columns.sql: the two existing nullable measurement contracts.
- scripts/check-local-supabase-migrations.py and supabase/tests/local_schema_integrity_test.sql: updated history count and measurement assertions.
- This document.

Ignored artifacts include the three local env files, scratch/local-test-accounts.json, local Django SQLite, protected-file hashes, local server logs, smoke/browser summaries, Android compilation result and synthetic screenshots. Logs/PIDs for servers started in this task are under scratch/local-backend.*, local-web.* and local-mobile.*. Do not commit them or stop an unrelated process on the same port. The launchers refuse duplicate ports; use Ctrl+C in each server terminal for normal shutdown.

For the background launchers created during verification, use `python scripts/stop-local-dev.py backend` (or web/mobile/all) before restarting. The helper checks the recorded PID's command line and refuses unrelated processes; it does not stop Supabase. This cleanup command was not executed at delivery because the verified services are intentionally left running.

## Limits and Phase 3 boundary

- Phase 3 may proceed for local development against these verified interfaces. No new adherence database, granular recommendation completion model, stress/sleep logging or Phase 3 feature work was implemented.
- Native device/emulator execution and LAN/firewall behavior require device-specific QA. An Android JS bundle is not a native installation test.
- Google OAuth/external SMTP and online Gemini/ML-provider behavior were not configured or validated. Local AI enrichment remains optional/offline.
- The previous local migration repair's one mutable-search-path advisor warning on migrate_legacy_food_allergies remains documented; this task did not change that historical function or cloud RLS.
- Local schema comes from repository contracts, not a production dump. Production parity, clinical accuracy and Azure deployment readiness are not claimed.
- Production Supabase, Azure deployment/configuration, real patient data and all existing Phase 1/2 recommendation safety logic remain unchanged.
