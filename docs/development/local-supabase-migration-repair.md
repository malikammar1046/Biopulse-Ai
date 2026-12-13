# Local Supabase migration repair

Date: October 22, 2026. Scope: local Windows/Docker development only.

Follow-up: [local-fullstack-setup.md](local-fullstack-setup.md) records subsequent application connectivity verification and the additive 19th migration for the existing nullable waist/hip measurement contracts. The 18-migration results below describe this original repair run.

## Root cause and evidence

`supabase start` executes the files in `supabase/migrations`, not the standalone `supabase/schema.sql` snapshot. This follows the [Supabase migration workflow](https://supabase.com/docs/guides/local-development/database-migrations). The original migration directory began with nutrition-plan creation, then altered `public.profiles` without ever creating it. The profile definition first appeared in Git commit `8adff88` (`feat(web): integrate supabase authentication and persistent profiles`), in `supabase/schema.sql`. Later features extended that snapshot without a replayable baseline migration.

No `supabase/config.toml` or ordinary `seed.sql` existed in this checkout at inspection time. A config used in another terminal/checkout was not present here. Supabase CLI was installed through Scoop but its shim directory and Docker's bin directory were absent from this agent shell's PATH. They were added only to command-process environments, not to the system PATH.

`git log --all --format= --name-only -- supabase/migrations` showed only the same 18 historical files, with no earlier profile/baseline migration to restore in the available Git history. Therefore the repair requires a source-derived baseline plus migration-order repair, rather than restoration of an existing historical file.

Further replay blockers found:

- Nine files shared version `20260918`; two shared `20261011`. Migration versions are the numeric prefix, so alphabetical stage suffixes cannot provide a unique migration ledger. Stage 5 screening infrastructure must precede Stage 6 legacy transfer/view creation.
- Two stage5b files were clinical assessment exports linked to pre-existing auth UUIDs. Their provenance was not certified synthetic. They are not valid fresh-install schema migrations or safe local fixtures and would also fail auth foreign keys.
- Care-circle migrations expected `invite_token`, `invitee_name` and `invitee_email` on invitations. The checked-in schema uses `token`, `member_name` and `invite_email`. Conditional `ADD COLUMN` alone did not make SQL references to the absent legacy names valid.
- The SHAP migration drops/recreates the backend assessment RPC, losing the Stage 5 service-role-only grant. Fresh replay needs its intended authorization restored.
- Supabase CLI 2.114.0 defaults no longer automatically expose new public objects to Data API roles. Explicit grants are necessary in addition to RLS.

## Repair and provenance

1. Generated `supabase/config.toml` with `supabase init`. The local project ID is **pmosense-local**, PostgreSQL major version is 17, normal migrations are enabled and schema_paths is empty. The standalone snapshot is deliberately not replayed as a seed or declarative overlay.
2. Created the baseline using `supabase migration new local_baseline_from_project_schema`, then moved its version before the existing history (`20260901000000`). Its application definitions are the exact prefix of the checked-in snapshot through the legacy PCOS table and policies, from HEAD `b53fafc`. A header adds pgcrypto in the existing extensions schema and an explicit migration search path. No application columns were invented.
3. Excluded snapshot sections whose tables already have later authoritative migrations: nutrition_plans, patient_clinical_state, lifestyle_recommendations and nutrition_food_logs. Canonical screening tables and the compatibility view are created by their historical migrations.
4. Renamed schema migration files to unique 14-digit versions in dependency order. No original schema migration was discarded. `supabase/migration-archive/migration-map.json` records every original filename and SHA-256, current path and reason. All historical contents except the two invitation compatibility fixes remain byte-identical, including Phase 1's reconciliation migration.
5. Moved the two clinical SQL exports unchanged into `supabase/migration-archive`, outside automatic replay. The configured seed is a comment-only `supabase/seed.sql`. No historical patient data is imported.
6. Changed the Stage 1 and Stage 3 invitation compatibility references to read optional legacy fields using composite-row JSON access. Both naming variants remain supported without inventing duplicate alias columns. The subsequent invitation RPC tests exercise the canonical column layout.
7. Created `20261024000000_local_api_privileges.sql` using the CLI's migration-new command, then positioned it after Phase 1's migration. It grants the access implied by the existing policies, preserves backend-only screening/nutrition writes and the read-only legacy archive, and restores service-only execution of the recreated assessment RPC. It does not rewrite RLS policies.
8. Added transactional pgTAP tests in `supabase/tests/local_schema_integrity_test.sql` and an offline provenance/order check in `scripts/check-local-supabase-migrations.py`.

The config disables optional local analytics/log aggregation. On this Windows Docker setup, Vector attempted an unavailable Docker TCP endpoint and restarted repeatedly. No insecure Docker TCP listener was enabled. Database, Auth, REST, Storage, Realtime, Studio, metadata, local mail and Edge runtime remain enabled; pooler and image transformation remain optional/disabled. Local Studio AI does not consume an external OpenAI key.

### Baseline dependency inventory

Supabase's own initialization supplies the roles, auth.users/auth.uid/auth.jwt, storage schemas/tables and storage.foldername. pgcrypto supplies gen_random_bytes; PostgreSQL supplies UUID generation. Application dependency order is:

- profiles -> auth.users, profile RLS, handle_new_user, auth signup trigger;
- cycle_records, symptom_records, medical_reports -> auth.users;
- report_results -> medical_reports; private medical-report storage bucket and path policies;
- care_circle_members -> auth.users; permissions -> members; invitations -> auth.users; weekly summaries -> auth.users;
- permission helper -> care-circle tables; sharing policies -> helper and corresponding patient tables;
- food_logs, water_logs, meal_plans, fitness_logs, medications -> auth.users; medication_logs -> medications;
- appointments -> auth.users and care-circle members;
- legacy pcos_assessments -> auth.users, medical_reports and its own replacement chain;
- later nutrition_plans -> auth.users and its replacement chain;
- patient_clinical_state -> auth.users;
- screening_assessments -> auth.users and its replacement chain; pcos_ultrasound_assessments -> canonical assessments and medical_reports;
- Stage 6 copies the initially empty legacy assessment table, verifies parity, renames it, revokes client access and creates the security-invoker compatibility view;
- later preference, SHAP, storage, integrity, nutrition and Phase 1 lifestyle migrations run normally.

The baseline contains the original indexes, RLS policies, signup trigger, helper functions and legacy provider RPC as defined in the snapshot. Later migrations replace/harden the helper and trigger, retire the provider RPC, add identity links and canonical biomarker codes, remove unsafe appointment defaults, validate dates/OCR ranges, and enforce active-plan/active-assessment uniqueness.

## Historical compatibility plan: local history is not a cloud release

This reconstruction is for empty local databases. It is **not** a migration to apply to the existing hosted project. Neither the remote schema nor its migration ledger was queried or changed. Do not run db push, remote reset, migration repair or a production db pull with this history.

Before a future cloud migration release, separately inventory the approved remote schema and ledger, compare to the recorded old/new version map, and decide an explicit reviewed history alignment/baseline plan. File renames do not imply any SQL should be executed remotely. Keep the archive/map with the release review; never replay the clinical exports. Git also retains the original history.

`supabase/schema.sql` remains unchanged as a historical reference. It overlaps several later definitions and is not the final migrated schema: it still defines a physical legacy PCOS table/provider RPC, lacks unified screening and later profile preferences, and retains older defaults. Running it after migrations would conflict with the compatibility view and could undo intended permissions. Use the ordered migrations as the installation authority; use introspection for the final local schema.

## Commands executed

All Supabase database commands used local mode or the dedicated named Docker container. The CLI executable was `C:/Users/hp/scoop/shims/supabase.exe`, version **2.114.0**; Docker Desktop engine reported **29.6.1**. Equivalent commands from a terminal with Supabase/Docker on PATH:

```powershell
supabase --version
supabase --help
supabase init --help
supabase init
supabase migration new --help
supabase migration new local_baseline_from_project_schema
supabase migration new local_api_privileges
supabase start --help
supabase start
supabase status -o json
supabase migration list --local
supabase test new local_schema_integrity --template pgtap
supabase test db --local
supabase db lint --local --schema public --fail-on error
supabase db advisors --local --type security --level warn
python scripts/check-local-supabase-migrations.py
```

Docker ps/images/volume listings and inspect were used to identify the local target. Read-only catalog queries used `docker exec supabase_db_pmosense-local psql -U postgres -d postgres -X -v ON_ERROR_STOP=1` and inspected migration versions, relations, RLS and foreign keys. Local synthetic writes occur only inside the test's BEGIN/ROLLBACK transaction.

A preserving `supabase stop --project-id pmosense-local` followed by `supabase start` was used to reload the analytics configuration. No --all or --no-backup was used. The database performed WAL recovery on restart; the Docker host has slow startup I/O. One supervising start invocation exceeded its 300-second timeout while services were coming up; a subsequent plain start returned exit 0 with all enabled core services healthy.

Credentials returned by status were filtered out of tool output and retained only in ignored local diagnostic storage. No actual key, token, password or patient fixture is included in this report.

## Verification results

Initial fresh creation (there were no Supabase containers or volumes before this task):

- All **18** schema migrations applied in order, followed by the empty seed.
- public.profiles exists; profile rows and auth.users were both **0** before synthetic tests.
- Local catalog inspection found **23 public application tables and one compatibility view**. All 23 tables have RLS enabled; the legacy assessment archive also has FORCE ROW LEVEL SECURITY.
- **33 foreign keys** were present and validated, including profiles/auth users, report results/reports, ultrasound/canonical assessment and replacement chains.
- The compatibility view has security_invoker enabled.
- The first transactional pgTAP run passed **54 assertions**. Additional assertions exercise actual female/male assessment RPC calls, canonical invitation functions and archive read-only access in the final test file.
- The offline migration provenance/order check passed: unique versions, baseline matching its verified source, 16 unchanged original SQL files, no clinical export in replay and an unlinked local config.
- Initial public-schema lint passed with no errors.
- Initial advisor invocation timed out during service startup; final results are recorded below after the steady-state run.

Final verification against the repaired, freshly reset local database:

| Check | Result |
| --- | --- |
| Plain `supabase start` | Exit 0; all enabled core containers healthy after startup. |
| `supabase db reset --local` | Exit 0 after the disposable-target/zero-data gate; all 18 migrations and the empty seed replayed. Slow Docker initialization took several minutes. |
| `supabase status -o json` | Exit 0; API, Studio and mail URLs are local. Credential values were not printed or committed. |
| `supabase migration list --local` | Exit 0; all 18 filesystem versions match the local database ledger. The CLI labels the database-side JSON field `remote` even in --local mode; no hosted ledger was accessed. |
| `supabase test db --local` | 63 assertions passed, 0 failed. Tests include both assessment RPC pathways, canonical invitation info/acceptance, profile trigger, account isolation, meal/fitness writes, rejected cross-account writes/ownership transfer and archive permissions. All synthetic fixtures rolled back. |
| `supabase db lint --local --schema public --fail-on error` | Exit 0, no schema errors. |
| `supabase db advisors --local --type security --level warn` | Exit 0; one existing WARN: function_search_path_mutable on public.migrate_legacy_food_allergies. No other warning/error was returned by this scoped security check. |
| Local REST reads using the local backend key in memory | HTTP 200 and empty arrays for profiles, nutrition_plans, nutrition_food_logs, fitness_logs, patient_clinical_state, screening_assessments and lifestyle_recommendations. No persistent fixture rows. |
| Offline provenance/order check | Passed after the repair. |
| `git diff --check` | Passed. |

The advisor warning is an existing historical function definition, not a startup failure. This invoker function still lacks a fixed search_path; hardening it should be reviewed separately rather than silently changing the hosted function. The first advisor timeout during initialization was resolved by retrying against the healthy local stack.

## Daily local development

From the repository root, with Docker Desktop running:

Use Supabase CLI **2.114.0** for the generated config and verified service-image versions. The offline Python check requires Python 3.11 or newer (stdlib tomllib). Reopen the VS Code terminal after installing Scoop/Docker if their executables are not on PATH; this repair made no permanent PATH changes.

```powershell
python scripts/check-local-supabase-migrations.py
supabase start
supabase status
supabase migration list --local
supabase test db --local
supabase db lint --local --schema public --fail-on error
```

Local API: http://127.0.0.1:54321

Studio: http://127.0.0.1:54323

Mail testing: http://127.0.0.1:54324

PostgreSQL: localhost port 54322. Obtain local credentials privately from status; never commit them.

Use `supabase stop --project-id pmosense-local` to stop only this stack while retaining its data. Do not use --no-backup unless you explicitly intend to discard this local volume.

### Reset gate

The reset performed during this task was gated by Docker inspect (project/workdir/volume/port) and an exact zero-row query over auth.users, profiles, lifestyle recommendations, nutrition food logs, fitness logs and screening assessments. The command was `supabase db reset --local`; no remote URL or linked flag was supplied.

A reset is destructive even locally. Before any future `supabase db reset --local`, inspect `supabase_db_pmosense-local` and confirm its labels match project `pmosense-local`, its workdir is this checkout, its database port is local 54322 and its mounted volume is `supabase_db_pmosense-local`. Inspect the local rows and confirm that any local development data can be discarded. Never substitute --linked or a hosted --db-url. No reset should be performed against an unknown target.

### Application environment separation

Starting local Supabase does not change the application environment files. Existing cloud/Azure settings are untouched. Do not run application write tests with the current cloud credentials.

Use separate ignored local development environment values:

- Django: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_JWT_SECRET (when HS256 is used), and a local DATABASE_URL/SQLite configuration. Every backend Supabase client must use the local project.
- Web: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
- Mobile: EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, plus the development Django URL.

Only use the local publishable/anon key in frontend settings. Keep the service-role key server-side. Android emulators use 10.0.2.2 to reach the host; physical devices require the development machine's LAN address. Ensure the app's Supabase URL and JWT issuer agree. No .env file, app cloud default or Azure setting was changed by this repair.

## Remaining local-versus-production differences

- Local schema derives from verified repository definitions, not a production dump. Production parity is not claimed; no live schema, migration history or patient records were pulled.
- The local database starts empty; historical clinical exports are excluded and tests roll back synthetic fixtures.
- Migration version IDs differ by the recorded map. Existing cloud migration metadata must not be rewritten automatically.
- Explicit local grants restore the access intended by repository policies under the new CLI defaults. They have not been applied to production.
- Optional analytics/Vector is disabled locally for Windows Docker compatibility. Hosted log aggregation, external SMTP/OAuth, production storage contents, cloud network policies, Azure deployment and production extensions/configuration are not reproduced.
- The local security advisor reports the existing mutable-search-path warning on migrate_legacy_food_allergies. It remains documented for a separately reviewed function-hardening change.
- The unchanged snapshot contains pre-existing defaults (including clinical/profile defaults) that may differ from the hosted database. This repair does not invent replacement clinical defaults or change recommendation safety rules.
- Phase 1's table definitions and fixes are preserved. All uncommitted Phase 2 mobile/backend changes present before this task remain untouched.
- Live application-to-local end-to-end testing requires separate local credentials and explicit local environment setup; it is distinct from the SQL/RLS verification performed here.
