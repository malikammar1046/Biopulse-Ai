# Mobile Phase 1 Stabilization

Date: November 9, 2026 (Asia/Karachi)

Scope: the seven Phase 1 tasks from the Mobile App State & Progress Report. Changes remain in the working tree; no commit, deployment, hosted migration, or hosted clinical-data operation was performed.

## Completed tasks

| Task | Implementation |
| --- | --- |
| Preserve current work | Captured the existing Git status, binary tracked diff, SHA-256 manifest, and archive of 101 modified/untracked files in ignored `scratch/phase1-recovery-2026-11-09/`. Starting HEAD: `b53fafcb402fa75f9ffd12f57e09eea0a7ce5dd6`. The archive passed an integrity check. Existing backend and Supabase files match their starting hashes. |
| Reproducible dependency/build baseline | Aligned React Native to 0.76.9, matching installed Expo SDK 52 metadata. Declared vector icons and file-system dependencies directly; installed SDK-compatible SecureStore and development-client packages. Updated the mobile lockfile. Added mobile setup/check commands and an offline test runner. |
| Remove misleading clinical behavior | Removed sample demographics, body measurements, dates, symptoms, and lifestyle selections from onboarding state, screen fallbacks, payload defaults, and profile-reader fallbacks. New-profile SQL defaults are excluded from draft questionnaire hydration. Required selections are explicit; no-symptom answers must be confirmed. Clinical summary displays verified user observations and accepts a legitimate zero probability. PDF controls explain that export is unavailable instead of claiming a file was generated. |
| Account isolation | Account-keyed private providers synchronously remount health/onboarding state and screen-local forms. Draft hydration has cancellation guards. Pathway switching clears the old result/history immediately and ignores superseded responses. Cached authentication profiles follow the active session account/token. Queued mutations ignore responses after their owner is gone. |
| Repair navigation | Reports now opens the existing screening route. Security, Support, and About routes exist. Security offers the existing password-reset email operation and device sign-out. Support contains troubleshooting and links to existing help; it does not invent a contact or pretend to submit a ticket. |
| Session and mutation failures | Native persistence stores only the refresh token in SecureStore and migrates/removes legacy plaintext credentials. Browser authentication uses tab-scoped sessionStorage. Restoration never publishes an expired session after failed refresh. Foreground/periodic refresh is deduplicated and guarded against logout/account-switch races. Profile, notification preferences/read status, report deletion, water totals, appointment mutations, and cycle settings publish local changes after successful persistence. Medication/care-circle additions no longer insert temporary successful records first. Onboarding completion preserves its draft when profile persistence fails. Report deletion clears/reloads associated lab observations. |
| Meaningful regression checks | Replaced stale pathway and OCR icon-string assertions with actual handler execution. Added behavior tests for sessions, credential migration, account switching, mutation failures, hydration defaults, draft preservation, report notifications, verified clinical-summary rendering, and route/configuration integrity. |

## Validation

- `npm run type-check --prefix apps/mobile`: passed.
- `npm run test:offline --prefix apps/mobile`: 264 tests passed, plus 8 deterministic OCR tests passed; 272 total, no failures.
- `npm run check:expo --prefix apps/mobile`: dependencies match Expo SDK 52's local bundled version map. Expo reported that networking was disabled, so this was local SDK compatibility validation.
- `npm run bundle:check --prefix apps/mobile`: Android and iOS Hermes bytecode and web bundle export passed. Output is ignored under `apps/mobile/.audit-bundle/`.
- `git diff --check`: passed for the changed mobile/root setup files.
- The recovery archive is valid; hashes confirm pre-existing backend and database changes were preserved.

The first Hermes export failed because the sandbox denied a temporary bytecode-file write. The export succeeded when rerun with approved access. This was not a source compilation error.

## Commands

From the repository root:

```powershell
npm run dev:mobile
npm run check:mobile
npm run check:expo --prefix apps/mobile
npm run bundle:check --prefix apps/mobile
```

The offline runner deliberately excludes the live portions of `phase1LabOcrIntegration.test.mjs`, which authenticate and mutate local database records. It separately runs that file's eight deterministic cases. Existing architecture/source-text tests still coexist with the new behavioral checks; their names do not establish native-device or production acceptance.

## Configuration behavior

- Development allows HTTP for local Django/device integration.
- Production explicitly requires HTTPS backend/Supabase URLs and a public Supabase key, and disables Android cleartext traffic. Configure these through the intended production build environment before an EAS production build.
- Native cold-start restoration exchanges the securely stored refresh token for a session. It does not reuse a plaintext cached access token.
- Browser sessions end with the browser tab's session storage. Old localStorage authentication is discarded.
- Installing the new native modules requires a new development/release binary when using a custom native build; a previously installed binary is not updated by editing JavaScript alone.
- SecureStore implementation follows the [Expo SecureStore API](https://docs.expo.dev/versions/latest/sdk/securestore/). Package versions were selected from this repository's installed SDK 52 compatibility map.

## Explicitly outside Phase 1

- Real binary PDF download, saving, and sharing: Phase 2. The old mobile service's JSON expectation still needs alignment with the backend's PDF response before enabling export.
- Live OCR/model/database acceptance and physical Android/iOS journeys: Phase 2. Hermes export validates bundling, not an installed native application.
- Hosted migration reconciliation, clinical-data review, push delivery, provider-confirmed appointments, full profile editing, account deletion, ultrasound, digital twin, and complete meal-plan management remain in the later roadmap.
- Existing persisted records were not rewritten or purged. Historical observations must not be assumed to be corrected merely because new sample defaults were removed.

Phase 1 stabilizes the implementation baseline. It does not certify the application for production or clinical use.
