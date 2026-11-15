# WS1-019 — Doctor Clinical Lifecycle (Queue Call → Encounter Completion & Billing Handoff)

**Workstream:** WS1 — DENTRA V2  
**Milestone:** `WS1-019 — Role 3: Doctor Command Center & Clinical Workspace`  
**Verified Commits:** `1061309`, `6a4c17e`, `0445096` (Staging Runtime: `e322d05b`)  
**Date:** `2026-11-15`

---

## 1. End-to-End Clinical State Transitions

```
[Waiting QueueTicket]
   │ POST /app/queue/tickets/{ticket}/call   (CallQueuePatientAction::execute)
   ▼
[Single Active PatientVisit (status = open)]
   │ GET  /app/clinical/encounters/{visit}   (ClinicalWorkspaceController::show -> InitializeClinicalEncounterAction::execute)
   ├── POST .../notes                        (ClinicalWorkspaceController::saveNotes: optimistic version check / Sign & Lock)
   ├── POST .../amendments                   (ClinicalWorkspaceController::addAmendment: post-lock signed addendum)
   ├── POST .../odontogram/conditions        (ClinicalOdontogramController::store -> SaveToothConditionAction::execute)
   ├── POST .../ledger                       (ClinicalLedgerController: TDY clinical procedures + fees)
   └── POST .../attachments                  (ClinicalAttachmentController::store: up to 5 validated images)
   │
   │ POST /app/clinical/encounters/{visit}/complete   (ClinicalWorkspaceController::complete -> CompleteClinicalEncounterAction::execute)
   ▼
[Completed PatientVisit + Locked Note + Chair Session Released + Formal Invoice Generated + Follow-Up Decision Recorded]
```

---

## 2. Stage-by-Stage Observed Behavior (Verified in PHPUnit & Staging E2E)

| Lifecycle Stage | Controller / Action | Live Staging Observed Outcome (`Visit #26`) |
|---|---|---|
| **1. Queue Call & Duplicate Prevention** | `QueueTicketController::callPatient`, `CallQueuePatientAction::execute` | Calling `QueueTicket #18` transitioned ticket to active chair and created `Visit #26` (`200`). Second call on the active ticket was rejected safely (`422`). |
| **2. Encounter Initialization & Clinical Banner** | `ClinicalWorkspaceController::show`, `InitializeClinicalEncounterAction::execute` | Loaded encounter context, initialized v1 draft `ClinicalNote`, decrypted patient allergies/medical alerts (`Penicillin`, `Mild Hypertension`), and verified live `PATCH /app/patients/100/medical-alerts` propagation to the banner. |
| **3. 52-Tooth FDI Odontogram** | `ClinicalOdontogramController::show`, `ClinicalOdontogramController::store`, `SaveToothConditionAction::execute` | Recorded permanent adult tooth `#16` caries (`MO`, `200`) and primary pediatric tooth `#55` (`200`); invalid FDI tooth `99` rejected (`422`). |
| **4. Treatment Ledger & Clinical Attachments** | `ClinicalLedgerController`, `ClinicalAttachmentController::store`, `ClinicalAttachmentController::show` | Recorded treatment ledger procedure (`200`), uploaded PNG attachment `#4` (`201`), streamed binary PNG with `X-Content-Type-Options: nosniff` (`200`), and rejected spoofed `.exe` payload (`422`). |
| **5. SOAP Documentation, Sign & Lock, and Amendments** | `ClinicalWorkspaceController::saveNotes`, `ClinicalWorkspaceController::addAmendment`, `SoapNotesEditor.tsx` | Saved SOAP draft (`200`), signed and locked note with normalized practitioner badge `PRC-0018961` (`200`), blocked direct post-lock edits to `/notes` (`422`), and appended a signed amendment via modal (`200`). |
| **6. Encounter Completion & Billing Handoff** | `ClinicalWorkspaceController::complete`, `CompleteClinicalEncounterAction::execute` | Completed `Visit #26` (`200`), released chair occupancy, generated formal invoice accessible at `GET .../billing-summary` (`200`), recorded follow-up decision, and locked post-completion odontogram writes (`422`). |

---

## 3. Reception & Billing Continuity Guarantees

Verified across `Role3DoctorDccAndClinicalSecurityTest` (`tests/Feature/Clinical/Role3DoctorDccAndClinicalSecurityTest.php`), `Slice4ClinicalWorkspaceParityTest`, and `FormalInvoicingAndPaymentTest`:
- Receptionist `staff` cannot author clinical findings, SOAP notes, odontogram entries, attachments, or complete encounters (`403`).
- Receptionist in-place payment recording (`POST /app/clinical/encounters/{visit}/ledger` updating `paid_amount` without altering clinical finding/fee/doctor signature) remains functional (`200`), preserving existing `signed_by_user_id`.
- Soft-deleted synthetic visits do not leave orphan `withoutGlobalScopes()` collisions when synthetic fixtures are force-cleaned properly.
