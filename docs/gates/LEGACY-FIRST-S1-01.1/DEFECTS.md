# S1-01.1 DEFECTS: Tracking & Reconciliation Register

**Document ID:** GATE-S1-01.1-DEFECTS  
**Date:** 2026-10-28  
**Status:** ACTIVE  

All findings maintain stable identifiers. No defect has been silently deleted or closed without verification evidence.

---

## 1. Defect Register

| ID | Sev | Finding | Evidence / Location | Status | Resolution / Path |
|---|---|---|---|---|---|
| **G0-01** | High | Laravel 11.57.0 has 5 security advisories affecting framework (no 11.x patch available) | `composer audit`, STACK_AUDIT §3 | **OPEN** | Scheduled for S1-02 (isolated Laravel 12.69.0+ upgrade). |
| **G0-02** | High | Webhook still mutates subscription status directly from payload | `WebhookController.php:105-150` | **OPEN** | Preserved for Stage 2 (Xoftware integration). Webhook must only enqueue reconciliation. |
| **G0-03** | High | Test-DB guard uses fragment denylist instead of positive allowlist | `tests/TestCase.php:19-90` | **RESOLVED** | S1-01: Positive host allowlist, username filters, and live PDO `verifyConnectedDatabaseInstance()` implemented. |
| **G0-04** | Med | CI mislabelled as SQLite and points to mismatched DB name | `.github/workflows/ci.yml` | **RESOLVED** | S1-01: Service database aligned to `clinic_v2_testing`, step labelled MySQL with credentials. |
| **G0-05** | Med | Tenant membership roles (`org_owner`, `admin`) don't match 5 DENTRA roles | `TenantMembership.php:56,61` | **OPEN** | Scheduled for S1-03. Role matrix prepared; clinic confirmation pending. |
| **G0-06** | Med | v4 file on disk was stale (47-line old prompt) | `docs/AI/DENTRA_V2_...v4.md` | **RESOLVED** | S1-01: Synchronized full 335-line authoritative master directive. |
| **G0-07** | Med | Primary planning documents (`12_Month_Plan.docx`, `DENTRA(9).pdf`) missing on Linux host | Filesystem search | **OPEN / EXTERNAL BLOCKER** | Exhaustive search on `/home/zendrick` returned 0 matches. Owner action needed to supply files. |
| **G0-08** | Info | Legacy V1 security weaknesses (string SQL, scripts in web root) | Legacy V1 inventory | **OPEN / RECORDED** | V1 is read-only. Informs non-reuse rules for V2 development. |
| **G0-09** | Med | Possible exposure of legacy patient records in tool output during Gate 0 schema scan | `docs/security/LEGACY-DATA-EXPOSURE-ASSESSMENT.md` | **RESTRICTED / ESCALATED** | Sanitized assessment created; zero rows copied into docs; clinic privacy representative review pending. |
| **S1-01-D1** | Low | MySQL 1064 Syntax error on reserved keyword `current_user` alias | `tests/TestCase.php:182` | **RESOLVED** | S1-01.1: Query alias corrected to `connected_user`. Verified passing. |

---

## 2. Unresolved Discrepancies Summary

1. **G0-01 (Framework Advisories):**
   - Active advisories: CVE-2026-114509 (Critical), CVE-2026-102279 (Low), GHSA-crmm-hgp2-wgrp (Medium), GHSA-5vg9-5847-vvmq (High), CVE-2026-48019.
   - Requires Laravel `>= 12.69.0` for full remediation. Cannot be resolved on Laravel 11.
2. **G0-07 (Missing Reference Documents):**
   - The primary 12-month development plan and academic paper are not stored within the Ubuntu WSL filesystem. The project relies on the user-supplied directive text in `DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` until files are uploaded.
3. **G0-09 (Legacy Patient Data Assessment):**
   - Sanitized containment is strictly maintained. The incident assessment document is kept restricted to the clinic's authorized privacy officer.
