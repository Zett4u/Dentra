# DENTRA V2 — P6 Legacy Workflow Comparison

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Functional Reference:**  
- `docs/architecture/Doctor Command Center Dashboard MANUAL [UPDATED].docx` (540 paragraphs)  
- `docs/architecture/Doctor Command Center Dashboard MOBILE.pdf`  
- `docs/legacy-migration/01-LEGACY-MANUAL-CONTROL-REGISTRY.md`

---

## 1. Purpose & Scope
This document compares the documented legacy DENTRA workflow against the current DENTRA V2 implementation across **Doctor Command Center (DCC)**, **Patient Workspace**, and **Patient Records** (plus their shared queue/appointment and billing/completion lifecycles). Per P6 rules, the existing workflow is preserved as the intended design; no redesign or workflow replacement was performed.

---

## 2. Discrepancy Classification Summary

| Area | Documented Legacy Behavior | Current V2 Implementation | Status |
| :--- | :--- | :--- | :--- |
| **DCC Dashboard — Live Queue** | Displays `Now Serving`, `Next in Queue`, `Waiting` count, `Workspace`, `Revert`, `No Show`. | `GET /app/dcc` (`DoctorCommandCenterController`, `DCC/CommandCenter.tsx`) renders all documented sections, own-doctor priority with shared branch visibility, and active-chair protection (`View Record` when another doctor is serving). | **Implemented Correctly** |
| **DCC Dashboard — Appointments & Walk-Ins** | Displays Today's Appointments (`Appointment code`, `time`, `patient`, `type`, `status`, `Action`: `Check In`, `View Record`, `Reschedule`, `Next Patient`, `Workspace`), `Pending Walk-ins`, and `Full Modal List`. | Aligned shared status tabs (`All`, `Confirmed`, `Waiting`, `Walk-In`, `Done`, `Rescheduled`, `No Show`) with SSE live sync across DCC, Reception, and TV display; `Reschedule` opens `/app/calendar?reschedule_id=...&date=...&view=timeGridDay`. | **Implemented Correctly** |
| **DCC Patient Workspace — Shell & KPIs** | Patient Info (`name`, `ticket number`, `visit date`, `contact`, `visit status`), Visit Summary (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`), bottom sticky toolbar (`Add Row`, `Save`, `Docs`, `Notes`, `Revert`, `No Show`, `Complete`, `Close`). | `Clinical/Workspace.tsx` (`ClinicalActionToolbar`) implements all 4 header KPIs and all documented toolbar actions (`Add Row`, `Save`, `Docs`, `Notes`, `History`, `Package`, `Revert`, `No Show`, `Complete`, `Close`). | **Implemented Correctly** |
| **DCC Patient Workspace — SOAP Notes & Quick Tags** | Subjective, Objective, Assessment, Plan (SOAP) with autosave, Quick Tags, and post-completion amendment history. | `Clinical/Workspace.tsx` + `ClinicalWorkspaceController` implement draft autosave, Quick Tags, version locking on completed visits, and audited `clinical_note_amendments`. | **Implemented Correctly** |
| **DCC Patient Workspace — Photos & Attachments** | Max 5 images per visit, private upload/view/delete. | `ClinicalAttachmentController` + `VisitAttachments.tsx` enforce the 5-image visit cap, private disk streaming, and branch/role permissions. | **Implemented Correctly** |
| **Digital Index Card & Treatment Ledger** | `TDY`, `Date`, `Treatment Procedure`, `Tooth`, `Fee`, `Disc`, `Total`, `Paid`, `Bal`, `Status`, `Act` (lock on completed, delete on pending), `History` (Treatment Audit History: who changed what and when), `Notes & Remarks`. | **Malfunctioning (Fixed in P6):** `TreatmentLedger.tsx` lacked `initialRows`/`initialPatientHistory` prop sync, overwrote `locked`/`completed` statuses, cleared `cancellationReason` before persisting, and mutated local state on row payment without a linked `visitId`. `LedgerTab.tsx` omitted `initialEditLogs` and overwrote `ic.status`. All fixed in P6. | **Fixed in P6** |
| **Patient Records — 7-Tab Workspace** | Search directory, `All Activity Logs`, Patient Header (`Create Appointment`, `Avail Package` hidden if active package, `Transfer Doctor`, `Release Patient`), 7 tabs (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`). | **Malfunctioning (Fixed in P6):** `Patients/Workspace.tsx` omitted `isEncounterLocked={!patient.active_visit_id}`, reported unconditional success even if `saveLedger()`/`saveNotes()` failed or refs were unmounted, and never opened `CompleteVisitModal` on `Finalize`/`Complete`. Fixed in P6. | **Fixed in P6** |
| **Billing & Encounter Completion** | DCC `Complete` creates clinical invoice & receipt (`Email Receipt`, `Print Receipt`), respects package discounts, and updates visit balances. | **Malfunctioning (Fixed in P6):** `CreateInvoiceFromVisitAction` matched mid-visit package-only invoices by `visit_id` (`source_type` check missing) and returned early without creating the clinical invoice; `ClinicalLedgerController::save()` did not sync `PatientVisit`, `Invoice`, or `PaymentTransaction` (`payment_method`); `BillingInvoiceController::voidInvoice()` did not adjust `PatientVisit.total_billed` on package void; `CompleteVisitModal.tsx` showed stale `net_fee`. All fixed in P6. | **Fixed in P6** |
| **Calendar `start-visit` History** | Starting a visit from Calendar transitions appointment to `seated` with `VISIT_STARTED` history. | **Malfunctioning (Fixed in P6):** `AppointmentCalendarController::startVisit()` skipped `VISIT_STARTED` history when `CallPatientAction` had already set `seated` inside the same transaction. Fixed in P6. | **Fixed in P6** |

---

## 3. Documented Differences Preserved (No Redesign)
- **DCC vs. Patient Records Completion & Billing:** DCC uses `CompleteClinicalEncounterAction` -> `CompleteVisitModal` -> `VisitReceiptModal` (with `Email Receipt` / `Print Receipt` and optional next-patient auto-call). Patient Records (`Patients/Workspace.tsx`) manages longitudinal patient history across 7 tabs and only enables `Finalize` / `CompleteVisitModal` when `patient.active_visit_id` is active; historical/cross-visit billing and package installments remain in `BillingTab` and `PackageTab`.
- **Shared DCC + Reception Queue Model:** Reception and Doctors operate on one shared branch-scoped operational dataset (`Appointment`, `QueueTicket`, `PatientVisit`), with own-doctor priority ordering for doctors, original assignment preservation (`dentist_user_id` / `scheduled_dentist_user_id` / `doctor_id` vs. `treating_doctor_id`), and active-chair protection.
