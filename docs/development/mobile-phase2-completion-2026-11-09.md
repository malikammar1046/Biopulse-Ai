# Mobile Phase 2 — implementation and local acceptance

Date: 2026-11-09. Scope: finish lab/OCR assessment workflows, real PDF export,
recommendation/adherence reliability, and the associated mobile database contracts.

## Result

The Phase 2 implementation is complete and its service journeys pass against the
isolated local Django, real models, Supabase Auth, Storage and PostgreSQL services.
Android Expo Go acceptance additionally confirms authentication, account switching,
native PDF sharing and the saved-lab Tier 2 retry. This is not a production release
or exhaustive device certification. Hosted database changes were not executed.

## Completed behavior

| Area | Implemented result |
| --- | --- |
| Manual labs | Both pathways save verified results before inference. A failed model request leaves the report intact. Unchanged retries reuse the saved report; edits update that report. |
| OCR | Extracted values remain quarantined until reviewed. Edited confirmation uses atomic report RPCs. Verification/readback and cascade deletion pass against PostgreSQL. |
| Screening recovery | Screening Progress can run Tier 2 from saved verified labs without uploading or persisting another report. Cold model requests have a 90-second assessment timeout. |
| Lab mapping | Strict numeric parsing, supported units and pathway-specific fields. Correct IU/L versus mIU/L conversions. Unsupported/free-testosterone-only observations stay saved and are excluded explicitly from inference. |
| Recommendations | Forced refresh supersedes older in-flight reads. Account changes invalidate pending data. |
| Adherence | Exceptions unlock controls; ambiguous write outcomes retain the retry identity. Cache invalidation covers reads that race writes. App resume advances the local day. Invalid aggregate totals are rejected. |
| PDF | Authenticated binary download, MIME/signature/size checks, safe filenames, real browser save/share and native private-cache sharing using expo-sharing 13.0.1. Session switches discard pending exports and clean private files. No success claim that a receiving app saved the file. |
| PDF data | Select the profile's actual pathway; use verified report children only; join report dates from parents. Escape dynamic markup. Fail export when required sources cannot be retrieved. Unknown ranges remain “Needs review”; lower/higher influences are labeled correctly; unprovided factors are omitted. |
| Notifications | Verified report status matches the real report schema. In-app notification storage and persistent read state work for both accounts. |
| Backend persistence | Model output RPC uses the backend service identity. Authenticated patients still cannot execute that RPC or insert assessment outputs. |
| Native presentation | Correct BMI category on review, wrapping for clinical-summary factors/empty labs, and a male Tier 2 label that includes labs. |

## Database contract repair

Only the isolated local project was changed. The existing pending
`20261103000000_secure_report_persistence.sql` was applied locally, followed by
the new additive `20261109000000_mobile_observations_and_notifications.sql`.
The latter supplies `patient_metric_observations` and `user_notifications`, their
indexes, grants, finite-number constraint and owner-scoped RLS. It does not rewrite
historical clinical records. The local migration inventory now contains 22 entries.

Sequential report compatibility writes are allowed only for local missing-RPC
404/405 responses. Permission/server failures cannot silently fall back to partial
multi-request writes. Malformed RPC success responses are reported as unconfirmed.

The hosted contract remains **unverified**. Run the read-only
`scripts/hosted-mobile-contract-preflight.sql` against the deliberately selected
hosted project and compare its output with the two report RPCs, service-only
assessment RPC, observation/notification tables and adherence contracts. Review
column types, constraints, RLS and grants before preparing a hosted-specific
additive repair. Do **not** push this checkout's reconstructed local baseline or
migration history to a hosted database. No hosted credentials or patient records
were used for acceptance.

## Verification evidence

