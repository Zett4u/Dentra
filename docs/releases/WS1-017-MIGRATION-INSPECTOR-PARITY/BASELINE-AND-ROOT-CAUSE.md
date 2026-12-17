# WS1-017 — Baseline & Root Cause Analysis

## 1. Repository Baseline Verified

| Repository / Worktree | Branch | HEAD Commit | Working Tree | Modification Policy |
|---|---|---|---|---|
| `/home/zendrick/projects/Clinic` | `feature/dentra-notification-center` | `3b8ad96dd09aa07d174a9857ad89028c7dda1f99` | 214 dirty/untracked entries | Preserved untouched |
| `/home/zendrick/projects/Clinic-ui-release` | `release/dentra-staging-ui-consolidated` | `be1b76257e49eca4fcf121cdbecd270d2672e2fc` | Clean (`0` dirty) | Protected reference — untouched |
| `/home/zendrick/projects/Clinic-ws1-017` | `fix/ws1-017-migration-inspector-parity` | Branched from `be1b76257e49eca4fcf121cdbecd270d2672e2fc` | Isolated WS1 fix branch | Authorized local WS1 target |

Governance records inspected:
- `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/START-HERE.md`
- `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/04-Governance/Definition-of-Done.md`
- `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/03-Shared-Integration/Change-Requests/CR-2026-12-16-04-dentra-migration-inspector-table-86-parity.md`
- `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/03-Shared-Integration/Change-Requests/CR-2026-12-16-01-dentra-tenant-27-selective-migration-support.md`
- Note: `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Dashboard.md` was observed empty (`0` bytes), and neither `/home/zendrick/projects/Clinic/docs/Definition-of-Done.md` nor `/home/zendrick/projects/Clinic-ui-release/docs/Definition-of-Done.md` exists inside the app repos (the hub policy lives at `04-Governance/Definition-of-Done.md`).

## 2. Reproduction on Unmodified `be1b76257e49`

Running the targeted acceptance suite on `/home/zendrick/projects/Clinic-ws1-017` prior to any code edits:

```bash
php -d memory_limit=512M artisan test --filter="DentraFullMigrationEngineering|DentraStagingToProductionMigration|Phase7DominguezMigration|Slice7LegacySqlMigration"
```

Observed output: **`19 failed, 14 warnings (430 assertions)`** (note: in PHPUnit 11 `artisan test` with stderr test audit logs, the 14 non-failing tests reported exit `0` per test / `14 warnings`; running `vendor/bin/phpunit` directly reports clean `OK`):
- `DentraFullMigrationEngineeringTest`: **`4/4` failed**
- `DentraStagingToProductionMigrationTest`: **`15/18` failed** (every database-executing test calling `DentraStagingToProductionMigrationService::execute*` hit `assertKnownSchema()` at `DentraMigrationIntegrityInspector.php:253`)
- Failing exception verbatim:

```text
RuntimeException: Unclassified schema table(s) detected (fail-closed schema guard): appointment_reschedule_requests
at app/Domains/Security/Services/DentraMigrationIntegrityInspector.php:253
```

## 3. Root Cause & WS2 Assumption Correction

1. **Schema Drift Cause:** DENTRA-057/059 patient email rescheduling added migration `2026_12_15_000002_create_appointment_reschedule_requests_table.php` (followed by additive column migrations `2026_12_16_000001_add_requested_time_to_appointment_reschedule_requests_table.php` and `2026_12_16_000002_support_open_time_reschedule_requests.php`), creating base table #86 (`appointment_reschedule_requests`).
2. **Inspector Lag:** `DentraMigrationIntegrityInspector::PERSISTENT_TABLES` was not updated from 68 to 69 entries, so `assertKnownSchema()` intentionally aborted before any re-keying or migration step could run.
3. **Critical Nullability Discovery vs WS2 Draft Note:** WS2 planning note `WS1-INSPECTOR-ACCEPTANCE.md` suggested `['appointment_reschedule_requests', 'patient_id', 'patients', true, true]` (nullable = `true`). Direct inspection of `2026_12_15_000002_create_appointment_reschedule_requests_table.php:17` confirmed:
   `$table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();`
   Therefore `patient_id` is strictly **`NOT NULL`** (`nullable = false` in `FOREIGN_KEY_RULES`), ensuring `patient_id = 0` or `NULL` cannot bypass orphan checks.
4. **Cross-Branch Gap Identified:** Existing `FOREIGN_KEY_RULES` `$sameTenant = true` checked `c.tenant_id != p.tenant_id` but did not verify that `appointment_reschedule_requests.branch_id` matches parent `appointments.branch_id` or that `appointment_reschedule_requests.patient_id` matches parent `appointments.patient_id`. Both checks were added explicitly in `verifyRelationalIntegrity()`.
