# DENTRA V2 — Legacy V1 Visual Inspection Data-Safety Containment Report

**Document ID:** `SEC-V1-001`  
**Phase:** `S1-07.1B` — Master Responsive Visual QA & Security Containment Gate  
**Status:** `CONTAINED / ISOLATED`  
**Date:** `2026-10-30`  
**Classification:** Internal Security & Clinical Privacy Audit (Zero PHI / Zero Credentials)

---

## 1. Executive Summary

During an ad-hoc visual inspection of the Legacy V1 reference application (`/home/zendrick/projects/ProjectClinic - Copy`) prior to `S1-07.1B`, a temporary PHP 8.2 Apache container (`projectclinic_legacy_web`) was started on `127.0.0.1:8090`, the SQL dump `database/clinic_db (1).sql` was imported into a `clinic_db` schema inside the local development MySQL container (`dentra-s0-mysql`), local `dentra_tester` privileges were granted across schemas, two account password hashes in the imported `clinic_db.users` table were updated for local login, and nine browser screenshots of the Legacy V1 interface were captured.

Under the **DENTRA V2 Fail-Closed Clinical Privacy and Data-Safety Policy**, any unverified SQL dump from a legacy repository must be treated as **potentially real / non-synthetic personal data** unless proven 100% synthetic. Immediately upon opening `S1-07.1B`, the containment protocol was executed as the mandatory first gate before any frontend or QA work proceeded.

---

## 2. Metadata-Only Data Classification (Zero-PII Inspection)

To classify `clinic_db` without querying, displaying, or logging any names, email addresses, phone numbers, residential addresses, or clinical notes, a strictly aggregate metadata query was executed against `clinic_db`:

| Metric | Aggregate Value | Classification Impact |
| :--- | :--- | :--- |
| `clinic_db.users` Total Rows | `31` | Contains `22` patient-role rows and `9` staff/doctor/admin-role rows |
| RFC 2606 Reserved Safe Domains (`.test`, `.example`, `.invalid`, `.localhost`) | `0` | Zero rows use guaranteed RFC 2606 synthetic domains |
| External / Non-RFC-2606 Email Domains | `31` | All `31` rows use external email domain patterns |
| User Record Creation Timestamp Span | `2025-12-08` to `2026-09-16` | Historical multi-month creation span |
| `clinic_db.appointments` Total Rows | `111` | Scheduled dates span `2026-07-15` to `2027-02-18` |

### Classification Verdict
- **Classification:** **POTENTIALLY REAL / NON-SYNTHETIC DATA (`HIGH PRIVACY CAUTION`)**
- Because `0` of `31` user records use RFC 2606 reserved synthetic domains, all records and screenshots derived from `clinic_db` are classified as potentially sensitive data and are strictly prohibited from Git commits, test fixtures, documentation, or visual acceptance packs.

---

## 3. Containment & Isolation Actions Executed

1. **Runtime Termination (`projectclinic_legacy_web`):**
   - Stopped the Legacy V1 web container (`docker stop projectclinic_legacy_web`).
   - Verified `127.0.0.1:8090` is closed and unreachable.
   - Preserved stopped container `af818fbd052d` and `clinic_db` in place for owner forensic review without destructive deletion.

2. **Database Privilege Isolation (`dentra-s0-mysql`):**
   - Executed `REVOKE ALL PRIVILEGES ON clinic_db.* FROM 'dentra_tester'@'%'; FLUSH PRIVILEGES;`.
   - Verified via `SHOW GRANTS FOR 'dentra_tester'@'%'` that the DENTRA V2 application/test database user (`dentra_tester`) holds privileges **exclusively** on `` `clinic_v2_testing`.* `` and has zero access to `clinic_db`.
   - Verified `TestDatabaseSafetyGuard` enforces connection exclusively to `clinic_v2_testing`.

3. **Artifact & Worktree Quarantine:**
   - Removed all `9` Legacy V1 screenshots (`legacy-v1-*.png`) from the DENTRA V2 Git worktree (`docs/ui/legacy_v1_visuals/` deleted from worktree; verified `git status` shows zero Legacy V1 files in repository).
   - Moved all Legacy V1 screenshots, helper scripts (`capture_legacy_views.js`, `capture_legacy_staff.js`, `Dockerfile.legacy`, `legacy_clinic_config.php`), and the inspection markdown file out of active directories into an access-restricted quarantine folder (`chmod 700`):
     `/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/quarantine_legacy_v1_20261030/`
   - Deleted temporary session cookie file `/tmp/legacy_cookies.txt`.

4. **Read-Only Source Repository Verification:**
   - Verified `/home/zendrick/projects/ProjectClinic - Copy` was never modified (`git status` / file timestamps intact; all runtime overrides had been mounted from `/tmp` into the container).

---

## 4. Ongoing Guardrails

- **No Legacy V1 Runtime Execution:** The Legacy V1 runtime container (`projectclinic_legacy_web`) must remain stopped unless explicitly authorized by the system owner with a sanitized synthetic database.
- **No Cross-Schema Grants:** `dentra_tester` must never be granted privileges outside `clinic_v2_testing`.
- **100% Synthetic Visual QA Evidence:** All DENTRA V2 Playwright tests and visual contact sheets use exclusively disposable synthetic records (`@synthetic.example`, `SYNTH-QA-*`) created inside `clinic_v2_testing`.
- **Sanitized Reporting:** Zero PII, zero patient names from `clinic_db`, and zero credentials or password hashes are recorded in this report or any repository file.

