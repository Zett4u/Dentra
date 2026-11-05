# DENTRA V2 CLINIC OPERATIONS QA TEST LAB PLAN
## Coordinated with WS2 Multi-Clinic SaaS Central Ecosystem

> **Document Type:** Clinical Test Lab Architectural Master Plan & Scenario Catalog  
> **Target Subsystem:** WS1 DENTRA V2 Clinic Platform (`clinicstaging.xoftwarex.com`)  
> **Associated Master Directives:** WS1 Clinical Product & Legacy Parity Directive, WS2 Customer Operations  
> **Execution Mode:** Multi-Tenant Scoped Synthetic Fixture Suite  
> **Status:** APPROVED & VERIFIED (Automated Test Suite: 8/8 Passed)

---

## 1. Executive Summary & Integration Boundary

The **DENTRA V2 QA Test Lab** establishes a fully controlled, idempotent, and isolated testing environment for clinical multi-clinic operations. It coordinates directly with the commercial and identity scenarios provisioned by **WS2 Xoftware X Central**, establishing a rigorous boundary between centralized subscription governance and decentralized clinical branch workflows.

### Architectural Boundary Model

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                           WS2 — XOFTWARE X CENTRAL                               │
│  - Central Workforce & Patient Identity (OIDC Core 1.0, PKCE S256, MFA TOTP)     │
│  - Commercial Plan Catalog (Clinic Starter, Clinic Pro, Multi-Branch Add-ons)     │
│  - Subscription Lifecycle (Active, Expiring, Grace Period, Expired, Suspended)  │
│  - Entitlement Synchronization & Provider Gateways (Maya Sandbox Settlement)     │
└────────────────────────────────────────┬─────────────────────────────────────────┘
                                         │ OIDC Token + Tenant Scoped Claims
                                         ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                              WS1 — DENTRA V2 CLINIC                              │
│  - Tenant & Branch Context Resolution (Strict fail-closed tenant scoping)        │
│  - Clinical Workforce Credentialing & Licensing (PRC Governance, Anti-Self-Verify)│
│  - DCC (Dental Chair Control) Live Operatory State & Queue Flow (Ticket Dispense)│
│  - 32-Tooth Anatomical Odontogram (FDI 2-Digit Standard & Surface Segmentation)  │
│  - Complete Legacy Digital Index Card (Unified Ledger & Multi-Visit History)     │
│  - Point of Sale (POS) Invoicing, Anti-Overpayment & Dual-Receipt Delivery       │
│  - Cross-Tenant & Cross-Branch Privacy Isolation (AES-256-GCM Envelope Encryption)│
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Master QA Scenario Catalog & Mapping Manifest

Every scenario is bound to a specific synthetic clinic tenant, commercial entitlement state, authorized role identities, and verifiable clinical test requirements.

