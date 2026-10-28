# S1-02 DEFECTS: Vulnerability Remediation & Issue Tracking

**Document ID:** PHASE-S1-02-DEFECTS  
**Date:** 2026-10-28  
**Status:** RESOLVED & VERIFIED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `modernization/laravel-12`  

---

## 1. Resolved Security Advisories Baseline

Prior to S1-02, `composer audit` reported five (5) active security vulnerability advisories affecting `laravel/framework v11.57.0`. All five have been completely remediated by upgrading to `laravel/framework v12.70.2`.

| Advisory ID | CVE | Severity | Title | Affected Range | Remediated In | Real Application Exposure |
|---|---|---|---|---|---|---|
| **PKSA-b41t-wbzk-9q51** | CVE-2026-114509 | Critical | TokenGuard authentication bypass through non-string API credentials | `<12.68.0 \| >=13.0.0,<13.29.0` | `v12.70.2` | **None.** DENTRA V2 configures `web` (session) and `sanctum` guards in `config/auth.php`. The legacy `TokenGuard` driver is not instantiated or exposed. |
| **PKSA-d5tc-s1qs-h781** | CVE-2026-102279 | Low | XSS in Debug Page Information | `<12.69.0 \| >=13.0.0,<13.30.0` | `v12.70.2` | **Low.** Debug mode is disabled (`APP_DEBUG=false`) in non-local environments; remediated framework-wide. |
| **PKSA-m5cs-t1y6-qpcs** | NO CVE | Medium | Temporary Signed URL Path Confusion | `<12.61.1 \| >=13.0.0,<13.12.0` | `v12.70.2` | **Low.** Remediated in core URL generator. |
| **PKSA-3r5d-mb8f-1qw9** | NO CVE | High | CRLF injection in default email rule | `<12.60.0 \| >=13.0.0,<=13.9.0` | `v12.70.2` | **Mitigated.** Email validation sanitization patched in core validator. |
| **PKSA-mdq4-51ck-6kdq** | CVE-2026-48019 | Moderate | CRLF injection in default email rule | `<12.60.0` (all 11.x) | `v12.70.2` | **Mitigated.** Patched in framework validator rule. |

**Current `composer audit` status:**
```
No security vulnerability advisories found.
Exit code: 0
```

---

## 2. Defects Encountered & Resolved During S1-02

| Defect ID | Component | Description | Root Cause | Resolution | Status |
|---|---|---|---|---|---|
| **DEF-S102-01** | Git / Container | `fatal: detected dubious ownership in repository at '/app'` during composer audit inside container | Docker volume mount has host user UID which does not match container root UID | Added `git config --global --add safe.directory /app` inside container invocation | **RESOLVED** |
| **DEF-S102-02** | Test DB Permissions | Direct test execution against MySQL 8.4 requires non-root user permissions | S1-02 requires dedicated non-root credentials | Created user `dentra_tester` with explicit grant `ALL PRIVILEGES ON clinic\_v2\_testing.*`; verified via `SHOW GRANTS` | **RESOLVED** |
| **DEF-S102-03** | Sub-process Guarding | `concurrent_chart_worker.php` invoked `enforceSafeTestDatabase()` but lacked live over-the-wire PDO instance check | Legacy worker script only checked environment variables | Added `\Tests\TestCase::verifyConnectedDatabaseInstance()` to execute `SELECT DATABASE()` before worker query execution | **RESOLVED** |

---

## 3. Persistent Tracked Findings from Gate 0 / S1-01.1

| Tracking ID | Severity | Summary | Current Status & Ownership |
|---|---|---|---|
| **G0-01** | High | Laravel 11.x security advisories | **CLOSED IN S1-02.** Upgraded to `laravel/framework v12.70.2`. Zero advisories remain. |
| **G0-02** | High | Webhook subscription mutation architectural defect | Scheduled for **Stage 2** before live SaaS integration. |
| **G0-05** | Medium | 5-Role Capability Foundation | Role and capability matrix documented; awaiting clinic authorization in **S1-03**. |
| **G0-07** | Medium | Missing academic `.docx` and `.pdf` files on host filesystem | External blocker. Master directive `DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` governs on-disk development. |
| **G0-09** | High | Sanitized assessment of legacy patient records | Documented in `docs/security/LEGACY-DATA-EXPOSURE-ASSESSMENT.md`. Escalated for clinic review. |
