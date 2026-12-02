# Migration Dry-Run Report (Synthetic Schema-Exact Fixture)

**Target Tenant:** `dominguez-dental-aesthetic` (`Dominguez Dental Aesthetic`)  
**Mode:** `--dry-run --sanitize --json` (NO real patient PHI used; NO live DB writes)  
**Command:** `php artisan dentra:migrate-legacy --source=/tmp/phase8_synth_dryrun/synth_phase8.sql --attachments-root=/tmp/phase8_synth_dryrun/att --tenant=dominguez-dental-aesthetic --dry-run --sanitize --json`  
**Batch ID:** `MIG-20261202215359-7db11a84`  
**Source Fixture SHA-256:** `7db11a84c941d1c3189d9d0b568b53e84c0763670c2adb2f8dcd688204a24f4f` (`27,567` bytes, `24` parsed tables)

## 1. Dry-Run Outcome Summary
- `dry_run`: `true`
- `reconciled`: `true`
- `conflicts`: `[]` (`0` conflicts)
- `crosswalk_count`: `0` (verified post-run DB counts inside `dominguez-dental-aesthetic`: `patients=0`, `appointments=0`, `invoices=0`, `legacy_id_crosswalks=0`, `notifications=0`)
- Synthetic fixture `/tmp/phase8_synth_dryrun` removed immediately after run.

## 2. Anomaly & Rule Verification Summary

| Anomaly Code | Count | Verification |
|---|---:|---|
| `UNIVERSAL_TOOTH_CONVERTED` | `1` | Unambiguous Universal tooth `'19'` converted cleanly → FDI `36` |
| `NON_FDI_TOOTH_NUMBER` | `2` | Ambiguous `'2'` & invalid `'2000'` preserved on ledger without odontogram guess |
| `ATTACHMENT_FILE_MISSING_ON_DISK` | `2` | Missing Aug 27 synthetic manifests (`#1`, `#2`) explicitly flagged |
| `DOCTOR_SCHEDULE_NON_DOCTOR_SKIPPED` | `1` | Non-doctor staff (`id=6`) schedule row skipped |
| `LEGACY_APPOINTMENT_TOKENS_EXCLUDED` | `1` | `363` hashed tokens excluded |
| `LEGACY_PUSH_SUBSCRIPTIONS_EXCLUDED` | `1` | `8` origin-bound WebPush rows excluded |
| `LEGACY_EMAIL_JOBS_EXCLUDED` | `1` | `331` historical email jobs excluded |
| `LEGACY_EMAIL_DELIVERIES_EXCLUDED` | `1` | `128` email delivery telemetry rows excluded |
| `LEGACY_NOTIFICATIONS_OWNER_DECISION` | `1` | `976` legacy bell notifications excluded |

**Result:** **PASS**
