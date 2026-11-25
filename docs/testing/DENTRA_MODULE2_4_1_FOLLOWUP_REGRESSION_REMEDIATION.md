# DENTRA V2 — Module 2.4.1 Follow-Up Center Discrepancy Remediation

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_FOLLOWUP_REGRESSION_REMEDIATION.md`
**Phase:** Module 2.4.1 — Priority 2
**Date:** `2026-11-25`
**Status:** **RESOLVED AND LOCALLY VERIFIED**

---

## 1. Root Cause Analysis

`resources/js/__tests__/Stage6HardeningRegression.test.tsx` (`FE-S6-08 / S6-P1-14`) failed 1 assertion (`followup-select-row-102` expected to be disabled):

1. In Stage 6 (`06ca69a`), Follow-Up bulk selection only supported resending confirmations to `pending_confirmation` appointments across tabs including `all`.
2. In Phase 4 (`cd22534` — *"enable universal email sending across all sections"*), [`FollowUp/Index.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/FollowUp/Index.tsx#L189-L215) upgraded `activeTab === 'all'` (`handleBulkSendAll()` at lines `646-789`) to route bulk dispatches across `pendingRows` (`bulk-resend`), `confirmedRows` (`bulk-remind`), `balanceRows` (`bulk-payment-reminders`), and `inviteRows` (`bulk-invite`), while strictly restricting `activeTab === 'pending_confirmation'` (`line 212`) to `pending_confirmation` rows only. [`FollowUpCenterParityPhase4.test.tsx`](file:///home/zendrick/projects/Clinic/resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx) (`8/8`) validated this intentional behavior.
3. Inspection also revealed a minor selection gap in [`FollowUp/Index.tsx:208-210`](file:///home/zendrick/projects/Clinic/resources/js/Pages/FollowUp/Index.tsx#L208-L210): `if (activeTab === 'all') return true;` allowed settled `completed` rows (without outstanding balance, inactive flag, or ready-to-schedule flag) to be selected even though `handleBulkSendAll()` skips them.

---

## 2. Affected Files & Corrections Applied

1. [`resources/js/Pages/FollowUp/Index.tsx:208-217`](file:///home/zendrick/projects/Clinic/resources/js/Pages/FollowUp/Index.tsx#L208-L217): Tightened `activeTab === 'all'` selection eligibility so settled `completed` (zero-balance) rows remain **disabled**, while `pending_confirmation`, `confirmed`, `inactive`/`no_show`/`cancelled`/`needs_reschedule`, `ready_to_schedule`, and `outstanding_balance > 0` / `id < 0` rows remain selectable.
2. [`resources/js/__tests__/Stage6HardeningRegression.test.tsx:328-445`](file:///home/zendrick/projects/Clinic/resources/js/__tests__/Stage6HardeningRegression.test.tsx#L328-L445): Reconciled `FE-S6-08 / S6-P1-14` without weakening restrictions:
   - Verifies on `activeTab="all"` that `101` (`pending_confirmation`) & `102` (`confirmed`) are selectable per Phase 4 while settled `103` (`completed`) stays **disabled**.
   - Verifies on `activeTab="pending_confirmation"` that confirmed row `102` and completed row `103` are strictly **disabled**, selecting `101` and invoking `btn-bulk-resend-confirmations` when `sent === 0` renders the `warning` toast.

---

## 3. Verification & Evidence

- **Exact Command (`task-64260`):** `npx tsc --noEmit && npx vitest run resources/js/__tests__/Stage6HardeningRegression.test.tsx resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx resources/js/__tests__/InvoiceShow.test.tsx`
- **Result:** `tsc` exit `0`; `Stage6HardeningRegression.test.tsx` **`9 passed (9)`**; `FollowUpCenterParityPhase4.test.tsx` **`8 passed (8)`**; `InvoiceShow.test.tsx` **`7 passed (7)`** — **`24/24` passed**, exit code `0`.
- **Remaining Risks:** Backend bulk cooldown/deduplication (`Slice6FollowUpCenterParityTest` `10/10`) verified alongside full PHPUnit run.
