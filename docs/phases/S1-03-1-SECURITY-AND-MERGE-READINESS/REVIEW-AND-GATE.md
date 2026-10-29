# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Review and Gate Decision

**Phase Document ID:** `PHASE-S1-03.1-REVIEW-AND-GATE`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer, QA Lead, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (`sprint0/audit-and-foundation`)  

---

## 1. Gate Readiness Matrix

| Gate Criterion | Requirement | Verified Evidence | Status |
|---|---|---|---|
| **Source & Checkpoint Preservation** | Verify branch/commits; inspect archive manifests without reading secrets; do not delete backups | 9 archive manifests audited; `0600` clean checkpoint created; no backups deleted | **PASS** |
| **Dentist Credentialing Invariants** | Block self-verify, staff verify, platform admin verify, cross-tenant verify, expired credentials, mass assignment & direct model tampering | Enforced in `DentistProfile` + migration 34; verified across 7 dedicated tests | **PASS** |
| **Capability Cache & Revocation** | Fix version increment collision; wire all 10 model write paths; test `database` cache, cross-worker revocation, concurrency, and cache outages | `incrementVersionKey()` + 10 model hooks + fail-closed outage handling verified | **PASS** |
| **Six-Layer Authorization** | Verify OIDC non-elevation, tenant/branch headers, unassigned staff denial, `withoutGlobalScopes` tenant binding, portal SSO separation, org-admin media bypass block | Enforced in `CapabilityResolverService`, `ExternalIdentityService`, and `/api/documents/download` | **PASS** |
| **Role & Capability Matrix** | Use 6 distinct statuses; do not mark future workflows as implemented; keep `D-05` OPEN; classify allergies as RA 10173 SPI | Updated in `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md` | **PASS** |
| **Privacy & Legal Qualification** | Qualify 7-year retention as unconfirmed policy; RA 10173 primary context; HIPAA/ISO as reference only; legacy exposure assessment OPEN | Documented in `ROLE-AND-CAPABILITY-MATRIX.md` & `SECURITY-AND-PRIVACY.md` | **PASS** |
| **Regression Verification** | >= 190 tests & >= 846 assertions on disposable MySQL 8.4 (`dentra_tester`); Pint clean on modified files; route checks | **207 tests, 939 assertions (Exit 0)**; Pint 19/19 clean (Exit 0); 16 routes (Exit 0) | **PASS** |
| **Upstream Dependency Audit** | Run `composer audit` without unreviewed dependency changes | Disclosed new upstream `CVE-2026-45070` (`symfony/mime`, published Oct 28 18:08Z) for owner-approved patch | **CONDITIONAL** |
| **Remote GitHub Actions CI** | Do not claim verified unless workflow actually runs | Remote push prohibited; recorded as **NOT VERIFIED** | **DISCLOSED** |

---

## 2. Final Gate Decision

### Gate Decision: **CONDITIONAL PASS** (Ready for Owner-Approved Merge into `sprint0/audit-and-foundation`)

**Rationale for `CONDITIONAL PASS`:**
1. All S1-03 and S1-03.1 application security defects, credentialing invariants, versioned cache invalidation paths, fail-closed cache outage guards, six-layer authorization rules, and live HTTP endpoint protections are **100% implemented and verified (`207` tests, `939` assertions, exit code `0`)**.
2. The `CONDITIONAL PASS` classification reflects transparent disclosure of three external/governance items that do not block local branch code quality:
   - **Condition 1 (Upstream Advisory `CVE-2026-45070`):** Packagist published `PKSA-wtxr-p26d-nn42` (`symfony/mime <7.4.22`) on `2026-10-28T18:08:54Z`. Because S1-03.1 strictly prohibits unreviewed dependency upgrades, the owner may authorize a one-line `composer update symfony/mime --with-dependencies` at merge time.
   - **Condition 2 (Clinic Governance `D-05` & Credentialing SOP):** Contested reception capabilities (`xrays.view`, `xrays.upload`, `billing.void_invoice`) and unverified dentist profiles are technically fail-closed (`G0-05`), while clinic governance sign-off (`D-05`) and the manual PRC credential inspection SOP remain **OPEN**.
   - **Condition 3 (Backup Hygiene & Legacy Exposure Assessment):** Prior `.tgz` scratch backups containing `.env`, `local.sql`, and `database.sqlite` require owner-approved shredding/chmod remediation, and the legacy-data exposure assessment remains **OPEN**.

In strict compliance with authorization boundaries:
- **No merge into `sprint0/audit-and-foundation` has been executed.**
- **No remote push or deployment has been executed.**
- **No S1-06 implementation has been started.**

---

## 3. Owner-Approved Merge & Rollback Plan

### 3.1 Controlled Merge Plan (Upon Owner Approval)
```bash
git checkout sprint0/audit-and-foundation
git merge --no-ff feature/s1-03-clinic-capabilities -m "merge(s1-03.1): integrate hardened clinic role, credentialing, and capability foundation"
```

### 3.2 Rollback Plan
```bash
# Reset feature branch to pre-S1-03.1 commit (76b3b79) or base (4e2770f), or restore from mode 0600 bundle:
git fetch /home/zendrick/.gemini/antigravity/brain/6370f918-e7fb-476e-aa60-6c570e76242f/scratch/pre-s1-03.1-audit-20261029.bundle
```

---

## 4. Next Ticket Specification: S1-06 — Legacy-First Patient Registry and Patient Profile Workflow

### 4.1 Objective & Reference Boundaries
- **Ticket:** `S1-06 — Legacy-First Patient Registry and Patient Profile Workflow`
- **Functional Reference:** Inspect Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) **strictly read-only** to preserve clinical intake ergonomics, demographic fields, emergency contacts, medical/allergy alert flags, and chart lookup patterns.
- **Zero Production/Real PHI:** Use 100% synthetic test data (`RefreshDatabase` on disposable MySQL 8.4 `clinic_v2_testing` with `dentra_tester`).

### 4.2 Security, Privacy, & Authorization Requirements for S1-06
1. **Envelope Encryption & Blind Indexing:** Encrypt patient email, phone, and emergency contact phone using `PatientCryptoService` (`AES-256-GCM` envelopes + `HMAC-SHA256` lookup columns). Never store plaintext contact PII or log PHI.
2. **Tenant & Branch Isolation:** Bind every created patient to `TenantContext::require()->getTenantId()`, generate monotonic per-tenant chart numbers via `ChartNumberService`, and create a primary `PatientBranchAssignment` in the active `BranchContext`.
3. **Capability & Policy Enforcement:**
   - Registry listing (`GET /api/v1/patients`): gated by `PatientPolicy::viewAny` (`patients.list` — blocked in `EXPIRED` subscription state and for unassigned staff).
   - Patient profile view (`GET /api/v1/patients/{patient}`): gated by `PatientPolicy::view` (`patients.view` or `patient_portal.delegated_view` with `read_profile` scope, enforcing branch membership for `doctor`/`staff`).
   - Patient intake (`POST /api/v1/patients`) & update (`PATCH /api/v1/patients/{patient}`): gated by `PatientPolicy::create` (`patients.create`) and `PatientPolicy::update` (`patients.edit`) + `EnforceOperationalAccess`.
   - Medical alert & allergy summary: gated by `clinical_records.read_limited` (for assigned branch `staff`) or `clinical_records.read` (for verified `doctor`), treated as **RA 10173 Sensitive Personal Information (SPI)** with full clinical narratives redacted from reception responses.
   - Archive/Restore: gated by `PatientPolicy::delete` (`patients.archive`, subject to `DataRetentionService` lock) and `PatientPolicy::restore` (`patients.restore`).
