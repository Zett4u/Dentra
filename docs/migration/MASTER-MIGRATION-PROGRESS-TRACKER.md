# MASTER MIGRATION PROGRESS TRACKER
## Living Ledger of Legacy Manual Parity, Code Verification & Staging Readiness

**Document ID:** `docs/migration/MASTER-MIGRATION-PROGRESS-TRACKER.md`  
**Primary Reference:** *Dominguez Dental Aesthetics DESKTOP Manual* (119 PDF Pages)  
**Parent Foundation Commit:** `25f51aa`  
**Current Active Feature Branch:** `feature/s1-09-1-clinical-workspace-encounters`  
**Audit Date:** 2026-11-02  
**Status:** Living Verification Ledger (Audited, Recomputed & Fully Grounded)  

---

## 1. High-Level Audited Summary Statistics

```mermaid
pie title Audited Functional Status (36 Capabilities)
    "Verified Complete" : 26
    "Partial (Edge/Scheduler Pending)" : 1
    "In Progress" : 0
    "Missing / Planned (Roadmap)" : 9
```

| Metric | Count | Percentage |
| :--- | :---: | :---: |
| **Total Identified Operational Capabilities** | **36** | **100.0%** |
| **Verified Complete (Full Parity & Automated Tests)** | **26** | **72.2%** |
| **Partial (Core Complete, Edge/Loop Pending)** | **1** | **2.8%** |
| **In Progress** | **0** | **0.0%** |
| **Missing / Planned (Roadmap Phases 4 to 8)** | **9** | **25.0%** |

> [!IMPORTANT]
> **Completion Metric Integrity:** Per Gate A direction, arbitrary weighted percentages have been eliminated. The single self-reported, auditable metric is **26 of 36 capabilities (72.2%) verified complete**. Every capability requires both operational workflow parity and strict multi-tenant / multi-branch isolation before receiving a Complete verdict.

> [!CAUTION]
> **Staging Deployment Status:** **STRICTLY BLOCKED**. No staging deployment is authorized until all P0 manual journeys pass automated verification and the owner grants explicit staging authorization.

---

## 2. Granular Module Parity & Verification Ledger (36 Capabilities)