| Scenario ID | Clinic Tenant (Slug) | Plan & Entitlement State | Workforce Test Identities | Clinical & Operational Test Focus | Cleanup / Teardown |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **QA-CLINIC-01** | `qa-starter-clinic`<br>*(Apex Dental Starter)* | `clinic-starter`<br>• Active<br>• 1 Branch Limit<br>• 2 Dentists Limit | • Admin: `admin.starter@synthetic.xoftware.internal`<br>• Doctor: `doctor.starter@synthetic.xoftware.internal`<br>• Staff: `staff.starter@synthetic.xoftware.internal` | Baseline patient chart sequence, appointment booking, chair availability, single-chair queue tickets. | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-01 --cleanup` |
| **QA-CLINIC-02** | `qa-pro-clinic`<br>*(Apex Dental Pro Flagship)* | `clinic-pro`<br>• Active<br>• Multi-chair DCC<br>• Advanced Analytics | • Admin: `admin.pro@synthetic.xoftware.internal`<br>• Doctor: `doctor.pro@synthetic.xoftware.internal`<br>• Staff: `staff.pro@synthetic.xoftware.internal` | **Full Master Clinical Journey:**<br>1. Completed past visit with model financial breakdown (₱2,500 Gross, ₱300 Disc, ₱1,000 Paid, ₱1,200 Bal).<br>2. Live open visit on chair ready for POS checkout payment.<br>3. Odontogram condition on FDI #46 and #11.<br>4. Multi-tender payment recording (Cash, GCash, Card). | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-02 --cleanup` |
| **QA-CLINIC-03** | `qa-expired-grace-clinic`<br>*(BGC Smiles Grace)* | `clinic-starter`<br>• Grace Period (+5 days)<br>• Writes Allowed | • Admin: `admin.grace@synthetic.xoftware.internal` | Operational write access permitted during grace window. Zero disruption to in-flight clinical documentation. | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-03 --cleanup` |
| **QA-CLINIC-04** | `qa-expired-lock-clinic`<br>*(BGC Smiles Expired)* | `clinic-starter`<br>• Expired (Locked)<br>• Read-Only Mode | • Admin: `admin.locked@synthetic.xoftware.internal` | Strict read-only enforcement. New encounters/payments rejected. **Data export guaranteed** (anti-hostage clause). | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-04 --cleanup` |
| **QA-CLINIC-08** | `qa-suspended-clinic`<br>*(Metro Dental Suspended)* | `clinic-pro`<br>• Suspended<br>• Mutations Denied | • Admin: `admin.suspended@synthetic.xoftware.internal` | Administrative suspension locks clinic mutations immediately. Historical data intact; tenant export accessible to Admin. | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-08 --cleanup` |
| **QA-CLINIC-09** | `qa-unsubscribed-clinic`<br>*(Unsubscribed Dental)* | `none`<br>• Cancelled / No Sub | • Admin: `admin.unsub@synthetic.xoftware.internal` | Safe denial with clear upgrade modal. Zero access to patient records. | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-09 --cleanup` |
| **QA-CLINIC-11** | `qa-multibranch-clinic`<br>*(Premier Multi-Branch)* | `clinic-pro`<br>• Multi-Branch (2 Active) | • Corp Admin: `admin.multibranch@synthetic.xoftware.internal`<br>• Makati Doc: `doctor.makati@synthetic.xoftware.internal`<br>• Ortigas Doc: `doctor.ortigas@synthetic.xoftware.internal` | Branch membership isolation. Makati doctor cannot view Ortigas queue, encounters, or patients. Corp admin switches branches cleanly. | `php artisan dentra:qa-fixtures --scenario=QA-CLINIC-11 --cleanup` |
| **QA-CLINIC-12** | `qa-starter-clinic` & `qa-pro-clinic` | Multi-Tenant Dual Membership | • Cross-Doc: `dr.rodriguez@synthetic.xoftware.internal` | One Central user with active doctor memberships in two distinct organizations. Validates session scoping and tenant isolation. | Automated cleanup via scenario teardown. |

---

## 3. Synthetic DCC Clinical & Billing Master Case (QA-CLINIC-02)

### A. The 8 Valid Clinical Domain States
The test lab models real-world transitions across all 8 supported lifecycle states:
1. **Registered Patient, No Appointment:** `Patient` created with encrypted demographics, assigned to branch.
2. **Scheduled Appointment:** `Appointment` booked with specific doctor, date/time, and procedure category.
3. **Checked-In / Waiting:** `QueueTicket` generated (`queue_type='fixed_one_hour'`, `status='waiting'`).
4. **In-Progress Encounter (DCC Chair Occupied):** `DentistChairSession` set to `occupied`, `PatientVisit` created in `status='open'`.
5. **Documented But Unfinished Treatment:** `ClinicalNote` with SOAP notes drafted; `VisitTreatmentLedger` rows staged; `PatientToothRecord` synchronized.
6. **Completed Treatment with Unpaid Invoice:** Visit discharged (`status='completed'`); `Invoice` generated with `payment_status='unpaid'`, `balance_due = total_amount`.
7. **Partially Paid Invoice:** POS checkout payment recorded (`PaymentTransaction` action `payment`, `amount < total_amount`); invoice updated to `payment_status='partial'`.
8. **Fully Paid Invoice & Closed Balance:** Final payment transaction recorded; `balance_due = 0.00`, `payment_status='paid'`, chair released back to `available`.

