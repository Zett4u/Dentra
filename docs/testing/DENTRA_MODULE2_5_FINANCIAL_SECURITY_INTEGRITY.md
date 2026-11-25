# DENTRA V2 — Module 2.5 Financial, Security & Evidence Integrity Report

**Document ID:** `docs/testing/DENTRA_MODULE2_5_FINANCIAL_SECURITY_INTEGRITY.md`
**Phase:** Module 2.5 — Workstream E (Post-Regression Forensic DB, PNG, Log & Security Verification)
**Date:** `2026-11-25`
**Executed After:** Full Playwright (`10/10`) and Full PHPUnit (`893 passed, 2 failed`) final runs.

---

## 1. Protected Forensic Database Records (`clinic_v2_testing`)

All `7` protected financial and clinical records were queried directly inside `dentra-web` (`DB=clinic_v2_testing`) after all Module 2.5 tests finished. Every row exists with original pre-stabilization `updated_at` timestamps (`2026-11-24 07:29:18`–`19`) intact (`0` mutations from isolated `clinic_v2_phpunit_test` runs or Playwright scratch-mounted E2E runs):

| Table & Primary Key | Exists | `updated_at` | Verified Row SHA-256 Digest |
|---|---|---|---|
| `invoices:5` | **YES** | `2026-11-24 07:29:18` | `4471b90b661a8bf73e800a60c102d71c299e5c474ae62c12e6281f279684aba5` |
| `invoice_items:3` | **YES** | `2026-11-24 07:29:18` | `43190e0f71dca2bc7a71f4881ccde30308b9c520d3048b495c22e023c47d0771` |
| `payment_transactions:3` | **YES** | `2026-11-24 07:29:18` | `61b8df4cec89ced8fa442aed3059a7b63c719ff2dfa8853b14b0c7309f3be7e5` |
| `package_payments:3` | **YES** | `2026-11-24 07:29:18` | `9366c41f3eb1dc55975a27bec80f6826a35dc6ba27ec81bda82148423fd24fce` |
| `patient_packages:1` | **YES** | `2026-11-24 07:29:18` | `ec4c782b7935e6e8d0150569a015db5ddb3fe2388342bfea57e388ffa3600f9d` |
| `patient_visits:25` | **YES** | `2026-11-24 07:29:18` | `6cf63bd97ac3a9464901644f72fa2684e18ffaa44ddc59d6b35c3cdab28a28c` |
| `security_audit_events:4451` | **YES** | `2026-11-24 07:29:19` | `348d24dfb0b921399f5566802f11dc1f58d58e26dff3cbd36ea57dd9a7196d2b` |

*(Isolated PHPUnit database `clinic_v2_phpunit_test` remained strictly separated from `clinic_v2_testing`.)*

---

## 2. Binary Screenshot Evidence Integrity (`98/98` PNGs)

Verification script executed after Playwright and PHPUnit against [`DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md):
- **`MANIFEST_ENTRIES=98`**
- **`MISSING=0`**
- **`MISMATCHES=0`**

Playwright screenshots during Module 2.5 verification were routed strictly to an isolated scratch mount so the `98` host evidence PNGs remained byte-for-byte untouched.

---

## 3. Application Log & Git Working-Tree Hygiene

- **Log Health:** `storage/logs/laravel.log` = **`764K`** (`2628` lines) after full Playwright + full PHPUnit execution (stabilized via `RedisStreamService` `300s` per-signature fallback cooldown, down from `153M` prior to Module 2.4.1).
- **Security Hardening Verified:**
  - `InvoiceShow.tsx` financial serializer/display parity (`InvoiceShow.test.tsx` `7/7`, `SecurityHeadersTest` passing, `config/cors.php` explicit non-wildcard origins, `docker/nginx/default.conf` unified OWASP headers, `docker/php/entrypoint.sh` DB fail-fast guard).
  - Secret/debug scan across uncommitted app/infra changes: **`0`** `dd()`, `console.log`, hardcoded secrets, or debug bypasses.
- **Git Boundary Integrity:**
  - Branch: `staging` | Local `HEAD`: `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
  - Staged files: **`0`** | New commits: **`0`** | Pushes: **`0`** | `git diff --check`: exit **`0`**
