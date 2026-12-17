# WS1-019 — WS1-017 Integration & Strict Messenger Exclusion Verification

## 1. WS1-017 Commit Integration

`fix/ws1-019-rescheduling-blocker-closure` (`1963c74f51c9`+) is branched directly on top of the verified `WS1-017` (`CR-2026-12-16-04`) commits atop baseline `be1b76257e49eca4fcf121cdbecd270d2672e2fc`:

- `8d32f800222454097ba0e82801302e67d062a69d` — Registers `appointment_reschedule_requests` in `DentraMigrationIntegrityInspector::PERSISTENT_TABLES` (`69` persistent, `16` ephemeral, `1` system = `86` total tables), adds all 4 `NOT NULL` FK rules (`tenant_id`, `branch_id`, `appointment_id`, `patient_id`), cross-branch/patient-appointment guards in `verifyRelationalIntegrity()`, and fail-closed missing-table detection in `assertKnownSchema()`.
- `d1d769f06e737da536942e72ad54d8df9e816ae1` — Updated WS1-017 full-suite test report and review checklist.

Verified in WS1-019 full PHPUnit run: `DentraFullMigrationEngineeringTest` (`5/5`) and `DentraStagingToProductionMigrationTest` (`18/18`) pass cleanly (`0` failures).

## 2. Strict Messenger Exclusion (`feat/patient-clinic-messenger`)

Checked `git ls-files` and `git diff be1b76257e49..HEAD` on `fix/ws1-019-rescheduling-blocker-closure`:
- **Zero** Messenger database migrations (`*messenger*` absent under `database/migrations/`).
- **Zero** Messenger routes, pages, SSE gateway changes, controllers, or `LocalMessengerService` / domain services from `feat/patient-clinic-messenger` included. (Only pre-existing notification channel stubs `App\Domains\Notification\{Drivers,Providers}\*Messenger*` present in baseline `be1b762` exist.)
- Worktree `/home/zendrick/projects/Clinic-messenger` (`feat/patient-clinic-messenger`), `/home/zendrick/projects/Clinic-ui-release` (`be1b762`), and `/home/zendrick/projects/Clinic` (`214` dirty entries) remain untouched.
