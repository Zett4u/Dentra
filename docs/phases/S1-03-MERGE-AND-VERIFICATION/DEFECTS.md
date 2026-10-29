# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Defects & Open Governance Register

**Phase Document ID:** `PHASE-S1-03-MERGE-DEFECTS`  
**Date:** 2026-10-29  
**Author:** Application Security Reviewer, QA Lead, Technical Project Manager  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Merged Branch:** `sprint0/audit-and-foundation` (`6339dd8`)  

---

## 1. Closed Technical Defects (Verified Remediated in Merged HEAD `6339dd8`)

All 12 technical defects identified across S1-03, S1-03.1, and S1-03.2 (`SEC-01` through `SEC-12`, documented in [`docs/phases/S1-03-1-SECURITY-AND-MERGE-READINESS/DEFECTS.md`](file:///home/zendrick/projects/Clinic/docs/phases/S1-03-1-SECURITY-AND-MERGE-READINESS/DEFECTS.md)) are **CLOSED and VERIFIED** on `sprint0/audit-and-foundation` (`6339dd8`), including:
- Dentist credentialing self-verification, staff/platform-admin verification, cross-tenant verification, expired credentials, and mass-assignment/direct-mutation guards (`SEC-01`, `SEC-02`, `SEC-03`).
- First-increment version collision (`tv1_uv1`), `DatabaseStore` missing-key increment failure, query-builder bulk updates bypassing Eloquent events, rolled-back transaction privilege caching, and fail-closed cache outage handling (`SEC-04`, `SEC-07`, `SEC-08`, `SEC-10`).
- Unassigned staff & null `BranchContext` bypasses, organization-admin clinical media download bypass on `/api/documents/download`, guardian delegation scope checks, and patient portal SSO segregation (`SEC-05`, `SEC-06`, `SEC-09`).
- Upstream Symfony MIME advisory `CVE-2026-45070` remediated via `symfony/mime v7.4.22` (`SEC-11`).
- Filesystem permission containment (`0700` directories / `0600` archives) on historical `.gemini` scratch backups (`SEC-12`).

---

## 2. Preserved Open Governance, Privacy, & Stage-2 Items (Section 5)

In strict compliance with Section 5, the following governance, legal/privacy, and Stage-2 architectural items remain explicitly **OPEN and TRACKED**:

| Tracking ID | Category | Description & Current Technical Posture | Required Owner / Clinic Action | Status |
|---|---|---|---|---|
| **`D-05`** | Clinic Governance | **Reception Radiograph Access, Invoice Voiding, & Sensitive Field Visibility:** Technically fail-closed (`G0-05` resolved: `xrays.view`, `xrays.upload`, and `billing.void_invoice` are denied to `staff` in `CapabilityResolverService` and `/api/documents/download`). | Formal written determination by the Clinic Medical Director / Owner on reception radiograph handling, cashier invoice voiding, and front-desk field visibility rules. | **OPEN (Fail-Closed in Code)** |
| **`SOP-PRC-01`** | Clinic Governance | **Manual Dentist Professional Credential Verification SOP:** DENTRA V2 enforces `DentistProfile::verify()` technical guards but does **not** perform automated external PRC database lookups. | Clinic Owner / Medical Director must approve the manual credentialing SOP (physical PRC license inspection, Certificate of Registration, and expiry date verification) before production activation. | **OPEN (Fail-Closed in Code)** |
| **`G0-09`** | Privacy & DPO Review | **Legacy Patient-Data Exposure Review:** Assessment of historical plaintext/local SQL and SQLite data exposure in Legacy V1 and pre-sanitized workspace backups. | Formal review and disposition by the clinic Data Protection Officer (DPO) and system owner under RA 10173. | **OPEN** |
| **`G0-07`** | Academic / Project Governance | **Missing Original 12-Month DOCX & Supporting Academic Reference:** Original capstone 12-month DOCX schedule artifact was not present in the workspace; roadmap relies on reconstructed markdown planning baselines. | Provide or reconcile original academic DOCX artifact if required for external capstone submission. | **OPEN** |
| **`G0-02`** | Stage 2 SaaS Integration | **Direct Subscription Webhook Mutation (`/api/v1/webhooks/xoftware`):** Reserved strictly for Stage 2 (`Xoftware X` multi-tenant SaaS integration). Not modified in S1-03 or Stage 1. | Address in Stage 2 (`RI-02+`) webhook reconciliation milestone. | **OPEN (Reserved for Stage 2)** |
| **`OPS-BKP-01`** | DevSecOps Hygiene | **Historical Unredacted Backup Archive Retention / Deletion Decision:** 9 historical `.tgz` archives in `.gemini` scratch directories containing `.env`, `local.sql`, or `database.sqlite` have been contained to `0600` inside `0700` directories. No automatic `shred` was executed to preserve forensic/recovery evidence. | Owner sign-off to execute `shred -u -z -n 3` on obsolete unredacted `.tgz` archives while retaining `.bundle` and sanitized `0600` checkpoints. | **OPEN (Contained at `0600`)** |
| **`OPS-ROT-01`** | Cryptographic & Secret Hygiene | **Authorized Development/Staging Secret Rotation Plan:** Local `.env` secrets (`APP_KEY`, `PATIENT_*_ENC_KEY_V1`, `PATIENT_*_LOOKUP_KEY_V1`, `DB_PASSWORD`, `XOFTWARE_*`) were present in 4 historical local scratch tarballs. **No keys were automatically rotated** so existing encrypted records and deterministic HMAC blind indexes remain decryptable and searchable. | Before staging/production deployment, execute an owner-authorized secret rotation accompanied by a verified re-encryption and HMAC re-indexing migration plan for any persisted encrypted records. | **OPEN (Preserved for Decryptability)** |
| **`POL-RET-01`** | Legal / Privacy Policy | **7-Year (`2,557` Days) Retention Rule in `DataRetentionService.php`:** Currently an unconfirmed Gate 4 engineering parameter, not a verified Philippine statutory rule (where DOH/PRC/Civil Code rules often require 10+ years). | Confirm statutory retention duration with Philippine legal counsel and clinic owner before enabling automated erasure workflows. | **OPEN** |

---

## 3. Clinic Decisions Needed for `S1-06 — Legacy-First Patient Registry` (Section 8)

Before or during S1-06 execution, the clinic owner / medical director should confirm four operational rules (while S1-06 implements safe configurable defaults):
1. **Medical History & Allergy Intake at Registration:** Confirm whether initial medical history / drug allergy alerts may be transcribed by reception during front-desk intake (stored as structured alert flags visible under `clinical_records.read_limited`) or entered exclusively by the treating dentist during the clinical visit (`clinical_records.write`).
2. **Chart Number Prefix & Format Rule:** Confirm whether the clinic prefers tenant-prefixed annual chart numbers (e.g., `DENTRA-2026-00001` via [`ChartNumberService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/ChartNumberService.php)) or unprefixed `2026-00001`.
3. **Sensitive Field Visibility & Masking in Search Results:** Confirm whether reception staff searching the patient registry should see masked phone/email (`+63 9** *** **45`, `m***@example.com`) in the search list and full phone/email only upon opening the patient profile drawer.
4. **Optional Government / Senior / PWD Identifier Fields:** Confirm whether Senior Citizen ID / PWD ID / PhilHealth numbers are required at Stage 1 registration (for future Philippine statutory billing discounts) or deferred to the Stage 1 Billing slice.
