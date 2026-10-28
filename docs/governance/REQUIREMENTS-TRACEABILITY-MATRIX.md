# Requirements Traceability Matrix (Gate 0 seed)

Date 2026-10-28. Sources: directive v4 (chat), `docs/AI/AGENTS.md`, V1 inventory. The 12-month plan docx and DENTRA(9).pdf are **MISSING**, so P-priorities below are taken from the directive text and marked PROPOSED. Test column = planned test; **no requirement is TESTED yet**.

| ID | Requirement | Source | Prio | V1 evidence | V2 state | Planned test | Status |
|---|---|---|---|---|---|---|---|
| R-X-01 | Tenant/branch isolation on every query, storage, cache, queue | v4 §1B | P0 | n/a | IMPLEMENTED (reported) | existing 22 tenant tests + new per-slice negatives | rerun pending |
| R-X-02 | Dev-only auth harness; never active in production | v4 §3 1C.1 | P0 | n/a | MISSING | env-guard test: fails to boot harness when `APP_ENV=production` | PROPOSED |
| R-X-03 | Safe test DB (explicit allowlist, not hostname fragments) | v4 §10 | P0 | n/a | PARTIAL (`tests/TestCase.php:19-90`) | guard unit tests incl. unknown host | PROPOSED |
| R-M1-01 | 5 roles: System Admin, Clinic Admin, Dentist, Reception/Billing, Patient | v4 §2 | P0 | users.role (4) | MISSING | capability matrix test | PROPOSED |
| R-M1-02 | Staff memberships scoped by tenant+branch | v4 §2 | P0 | n/a | IMPLEMENTED (models) | BranchIsolationTest | rerun pending |
| R-M1-03 | System Admin cannot read clinical data | AGENTS permission matrix | P0 | n/a | UNVERIFIED | negative tests | PROPOSED |
| R-M2-01 | Dentist availability + conflict-free booking | v4 §2 M2 | P0 | doctor_weekly_schedules | MISSING | concurrent booking race | PROPOSED |
| R-M2-02 | Fixed-time and open-time appointments | v4 | P0 | scheduling_type enum | MISSING | model tests | PROPOSED |
| R-M2-03 | Walk-ins | v4 | P0 | queue_type walk_in | MISSING | queue test | PROPOSED |
| R-M2-04 | Reschedule/cancel with audit | v4 | P0 | statuses | MISSING | state machine | PROPOSED |
| R-M2-05 | Branch timezone awareness | v4 | P0 | not seen | MISSING | DST/UTC tests (Asia/Manila) | PROPOSED |
| R-M2-06 | Reminders/recalls linked to appointments | v4 | P1 | cron_email_worker | PARTIAL | reminder tests | PROPOSED |
| R-M3-01 | Check-in and waiting queue | v4 M3 | P0 | queue_tickets | MISSING | transition tests | PROPOSED |
| R-M3-02 | Dentist assignment | v4 | P0 | patient_assignments | MISSING | policy tests | PROPOSED |
| R-M3-03 | Visit start/complete traceable to appointment | v4 | P0 | patient_visits | MISSING | traceability test | PROPOSED |
| R-M4-01 | Patient registry: search, duplicates, sensitive-field visibility, audit | v4 1C.2 | P0 | staff_create_patient | PARTIAL | cross-tenant/branch/duplicate | PROPOSED |
| R-M4-02 | Dentist-entered notes with immutable amendments | v4 | P0 | clinical_note_amendments | MISSING | amendment trail | PROPOSED |
| R-M4-03 | Odontogram, tooth-level charting | v4 | P0 | workspace-odontogram.js | MISSING | patient-switch isolation | PROPOSED |
| R-M4-04 | Secure clinical attachments/X-ray (dentist-owned reading) | v4 | P0 | visit_attachments | PARTIAL | BOLA, MIME, signed URL | PROPOSED |
| R-M5-01 | Itemized charges, partial payments, installments, receipts | v4 M5 | P0 | invoices, ortho_* | MISSING | money/idempotency | PROPOSED |
| R-M5-02 | Clinical billing separated from subscription billing | v4 | P0 | n/a | by design | schema review | PROPOSED |
| R-M6-01 | Local patient portal (guardian aware) | v4 M6 | P0 (Stage 3) | households | PARTIAL | ownership tests | PROPOSED |
| R-M6-02 | Installable PWA, not fully offline | v4 | P1 | manifest.json | MISSING | Lighthouse/E2E | PROPOSED |
| R-S2-01 | Real OIDC code+PKCE S256 (Xoftware) | v4 Stage 2 | P0 | n/a | PARTIAL (callback present) | two-service E2E | FUTURE |
| R-S2-02 | Signed entitlements; webhook = notification only | v4 Stage 2 | P0 | n/a | PARTIAL; direct write exists `WebhookController.php:105-150` | assertion fetch tests | FUTURE |
| R-S3-01 | Rules-first goal→option explorer, dentist-reviewed catalog | v4 Stage 3B | P0 | n/a | MISSING | safety suite (v4 §9) | FUTURE |
| R-S3-02 | 2D Smile Studio, labeled simulated | v4 3C | P0 | n/a | MISSING | E2E + labeling | FUTURE |
| R-S3-03 | Separate simulated vs real progress histories | v4 3D | P0 | n/a | MISSING | no-mix invariant tests | FUTURE |
| R-S3-04 | No autonomous diagnosis/X-ray AI | AGENTS/v4 | hard | n/a | none present | content tests | enforced by scope |
| R-S4-01 | RA 10173 privacy review, retention, consent | v4 Stage 4 | P0 | dataPrivacy.php (V1 page) | PARTIAL (`PrivacyAndDataRetentionTest`) | review | FUTURE |

Open: map each ID to final plan IDs once the 12-month plan docx is available.
