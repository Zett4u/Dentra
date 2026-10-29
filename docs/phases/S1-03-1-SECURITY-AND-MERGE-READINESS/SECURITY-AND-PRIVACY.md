# DENTRA V2 — S1-03.1 / S1-03.2 Security Review, Corrections and Merge Readiness: Security and Privacy

**Phase Document ID:** `PHASE-S1-03.1-SECURITY-AND-PRIVACY`  
**Date:** 2026-10-29  
**Author:** Application Security Engineer, DevSecOps Lead, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Backup Archive Manifest Audit & S1-03.2 Containment

All archive manifests were inspected strictly using `tar -ztvf` metadata listing without extracting, reading, or displaying sensitive file contents. In **S1-03.2**, immediate filesystem containment (`chmod 700` on parent brain and `scratch/` directories, and `chmod 600` on all archive files) was executed and verified.

| Archive Filename | Location | Pre-S1-03.2 Mode | Post-S1-03.2 Mode | Sensitive Entries in Manifest | Risk & Containment Status |
|---|---|---|---|---|---|
| `worktree-backup-pre-sprint0.tgz` | `.gemini/.../5958595e.../scratch/` | `0644` (`-rw-r--r--`) | **`0600` (`-rw-------`)** (dir `0700`) | `./database/database.sqlite` (`167,936` B), `./database/local.sql` (`40,032` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Pending owner-approved `shred -u` |
| `clinic-worktree-20261028-082915.tgz` | `.gemini/.../9b683d97.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./.env` (`3,048` B), `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Contains `.env` & SQL/SQLite; pending owner-approved `shred -u` |
| `clinic-worktree-noenv-20261028-090255.tgz` | `.gemini/.../9b683d97.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Pending owner-approved `shred -u` |
| `clinic-worktree-noenv-s1-01.1-20261028-092811.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Pending owner-approved `shred -u` |
| `pre-s1-02-worktree-20261028-094216.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Pending owner-approved `shred -u` |
| `pre-merge-worktree-20261028-102505.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./.env` (`3,048` B), `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Contains `.env` & SQL/SQLite; pending owner-approved `shred -u` |
| `pre-s1-03-worktree-20261028-103422.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./.env` (`3,048` B), `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Contains `.env` & SQL/SQLite; pending owner-approved `shred -u` |
| `pre-s1-03-worktree-20261028-103429.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./.env` (`3,048` B), `./database/local.sql` (`40,032` B), `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` | **CONTAINED (`0600`)** — Contains `.env` & SQL/SQLite; pending owner-approved `shred -u` |
| `pre-s1-03.1-worktree-sanitized-20261028-112040.tgz` | `.gemini/.../5958595e.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | `./database/database.sqlite` (`167,936` B), `./storage/logs/laravel.log` (`616,098` B) | **CONTAINED (`0600`)** — Pending owner-approved `shred -u` |
| **`pre-s1-03.1-audit-worktree-sanitized-20261029.tgz`** | `.gemini/.../6370f918.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | **NONE (`0` `.env`, `0` `.sql`, `0` `.sqlite`, `0` `.log` files)** | **CLEAN / RETAINED** |
| **`pre-s1-03.2-worktree-sanitized-20261029.tgz`** | `.gemini/.../6370f918.../scratch/` | `0600` (`-rw-------`) | **`0600` (`-rw-------`)** (dir `0700`) | **NONE (`0` `.env`, `0` `.sql`, `0` `.sqlite`, `0` `.log` files)** | **CLEAN / RETAINED** |

### 1.1 Exposure Investigation & Secret Rotation Proposal
- **Git & Remote Exposure Check:** `git log --all --full-history --stat -- "*.tgz" "*.tar.gz" "*.bundle" ".env" "database/*.sql" "*.sqlite"` confirmed **zero commits** ever tracked or pushed any `.tgz` archive, `.bundle` file, `.env` file, `.sql` dump, or `.sqlite` file to `origin` (`https://github.com/Zett-xoftwarex/Dentra.git`).
- **Owner-Reviewed Secure Deletion & Retention Proposal (No Automatic Deletion Executed):**
  1. **Retain:** All `.bundle` Git checkpoints (`pre-s1-03.1-audit-20261029.bundle`, `post-s1-03.1-verified-20261029.bundle`, `pre-s1-03.2-20261029.bundle`, `post-s1-03.2-verified-20261029.bundle`) and sanitized worktree tarballs (`pre-s1-03.1-audit-worktree-sanitized-20261029.tgz`, `pre-s1-03.2-worktree-sanitized-20261029.tgz`), all locked at `0600` inside `0700` directories.
  2. **Propose Authorized Shredding (`shred -u -z -n 3`):** Upon owner approval, securely shred the 9 obsolete unredacted `.tgz` files in `5958595e.../scratch/` and `9b683d97.../scratch/`.
  3. **Flagged Secrets for Authorized Rotation:** Because 4 local scratch archives included `./.env` (and `worktree-backup-pre-sprint0.tgz` was mode `0644` on the local host prior to S1-03.2 containment), any secrets present in the workspace `.env` (specifically `APP_KEY`, `PATIENT_CRYPTO_KEY` / blind-index keys, `DB_PASSWORD`, `XOFTWARE_CLIENT_SECRET`, and `XOFTWARE_WEBHOOK_SECRET`) are **flagged for owner-authorized rotation** prior to any non-local staging or production deployment. No live credentials were automatically rotated.

---

## 2. Dentist Credentialing Audit (Section 2)

| # | Audit Verification Requirement | Implementation & Test Verification | Status |
|---|---|---|---|
| 1 | A dentist cannot verify their own profile | `DentistProfile::verify()` checks `(int) $verifier->id === (int) $this->user_id` -> `DENTIST_CANNOT_SELF_VERIFY`. Tested in `test_dentist_cannot_self_verify_credential`. | **VERIFIED** |
| 2 | Reception staff cannot verify dentists | `verify()` requires active `org_owner` or `admin` membership in `$this->tenant_id` -> `UNAUTHORIZED_CREDENTIALER`. Tested in `test_reception_staff_cannot_verify_dentist_credential`. | **VERIFIED** |
| 3 | Platform administrators cannot directly grant clinical standing | `verify()` blocks `$verifier->role === 'system'` -> `PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST`. Tested in `test_platform_admin_cannot_directly_grant_clinical_standing`. | **VERIFIED** |
| 4 | Verification requires an authorized clinic credentialing decision | Only an active `org_owner` or `admin` of the same clinic tenant can invoke `verify()`. Cross-tenant admins throw `UNAUTHORIZED_CREDENTIALER`. | **VERIFIED** |
| 5 | Verification status and license details are auditable | Stores `license_number`, `verified_at`, `verified_by_user_id`, `expires_at`, `revoked_at`, and `revoked_by_user_id`. | **VERIFIED** |
| 6 | Suspended, revoked, or expired credentials cannot retain clinical access | `isVerified()` fails closed when `status !== 'active'`, `verification_status !== 'verified'`, `revoked_at !== null`, or `expires_at->isPast()`. Tested in `test_expired_dentist_credential_and_unauthorized_model_mutations_are_rejected`. | **VERIFIED** |
| 7 | The profile belongs to the active tenant | `User::getDentistProfile($tenantId)` filters by `tenant_id`, and `verify()` confirms the target dentist holds an active `doctor` `TenantMembership` in `$this->tenant_id`. | **VERIFIED** |
| 8 | Clinical permissions also require branch and patient-record authorization | `CapabilityResolverService` enforces Factor 3 (branch membership) and Factor 5 (patient branch assignment) before granting clinical access. | **VERIFIED** |
| 9 | Client-controlled parameters cannot bypass verification | `X-Tenant-ID`, `X-Branch-Id`, and OIDC claims cannot bypass local `DentistProfile` verification. | **VERIFIED** |
| 10 | Verification status cannot be altered through mass assignment or unauthorized model updates | Sensitive fields are excluded from `$fillable` AND guarded by `DentistProfile::booted()` `static::saving` (`UNAUTHORIZED_CREDENTIAL_MUTATION`). | **VERIFIED** |

> [!IMPORTANT]
> **External PRC Licensure Disclaimer:** DENTRA V2 does **not** perform external automated verification against the Philippine Professional Regulation Commission (PRC) database, and no dentist credentials have been externally validated. Dependent clinical capabilities remain **blocked (fail-closed)** until an authorized clinic owner/admin executes `verify()` under the clinic's internal credentialing policy.

---

## 3. Clinical Privacy & Legal Assertions

1. **Primary Privacy Context (RA 10173):** Philippine Republic Act No. 10173 (*Data Privacy Act of 2012*), its IRR, and NPC Circulars form the primary statutory baseline. Under RA 10173 Sec. 3(l)(2), **allergies and medical alerts are Sensitive Personal Information (SPI)**. Granting reception staff `clinical_records.read_limited` for emergency patient safety never reclassifies allergy/alert data as non-sensitive.
2. **7-Year Retention Policy Qualification:** The 7-year (`2,557` days) rule in [`DataRetentionService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Privacy/Services/DataRetentionService.php#L14) is recorded as an **unconfirmed Gate 4 engineering policy**, not a verified Philippine statutory mandate.
3. **HIPAA & ISO/IEC 27001 Scope:** Treated strictly as engineering control references, never as proof of certification or statutory compliance. Passing PHPUnit authorization suites does not by itself establish legal compliance.
4. **Legacy-Data Exposure Assessment:** Remains **OPEN** pending formal review by the clinic Data Protection Officer (DPO) and system owner.