| Check | Result |
| --- | --- |
| Mobile TypeScript | Passed |
| Installed SDK dependency compatibility | Passed using Expo's installed/offline compatibility map |
| Offline mobile suites | 273 general cases + 8 deterministic OCR cases passed |
| Production bundle exports | Android and iOS Hermes, plus web, passed |
| Local SQL tests | 95 cases across schema, adherence and mobile contract suites passed |
| Migration provenance check | 22 ordered entries; historical-file provenance and local isolation passed |
| Live full-stack baseline | 22 HTTP/auth/storage/RLS checks passed |
| Actual mobile service lab/model/PDF journey | 13 checks passed; both female and male pathways |
| Live adherence journey | 15 checks passed, including concurrent idempotent retries, revision conflicts, rollback and diary reconciliation |
| Live mobile notifications | Both pathways synchronized real verified-report alerts and persisted read state |
| Backend targeted suites | OCR extraction, PDF, Tier 2, saved plans, adherence and persistence/security suites passed; see commands below for reproducible coverage |
| PDF visual QA | Both synthetic summaries rendered and reviewed as page images; pagination, unknown-status colors and influence labels corrected |

The model outage in the service acceptance harness is deliberately injected at the
Tier 2 HTTP boundary. Saving, readback, subsequent successful model inference and
PostgreSQL persistence all use real services. Other offline tests use controlled
fixtures, so their names alone do not establish physical-device coverage.

### Android observations

Connected authorized Infinix X6731, Android Expo Go 2.32.20 for SDK 52:

- Female synthetic account login and clinical summary loaded.
- Export opened the native Android chooser. It was cancelled; no recipient was
  selected and no external message was sent.
- Logout returned to login; the male synthetic account loaded its own hypogonadism
  Tier 2 dashboard, rather than the previous female account's state.
- Screening Progress showed verified Tier 2 labs and its saved-lab action. Running
  it completed a real male Tier 2 request, refreshed the store, and displayed
  “Screening updated using your saved verified labs.”
- USB reverse forwarding is required for ports 8081, 8000 and 54321. Loss of that
  forwarding caused native network failures; restoring it restored requests.

Device checks ended with the local synthetic male account active. Synthetic
records were kept in the isolated local database for review. Existing user records
were not intentionally edited or deleted by the acceptance scripts.

## Reproduce

Start the guarded local services as documented in `local-fullstack-setup.md`.
Use only the marked `.invalid` synthetic fixtures in ignored scratch storage.

```powershell
npm run type-check --prefix apps/mobile
npm run test:offline --prefix apps/mobile
npm run bundle:check --prefix apps/mobile
supabase test db
backend/venv/Scripts/python.exe scripts/check-local-supabase-migrations.py
node scripts/verify-mobile-phase2.mjs
node scripts/verify-mobile-phase2-notifications.mjs
backend/venv/Scripts/python.exe -B scripts/verify-local-adherence.py
backend/venv/Scripts/python.exe scripts/verify-mobile-phase2-pdf.py
backend/venv/Scripts/python.exe scripts/verify-mobile-phase2-pdf.py --http
backend/venv/Scripts/python.exe -B scripts/local-dev.py test apps.health.tests.test_pdf_export apps.health.tests.test_mobile_phase2_pdf apps.health.tests.test_ocr apps.intelligence.tests.test_persistence_and_auth_security apps.intelligence.tests.test_tier2_partial_assessment apps.intelligence.tests.test_tier2_comprehensive_flow apps.intelligence.tests.test_mobile_saved_plan apps.intelligence.tests.test_recommendation_adherence
```

QA PDFs, page images and results are under ignored `scratch/phase2-acceptance`.
The starting dirty workspace archive is under ignored
`scratch/phase2-recovery-2026-11-09`. No commit or deployment was created.

## Remaining release acceptance and later scope

- Physical iOS acceptance and standalone Android/iOS development/release binaries
  were not available. Hermes export and Expo Go do not certify those binaries.
- The native OCR document/camera picker, every manual-entry interaction, receiving
  app file-save behavior and exhaustive offline/background interruptions still
  require a broader device acceptance pass. Their service contracts are tested.
- Hosted schema preflight, hosted-specific migration review and deployed service
  validation remain a separate release task.
- Remote APNs/FCM push, provider-confirmed appointments, account deletion,
  ultrasound/digital twin and other Phase 3 features remain outside Phase 2.
- Historical defaults and pre-existing clinical data are not retroactively
  validated by these implementation changes.