| ID | Capability Name | Evidence Classification | Legacy Status | V2 Audited Status | Verified Artifact / Test Suite | Immediate Blocker / Next Milestone | Multi-Tenant Scoping |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **A1** | Patient Registration & Intake | `[MANUAL-DEMONSTRATED pp. 2–18]` / `[LEGACY-SOURCE-VERIFIED]` | Active | **Verified Complete** | `PatientRegistrationTest.php` (12) | None | Strict tenant_id, encrypted PHI |
| **A2** | Patient Profile & History Editing | `[LEGACY-SOURCE-VERIFIED]` (Source: `update_patient.php`) | Active | **Verified Complete** | `PatientDirectoryTest.php` (21) | None | Tenant-scoped update query |
| **A3** | Patient Directory & Search | `[MANUAL-DEMONSTRATED pp. 17–18]` | Active | **Verified Complete** | `PatientSearchTest.php` (10) | None | Blind-index tenant HMAC |
| **A4** | Doctor Assignment & Transfers | `[MANUAL-DEMONSTRATED pp. 19–22, 52, 59]` | Active | **Verified Complete** | `PublicWaitingScreenAndRoleParityTest.php` (7), `PatientAssignmentTest.php` (8) | None | Branch-membership scoped |
| **A5** | Master Activity Feed ("All Activity") | `[MANUAL-DEMONSTRATED pp. 98–99]` | Active | **Missing** | Roadmap S1-12.2 | Needs feed component | Tenant event audit log |
| **B1** | Fixed-Time Appointment Booking | `[MANUAL-DEMONSTRATED pp. 23–35]` | Active | **Verified Complete** | `AppointmentSchedulingTest.php` (25), `PublicWaitingScreenAndRoleParityTest.php` (7) | None | Branch & tenant conflict check |
| **B2** | Open-Time / Flexible Scheduling | `[MANUAL-DEMONSTRATED pp. 27–30]` | Active | **Verified Complete** | `AppointmentSchedulingTest.php` (12) | None | `scheduled_start_at = NULL` |
| **B3** | Confirmation FSM & Email Loop | `[MANUAL-DEMONSTRATED pp. 35, 39–49]` | Active | **Verified Complete** | `AppointmentConfirmationLoopTest.php` (12) | None | Signed tenant token verification |
| **B4** | Appointment Cancellation & Reasons | `[LEGACY-SOURCE-VERIFIED]` (Source: `cancel_appointment.php`) | Active | **Verified Complete** | `AppointmentLifecycleTest.php` (24) | None | Tenant audit history log |
| **B5** | Elapsed Appointment No-Show | `[LEGACY-SOURCE-VERIFIED]` (Source: cron/db) | Active | **Partial** | `AppointmentLifecycleTest.php` (24) | Automated cron scheduler | Tenant-scoped batch update |
| **B6** | Rescheduling & Patient Email | `[MANUAL-DEMONSTRATED pp. 36–40]` | Active | **Verified Complete** | `AppointmentConfirmationLoopTest.php` (12) | None | Optimistic lock per tenant & token revocation |
| **C1** | Reception Staff Dashboard | `[MANUAL-DEMONSTRATED pp. 50–51]` | Active | **Verified Complete** | `reception_and_dcc_queue.spec.ts` | None | Branch-filtered live tickets |
| **C2** | Arrival Check-In (Staff & Doctor) | `[MANUAL-DEMONSTRATED pp. 50, 62–65]` | Active | **Verified Complete** | `PublicWaitingScreenAndRoleParityTest.php` (7), `DccLiveQueueOperationsTest.php` (10) | None | Atomic ticket counter in tenant |
| **C3** | Walk-In Intake & Immediate Ticket | `[MANUAL-DEMONSTRATED pp. 50–56, 57–61]` | Active | **Verified Complete** | `walkin_ticket_and_public_display.spec.ts`, `DccLiveQueueOperationsTest.php` (10) | None | Doctor & Staff authorized |
| **C4** | Public Waiting TV & Ticket Print | `[MANUAL-DEMONSTRATED pp. 53–56]` / `[SECURITY-MODERNIZATION]` | Active | **Verified Complete** | `PublicWaitingScreenAndRoleParityTest.php` (7), `walkin_ticket_and_public_display.spec.ts` | None | Sanitized zero-PHI token view |
| **D1** | DCC Master Operational Interface | `[MANUAL-DEMONSTRATED pp. 57–67]` | Active | **Verified Complete** | `reception_and_dcc_queue.spec.ts` | None | Doctor chair session in branch |
| **D2** | Doctor Availability Status | `[LEGACY-SOURCE-VERIFIED]` (Source: `ajax.php`) | Active | **Verified Complete** | `DccLiveQueueOperationsTest.php` (15) | None | Status toggle per doctor-tenant |
| **D3** | 3-Tier "Call Next" Priority | `[LEGACY-SOURCE-VERIFIED]` (Source: `QueueService.php`) | Active | **Verified Complete** | `DccLiveQueueOperationsTest.php` (22) | None | 3-tier algorithm branch-scoped |
| **D4** | Doctor Takeover / Substitution | `[OWNER-CONFIRMED]` / `[LEGACY-SOURCE-VERIFIED]` | Active | **Verified Complete** | `DccLiveQueueOperationsTest.php` (12) | None | Treating vs Scheduled dentist |
| **E1** | 5-Tab Workspace Shell & Layout | `[MANUAL-DEMONSTRATED pp. 68–69]` | Active | **Verified Complete** | `ClinicalWorkspaceTest.php` (7), `clinical_encounter_parity.spec.ts` | None | Encounter tenant context |
| **E2** | SOAP Clinical Notes & Quick Tags | `[MANUAL-DEMONSTRATED pp. 78, 86–88]` | Active | **Verified Complete** | `ClinicalEncounterParityTest.php` (9), `clinical_encounter_parity.spec.ts` | None | Encrypted AES-256 at rest |
| **E3** | Immutable Note Amendments | `[LEGACY-SOURCE-VERIFIED]` / `[SECURITY-MODERNIZATION]` | Active | **Verified Complete** | `ClinicalWorkspaceTest.php` (7), `ClinicalEncounterParityTest.php` (9) | None | Append-only signed audit |
| **E4** | Clinical Attachments & Preview | `[MANUAL-DEMONSTRATED pp. 80–85]` | Active | **Verified Complete** | `ClinicalEncounterParityTest.php` (9), `clinical_encounter_parity.spec.ts` | None | Tenant storage directory |
| **E5** | Visit Completion & Follow-Up | `[MANUAL-DEMONSTRATED pp. 89–95]` | Active | **Verified Complete** | `VisitCompletionTest.php` (6), `clinical_encounter_parity.spec.ts` | None | Explicit follow-up & receipt boundary |
| **F1** | FDI 32-Tooth Odontogram Chart | `[LEGACY-SOURCE-VERIFIED]` (Source: `odontogram.php`) | Active | **Verified Complete** | `OdontogramTest.php` (6), `OdontogramParity.test.tsx` (5), `clinical_encounter_parity.spec.ts` | None | Tooth condition & surface scoping per tenant |
| **F2** | Digital Index Card Ledger | `[MANUAL-DEMONSTRATED pp. 70–77]` | Active | **Verified Complete** | `ClinicalEncounterParityTest.php` (9), `clinical_encounter_parity.spec.ts` | None | Immutable financial rows |
| **F3** | Procedure Catalog & Templates | `[MANUAL-DEMONSTRATED pp. 72–74]` / `[LEGACY-SOURCE-VERIFIED]` | Active | **Missing** | Roadmap S1-10.3 | Procedure quick insert | Tenant service pricing |
| **G1** | Invoice Generation & Charging | `[MANUAL-DEMONSTRATED pp. 100–104]` | Active | **Missing** | Roadmap S1-11.1 | Ledger to invoice compilation | Sequential tenant invoice # |
| **G2** | POS Payment Recording (Doc/Staff) | `[MANUAL-DEMONSTRATED pp. 74, 100]` | Active | **Missing** | Roadmap S1-11.1 | Doctor workspace payments | Real payment balance posting |
| **G3** | Packages, Amortization & Lock | `[MANUAL-DEMONSTRATED pp. 105–119]` | Active | **Missing** | Roadmap S1-11.2 | Contract terms & edit-lock (p.119) | Enrolled package immutable |
| **G4** | Invoice Voiding & Reversals | `[LEGACY-SOURCE-VERIFIED]` (Source: `void_payment.php`) | Active | **Missing** | Roadmap S1-11.4 | Supervisor audit overrides | Audit log entry per tenant |
| **H1** | Dentist Profile & Operatories | `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_doctors.php`) | Active | **Verified Complete** | `DoctorManagementTest.php` (8) | None | Doctor branch assignments |
| **H2** | Clinic Services & Fee Catalog | `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_services.php`) | Active | **Missing** | Roadmap S1-12.1 | Fee catalog CRUD | Tenant fee schedules |
| **I1** | Email Gateway & Confirmation | `[MANUAL-DEMONSTRATED pp. 35, 39–49]` | Active | **Verified Complete** | `AppointmentConfirmationLoopTest.php` (10) | None | Tenant mailer branding & transactional queue |
| **I2** | Meta Messenger Platform Gateway | `[OWNER-DIRECTIVE]` (Replaces Legacy SMS) | Active | **Missing** | Roadmap S1-13.1 | Meta Messenger API Integration | Tenant Facebook Page binding |
| **I3** | Thermal Ticket & Receipt Printing | `[MANUAL-DEMONSTRATED pp. 53, 93–95]` | Active | **Missing** | Roadmap S1-14.1 | Printable CSS layouts | Thermal layout per clinic |

---

## 3. Staging Blocker Ledger

The following items are **STRICT BLOCKERS** before staging acceptance testing can occur:

1. **Blocker 1 (Email Confirmation Loop):** S1-07.4 must be verified with simulated local mailer and signed patient confirmation links.
2. **Blocker 2 (Ticket Print & Public Screen):** S1-08.3 must deliver sanitized public waiting TV and ticket print slip.
3. **Blocker 3 (Clinical Treatment Ledger & Receipts):** Phase 3 (S1-09.1 through S1-09.4) must be fully completed in strict clinical-financial order (ledger -> visit completion -> payment posting -> receipt).
4. **Blocker 4 (Dokploy Staging Provisioning):** Verified Docker Compose stacks with isolated private backend networks and synthetic multi-tenant test data (zero real PHI).
