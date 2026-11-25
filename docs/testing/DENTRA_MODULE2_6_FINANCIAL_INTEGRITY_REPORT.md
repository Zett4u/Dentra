# DENTRA V2 — Module 2.6 Database & Financial Integrity Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_FINANCIAL_INTEGRITY_REPORT.md`
**Phase:** Module 2.6 — Phase 4 (Forensic DB Record Continuity & Clinical/Financial Invariants Verification)
**Database Verified:** Local `clinic_v2_testing` *(read-only verification after Playwright & full PHPUnit completed; staging/prod untouched)*
**Date:** `2026-11-25`

---

## 1. Protected Forensic Database Records (`7/7` Verified Intact)

Queried directly from `dentra-web` (`DB=clinic_v2_testing`) post-regression; `0` updates, deletions, or repairs occurred (`0` discrepancies against [`DENTRA_MODULE2_5_FINANCIAL_SECURITY_INTEGRITY.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_5_FINANCIAL_SECURITY_INTEGRITY.md)):

| Table & ID | Exists | Observed `updated_at` | Observed Row SHA-256 Digest | Baseline Match |
|---|---|---|---|---|
| `invoices.id = 5` | **YES** | `2026-11-24 07:29:18` | `4471b90b661a8bf73e800a60c102d71c299e5c474ae62c12e6281f279684aba5` | **EXACT MATCH** |
| `invoice_items.id = 3` | **YES** | `2026-11-24 07:29:18` | `43190e0f71dca2bc7a71f4881ccde30308b9c520d3048b495c22e023c47d0771` | **EXACT MATCH** |
| `payment_transactions.id = 3` | **YES** | `2026-11-24 07:29:18` | `61b8df4cec89ced8fa442aed3059a7b63c719ff2dfa8853b14b0c7309f3be7e5` | **EXACT MATCH** |
| `package_payments.id = 3` | **YES** | `2026-11-24 07:29:18` | `9366c41f3eb1dc55975a27bec80f6826a35dc6ba27ec81bda82148423fd24fce` | **EXACT MATCH** |
| `patient_packages.id = 1` | **YES** | `2026-11-24 07:29:18` | `ec4c782b7935e6e8d0150569a015db5ddb3fe2388342bfea57e388ffa3600f9d` | **EXACT MATCH** |
| `patient_visits.id = 25` | **YES** | `2026-11-24 07:29:18` | `6cf63bd97ac3a9464901644f72fa2684e18ffaa44ddc59d6b35c3cdab28a28c` | **EXACT MATCH** |
| `security_audit_events.id = 4451` | **YES** | `2026-11-24 07:29:19` | `348d24dfb0b921399f5566802f11dc1f58d58e26dff3cbd36ea57dd9a7196d2b` | **EXACT MATCH** |

**Verified State of `invoices.id = 5`:** `invoice_number = INV-20261124-0001`, `total_amount = 30.00`, `amount_paid = 30.00`, `balance_due = 0.00`, `payment_status = paid`, `invoice_status = finalized`, `payment_transactions` count for `invoice_id = 5` = `1`.

---

## 2. Clinical & Financial Invariants Verification

Every required invariant below was re-verified by automated PHPUnit + Vitest suites running cleanly after final edits:
- **No duplicate invoice generation / no automatic payment on visit completion / no false `PAID IN FULL`:** Verified by `VisitCompletionTest` (reconciled `'UNPAID'`), `FinancialIntegrityIncidentTest`, and `PosFinancialIntegrityTest`.
- **No alteration of payment history / no package balance corruption / Admin-only void & refund restoration:** Verified by `ClinicPackageAndEnrollmentTest`, `FormalInvoicingAndPaymentTest`, `Slice5PackagesAndBillingParityTest`, `InvoiceShow.test.tsx` (`7/7`), and untouched protected `clinic_v2_testing` records.
- **No cross-tenant financial access / no mutation of locked/completed clinical records:** Verified by `TenantIsolationTest`, `BranchIsolationTest`, `ClinicalWorkspaceTest`, `Slice4ClinicalWorkspaceParityTest`, and `ClinicAdminModularDashboardTest`.

---

## 3. Binary Evidence & Log Stability

- **Screenshot Evidence (`98` PNGs):** SHA-256 audit against [`DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md) confirmed **`MANIFEST_ENTRIES=98 MISSING=0 MISMATCHES=0`**.
- **Runtime Log Growth:** `storage/logs/laravel.log` stands at **`1.2M`** (`4142` lines) after Vitest, Playwright, and 2 full PHPUnit runs (vs `153M` prior to `RedisStreamService` throttling).
