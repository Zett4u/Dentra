# DENTRA V2 — Technical Debt Ticket: Pre-Existing `InvoiceShow.tsx` TypeScript Errors

**Document ID:** `docs/testing/DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md`
**Phase:** Module 2.3.2 — Phase G (Separate Non-Blocking Technical Debt Record)
**Status:** `OPEN (Unresolved — Intentionally Excluded from Module 1 / 2 / 2.1 Packaging)`
**Date:** 2026-11-25

---

## 1. Exact Unresolved TypeScript Errors (`npx tsc --noEmit`, Exit Code `2`)

```
resources/js/Pages/Billing/InvoiceShow.tsx(123,38): error TS2339: Property 'total_amount' does not exist on type 'InvoiceData'.
resources/js/Pages/Billing/InvoiceShow.tsx(124,37): error TS2339: Property 'amount_paid' does not exist on type 'InvoiceData'.
```

## 2. Original Observation & Git Provenance

- **File:** [`resources/js/Pages/Billing/InvoiceShow.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx#L35-L68) (`lines 35–68` and [`lines 123–124`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx#L123-L124))
- **Root Cause:** `export interface InvoiceData` defines `total: number` and `total_paid: number`, whereas `lines 123–124` read `invoice.total_amount ?? invoice.total` and `invoice.amount_paid ?? invoice.total_paid`.
- **Origin Commit:** `32cb574` (`feat: implement Dentra UX/UI standards, testing suites, and backend domain improvements`, ancestor of `staging` baseline `91cca38`). Completely untouched during Modules 1, 2, 2.1, 2.2, 2.3, 2.3.1, and 2.3.2.

## 3. Why Excluded from Module 2 / 2.1 Packaging

- Belongs to Billing UI (`Module 8` scope), not Module 2 Workforce/Authorization/Entitlements.
- Project Owner explicitly prohibited modifying unrelated billing code during Git packaging (`keep InvoiceShow.tsx untouched; preserve global tsc exit code 2 accurately`).
- Does **not** break Vite production asset compilation (`npm run build` succeeds with `exit 0`).

## 4. Recommended Independent Remediation Scope

- In a dedicated future Billing/TS chore branch or Module 8 cleanup ticket: add optional `total_amount?: number;` and `amount_paid?: number;` to `InvoiceData` (or confirm canonical serializer field names in `BillingInvoiceController`) and re-run `npx tsc --noEmit` to confirm exit code `0` globally.