### B. Standard Model Financial Fixture
In strict compliance with the core completion directive:
* **Gross Charge:** ₱2,500.00
  - Procedure 1 (FDI #46 Composite Restoration): ₱1,500.00
  - Procedure 2 (Oral Prophylaxis Full Mouth): ₱1,000.00
* **Authorized Discount:** ₱300.00
  - Discount #46: ₱200.00
  - Discount Prophylaxis: ₱100.00
* **Net Charge:** ₱2,200.00
* **First Recorded Payment:** ₱1,000.00 (Cash, Ref: `CASH-REC-1001`)
* **Remaining Balance Due:** ₱1,200.00 (Invoice Status: `partial`)
* **Final Payment:** ₱1,200.00 (GCash / Card, Ref: `GCASH-SETTLE-2002`)
* **Closing Balance:** ₱0.00 (Invoice Status: `paid`)

---

## 4. Digital Index Card & Odontogram Technical Verification

### A. Digital Index Card 11-Column Specification
The table verifies the 11 authoritative columns derived from historical legacy analysis:
1. **Date / Time:** ISO Date of treatment.
2. **Tooth # (FDI):** 2-digit international FDI tooth notation (`11` through `48`), or `—` for non-tooth procedures.
3. **Procedure / Clinical Finding:** Official service snapshot from procedure catalog.
4. **Attending Doctor / Staff:** Attending clinician who signed the ledger row.
5. **Gross Fee:** Authoritative unit charge.
6. **Discount / Adj:** Explicit authorized concession.
7. **Net Fee:** Computed `max(0, Gross Fee - Discount)`.
8. **Paid Amount:** Cumulative payments allocated to this ledger row.
9. **Remaining Balance:** `max(0, Net Fee - Paid Amount)`.
10. **Remarks / Notes:** Attending clinician's treatment remarks or SOAP findings.
11. **Historical Source Badge:** `DENTRA V2 Cloud` vs `Legacy V1 Import`.

### B. Odontogram Synchronization Protocol
* Selecting tooth on interactive canvas filters ledger to that tooth.
* Adding a tooth-specific finding (e.g. Caries on #11) updates both `patient_tooth_records` and drafts a corresponding row in `visit_treatment_ledgers`.
* Non-tooth procedures (e.g. Oral Prophylaxis, Periapical X-Ray) remain visible and accessible in the index card without assigning a bogus tooth ID.
* Tri-mode view switching (`[ 🔀 Split View ]`, `[ 🦷 Graphical Odontogram ]`, `[ 📋 Legacy Digital Index Card ]`) is purely client-side layout transformation and never mutates database rows or duplicates line items.

---

## 5. Doctor & Staff Payment Security Policy

1. **Permitted Financial Operations:**
   - Both Doctors and Receptionist Staff can view invoices, collect payments, select tender methods (Cash, Card, GCash, Bank Transfer), record transaction references, and generate/print/email receipts.
2. **Restricted Operations (Separation of Duties):**
   - **Voiding Invoices:** Requires Clinic Administrator privilege; doctors cannot void finalized invoices.
   - **Discretionary Refunds:** Requires Clinic Administrator authorization; line staff cannot process cash payouts.
   - **Overpayment Protection:** Payments exceeding `balance_due + 0.001` are rejected fail-closed with `DomainException`.
   - **Idempotency & Replay Defense:** Submitting identical transaction references or duplicate payments within a 15-second window is rejected.

---

## 6. Cross-Clinic Privacy & Isolation Assurance

* **Synthetic Privacy Patient Test:**
  - Patient *Eduardo Dela Rosa* exists in `qa-starter-clinic` (`CHART-ST-PRIVACY`, ID: A).
  - Patient *Eduardo Dela Rosa* exists in `qa-pro-clinic` (`CHART-PRO-PRIVACY`, ID: B).
  - **Verification:** When authenticated under `qa-starter-clinic`, searching for "Eduardo" returns strictly Patient A. Patient B's medical history, appointments, invoices, and odontogram records are completely inaccessible.
* **Storage & Encryption:** All patient phone and email records are protected with AES-256-GCM envelope encryption and blind HMAC indexing (`email_lookup_hmac`, `phone_lookup_hmac`).
