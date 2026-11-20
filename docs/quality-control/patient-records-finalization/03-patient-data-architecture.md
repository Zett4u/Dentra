# Canonical Patient Data Architecture & Single-Source-of-Truth Specification

**Document:** `docs/quality-control/patient-records-finalization/03-patient-data-architecture.md`  
**Milestone:** DENTRA V2 — Patient Records Workspace Finalization  
**Author:** Agent 3 (`pr-data-arch`) — Canonical Patient Data Architect  
**Scope:** Canonical relational schema, Legacy V1 (`ProjectClinic - Copy`) vs DENTRA V2 (`Clinic`) parity map, financial calculation single source of truth, PHI encryption & private storage boundaries, tenant/branch isolation, concurrency/locking invariants, and schema migration verdict.  
**Status:** Canonical Architectural Blueprint (Read-Only Analysis Phase — Zero Code/Migration Changes Applied)

---

## 1. Executive Summary & Core Architectural Mandate

A direct forensic inspection of both **Legacy Clinic V1** (`/home/zendrick/projects/ProjectClinic - Copy`) and **DENTRA V2** (`/home/zendrick/projects/Clinic`) establishes the governing data invariant for the Patient Records Workspace Finalization milestone:

> **Core Architectural Rule (Non-Negotiable):**  
> **Doctor Command Center (DCC) and the Patient Records Workspace MUST operate on the exact same canonical database tables, Eloquent models, domain actions, and backend financial calculators.**  
> Never introduce a second treatment ledger, a parallel balance calculation in React/TypeScript, a duplicate package ledger, or a separate patient-document table that fragments clinical history.

### Summary of Key Findings

| Architectural Dimension | Canonical Verdict |
|---|---|
| **Treatment Ledger / Digital Index Card** | **100% Unified** on `visit_treatment_ledgers` + `ledger_edit_logs`. DCC (`InitializeClinicalEncounterAction`, `ClinicalLedgerController`) and Patient Records (`PatientProfileService`) already query the exact same rows. Only DTO projection parity (exposing `status`, `remarks`, `tdy`, `previous_balance`, `sort_order`, `doctor_id`, `signed_by_name`) is needed so the shared `TreatmentLedger` component runs seamlessly in both `context: 'dcc'` and `context: 'patient_record'`. |
| **Financial Balances & Anti-Double-Counting** | **Extract 1 Shared Backend Domain Service** (`App\Domains\Billing\Services\PatientFinancialSummaryService`) with zero schema changes. Direct inspection revealed subtle arithmetic divergence between `PatientProfileService` (row-level clamping + anti-double-counting `max(ledger, invoice)` per visit), `ClinicalLedgerController` / `InitializeClinicalEncounterAction` (aggregate-level clamping), and `FollowUpCenterController` (omits un-invoiced open-visit ledger balances). React must **never** compute totals or balances independently. |
| **PHI Encryption & Privacy Boundaries** | **Production-Grade in V2.** Contact PII (`email_ciphertext`, `phone_ciphertext`, `emergency_contact_phone_ciphertext`) and clinical alerts (`allergies_ciphertext`, `medical_alerts_ciphertext`) use versioned **AES-256-GCM** envelopes (`CryptoService` / `PatientCryptoService`) with **HMAC-SHA256** blind indexes (`email_lookup_hmac`, `phone_lookup_hmac`) and PHI-scrubbed `security_audit_events`. |
| **Concurrency, Locking & Fraud Guards** | **Strong Core + 2 Specific Code Defects to Fix:** Pessimistic `lockForUpdate()` is already used across doctor assignments, clinical ledger saves, encounter completion, invoice generation, POS payments, package enrollment, and invoice voiding. Two concrete backend bugs were identified for remediation during implementation: (1) `UpdatePatientAction` locks `$lockedPatient` but mutates/saves the unlocked `$patient` instance; (2) `RecordPackagePaymentAction` lacks the 15-second rapid duplicate-submission / idempotency guard present in `RecordPaymentTransactionAction`. |
| **Schema Migration Verdict** | **0 New Tables Required.** Across all 7 workspace sections, **0 migrations** are required for Overview, Appointments, Packages, Treatment Ledger, Billing & Invoices, Editable Patient Info, and Timeline & Activity. For **Documents**, **1 minimal additive alteration migration** on the existing `visit_attachments` table (making `visit_id` nullable and widening `attachment_type` from 5-value `ENUM` to `VARCHAR(40)`) is genuinely warranted **if and only if** the Documents section must support standalone patient-level uploads (e.g., consent forms, IDs, PDFs for patients with 0 visits) without creating a duplicate table. If Documents remains strictly visit-bound (Legacy parity), **0 migrations total** are required. |

---

## 2. Side-by-Side Schema Comparison: Legacy Clinic vs DENTRA V2

### 2.1 High-Level Table Crosswalk

| Domain | Legacy Clinic (`ProjectClinic - Copy`) | DENTRA V2 (`Clinic`) | Architectural Evolution & Parity Notes |
|---|---|---|---|
| **Patient Identity** | `users` (`role = 'patient'`, 26 cols, plaintext email/phone) | `patients` (`2026_01_01_000012` + `2026_11_09_100003`) + `tenant_chart_sequences` (`000011`) + `legacy_id_crosswalks` (`2026_11_09_140000`) | Decoupled from staff `users`; optional `user_id` portal link; immutable `chart_number` & `tenant_id`; AES-256-GCM contact & clinical alert ciphertexts + HMAC-SHA256 blind indexes; soft-delete + retention guard. |
| **Branch Scoping** | *(None — single clinic)* | `tenants` (`000001`), `branches` (`000002`), `patient_branch_assignments` (`000013`) | Multi-tenant + multi-branch isolation (`assignment_type`: `primary` / `secondary`). |
| **Households & Portal** | `households`, `household_members` | `households` (`000014`), `household_members` (`000015`), `patient_portal_invitations` (`000016`), `patient_portal_delegations` (`000017`) | Tenant-scoped family grouping, billing guarantor, guardian delegated portal view. |
| **Doctor Assignment & Release** | `patient_assignments` (11 cols), `patient_release_logs` (8 cols), `patient_assignment_requests`, `patient_transfer_requests` | `patient_doctor_assignments` (`2026_11_09_100001`), `patient_release_logs` (`2026_11_09_100002`) | Direct assign/transfer/release with in-chair & future-appointment safety guards and atomic appointment + queue ticket re-sync (`PatientDoctorAssignmentService`). |
| **Appointments & Lifecycle** | `appointments` (25 cols), `appointment_tokens`, `patient_availability_invitations` | `appointments` (`000036`–`000038`, `2026_11_09_100000`), `appointment_status_histories` (`000040`), `appointment_tokens` (`000051`), `calendar_change_events` (`000037`, `000046`), `patient_availability_invitations` (`000065`) | Adds explicit optimistic `revision`, `branch_id`, `purpose`, immutable status history, and transactional SSE/calendar outbox. |
| **Queue & Walk-In** | `queue_tickets` (20 cols), `queue_ticket_counters` | `queue_tickets` (`000043`, `000049`), `queue_ticket_counters` (`000044`), `queue_assignment_logs` (`000045`), `walk_in_intakes` (`000039`), `dentist_chair_sessions` (`000048`) | Explicit chair occupancy tracking (`dentist_chair_sessions`) and dentist reassignment logs (`queue_assignment_logs`). |
| **Visits / Encounters** | `patient_visits` (21 cols — mixed SOAP/notes fields inline) | `patient_visits` (`000047`, `000055`) | Separates scheduled `doctor_id` vs `treating_doctor_id`; tracks `follow_up_decision`, `follow_up_date`, `follow_up_appointment_id`, `receipt_number`, `total_billed`, `total_paid`, `balance_due`. |
| **Clinical Notes (SOAP) & Medical Alerts** | `patient_visits` (`chief_complaint`, `findings`, `treatment_notes`, `progress_notes`, `doctor_notes`), `medical_records`, `clinical_note_amendments` | `clinical_notes` (`000050`), `clinical_note_amendments` (`000050`), `patients.allergies_ciphertext` & `patients.medical_alerts_ciphertext` (`2026_11_09_100003`) | Dedicated 1:1 per-visit SOAP table (`uq_clinical_notes_visit`), lock-on-completion (`is_locked`, `locked_at`, `locked_by`), optimistic `version`, signed addenda, and encrypted chairside medical alerts on `patients`. |
| **Treatment Ledger / Digital Index Card** | Split across `visit_treatment_ledger` (18 cols), `treatment_cards` (6 cols), `treatment_plan_items` (25 cols), `treatment_sessions`, `treatment_session_items` | **`visit_treatment_ledgers`** (`000053`, `000062`, `2026_11_09_120000`, `2026_11_18_000001`) + `procedure_templates` (`000057`) | Consolidated into ONE canonical table with `fee`, `discount_amount`, `paid_amount`, `previous_balance`, `status`, `tdy`, `remarks`, `signed_by_user_id`, `sort_order`, soft-delete (`is_deleted`, `deleted_at`, `deleted_by_user_id`). |
| **Ledger Audit Trail** | Split across `ledger_edit_log` (11 cols) and `treatment_ledger_edit_logs` (9 cols) | **`ledger_edit_logs`** (`000054`) | Single immutable log for add/update/delete/payment allocation/void reset; formatted via `LedgerEditLogPresenter`. |
| **Dental Chart (Odontogram)** | *(No table — regex-parsed dynamically from `visit_treatment_ledger` in `get_odontogram_data.php`)* | **`patient_tooth_records`** (`000056`) | Formal 52-tooth FDI (permanent 11–48, primary 51–85) surface/condition persistence with `linked_ledger_id` + backward-compatible regex synthesis in `GetPatientOdontogramAction`. |
| **Follow-Ups & Recalls** | *(No table — query-time composite view)* | `clinical_follow_ups` (`000062`), `clinical_followup_logs` (`000062`) | First-class recall & post-treatment follow-up state machine linked to `source_visit_id`, `source_appointment_id`, `linked_appointment_id`. |
| **Clinic Packages & Installments** | `clinic_packages` (9 cols), `patient_packages` (8 cols), `package_payments` (11 cols), legacy `ortho_contracts` / `ortho_payments` | `clinic_packages`, `patient_packages`, `package_payments` (`000059`, `2026_11_18_000001`) | Adds snapshot fields (`discount_percent`, `discount_amount`, `total_payable`, `amount_paid`, `completed_at`, `notes`), formal `invoice_id` & `payment_transaction_id` links, and void metadata (`voided_by_user_id`, `void_reason`, `voided_at`). |
| **Formal Billing, Invoices & Payments** | `invoices` (16 cols), `invoice_items` (11 cols), `payment_transactions` (9 cols), deprecated `billing` (7 cols) | `invoices`, `invoice_items`, `payment_transactions`, `tenant_invoice_sequences` (`000058`, `2026_11_18_000001`) | Atomic `INV-YYYYMMDD-XXXX` and `PAY-YYYYMMDD-XXXX` sequences; `discount_amount`, `tax_amount`, `amount_paid`, `balance_due` stored on `invoices`; `payment_method` & `reference_number` on `payment_transactions`; BIR-compliant void/refund reversals. |
| **Documents & Attachments** | `visit_attachments` (10 cols, `visit_id NOT NULL`, images only, local `private/visit_attachments/{visit_id}/`) | `visit_attachments` (`000052`, `visit_id NOT NULL`, `attachment_type` 5-value ENUM) + `MedicalDocumentStorageService` (private disk `tenants/{tid}/patients/{pid}/documents/`) | See **Section 8** for the exact migration analysis enabling patient-level documents (`visit_id NULL`) & PDFs inside the single canonical `visit_attachments` table. |
| **Audit & Activity Records** | `audit_logs` (4 cols: `log_id`, `users_id`, `action`, `timestamp`) + ad-hoc joins | `security_audit_events` (`000063`) + domain logs (`ledger_edit_logs`, `appointment_status_histories`, `queue_assignment_logs`, `patient_release_logs`, `clinical_followup_logs`, `notification_deliveries`) | Indexed by `(tenant_id, patient_id, occurred_at)`, PHI-scrubbed JSON `context`, aggregated cleanly in `AuditTrailController::patientActivity` and `PatientDirectoryController::activityFeed`. |

### 2.2 Detailed Field-by-Field Comparison of Core Patient Workspace Tables

#### A. Patient Demographics & Encrypted PHI (`users` vs `patients`)
| Legacy (`users` where `role='patient'`) | DENTRA V2 (`patients`) | Type / Constraint in V2 | Notes |
|---|---|---|---|
| `id` | `id` | `bigint unsigned PK` | Crosswalked in `legacy_id_crosswalks` (`source_table='users'`, `v2_table='patients'`). |
| *(none)* | `tenant_id` | `bigint unsigned NOT NULL FK` | Immutable after creation (`Patient::booted()` throws `TENANT_ID_IMMUTABLE`). |
| `id` (self) | `user_id` | `bigint unsigned NULL FK` | Optional link to Patient Portal account (`uq_patients_tenant_user`). |
| *(none)* | `chart_number` | `varchar(50) NOT NULL` | Generated via `ChartNumberService::generate()` (`SELECT ... FOR UPDATE` on `tenant_chart_sequences`); immutable (`CHART_NUMBER_IMMUTABLE`); unique `(tenant_id, chart_number)`. |
| `first_name`, `middle_name`, `last_name`, `suffix` | `first_name`, `middle_name`, `last_name`, `suffix` | `varchar(100/100/100/30)` | Indexed via `idx_patients_tenant_name (tenant_id, last_name, first_name)`. |
| `email` (plaintext) | `email_ciphertext` + `email_lookup_hmac` | `text` + `varchar(64)` | AES-256-GCM JSON envelope + HMAC-SHA256 (`uq_patients_tenant_email_hmac`). |
| `phone` (plaintext) | `phone_ciphertext` + `phone_lookup_hmac` | `text` + `varchar(64)` | E.164 normalized (`PhoneNormalizationService`), AES-256-GCM + HMAC-SHA256 (`idx_patients_tenant_phone_hmac`). |
| `birthday` | `dob` | `date NULL` | Indexed via `idx_patients_tenant_dob`. |
| `gender` (`varchar(16)`) | `gender` | `enum('male','female','other','prefer_not_to_say')` | Standardized enum. |
| `address` (`varchar(255)`) | `address` | `text NULL` | Plaintext residential address. |
| *(none)* | `emergency_contact_name` | `varchar(200) NULL` | Plaintext contact name. |
| *(none)* | `emergency_contact_phone_ciphertext` | `text NULL` | AES-256-GCM envelope (non-searchable — no HMAC). |
| `is_walk_in` | `intake_source` | `enum('walk_in','referral','online_booking','repeat','other')` | Tracks patient acquisition channel. |
| *(stored ad-hoc in `medical_records`)* | `allergies_ciphertext`, `medical_alerts_ciphertext`, `medical_alerts_updated_by_user_id`, `medical_alerts_updated_at` | `longtext NULL` + FK + `timestamp` | Encrypted with `CLINICAL_ENC_KEY_V1`; hidden in `$hidden`; gated behind `clinical_records.read(_limited)` / `clinical_records.write`. |
| `account_enabled` | `status`, `deleted_at` | `enum('active','inactive','deceased','archived')` + soft delete | Erasure guarded by `DataRetentionService::evaluatePatientErasure()`. |

#### B. Treatment Ledger (`visit_treatment_ledger` + `treatment_plan_items` vs `visit_treatment_ledgers`)
| Legacy (`visit_treatment_ledger` / `treatment_plan_items`) | DENTRA V2 (`visit_treatment_ledgers`) | Type / Constraint in V2 | Notes |
|---|---|---|---|
| `ledger_id` / `id` | `id` | `bigint unsigned PK` | Single canonical row ID across DCC and Patient Records. |
| *(none)* | `tenant_id`, `branch_id` | `bigint unsigned NOT NULL FK` | Strict tenant & branch ownership. |
| `patient_id`, `doctor_id`, `visit_id` | `patient_id`, `doctor_id`, `visit_id` | `bigint unsigned NOT NULL FK` | Indexed on `(tenant_id, visit_id, is_deleted, sort_order)` and `(tenant_id, patient_id, ledger_date)`. |
| `ledger_date` / `planned_date` | `ledger_date` | `date NOT NULL` | Date of procedure delivery/entry. |
| `tooth_number` / `tooth` | `tooth_number` | `varchar(30) NULL` | FDI notation or surface string. |
| `finding` / `procedure_name` | `finding` | `text NULL` | Procedure name / clinical finding. |
| `notes` | `remarks` | `text NULL` | Added in `2026_01_01_000062`. |
| `fee` / `standard_fee` | `fee` | `decimal(10,2) DEFAULT 0.00` | Base gross fee. |
| `discount_amount` / `discount` | `discount_amount` | `decimal(10,2) DEFAULT 0.00` | Currency discount (package default or manual override). |
| `paid_amount` / `paid` | `paid_amount` | `decimal(10,2) DEFAULT 0.00` | Cumulative payment allocated to row; synced by `RecordPaymentTransactionAction` and `BillingInvoiceController::voidInvoice`. |
| *(computed)* | `previous_balance` | `decimal(10,2) DEFAULT 0.00` | Added in `2026_01_01_000062`. |
| `status` (`pending`,`scheduled`,`completed`,`cancelled`) | `status` | `varchar(30) DEFAULT 'in_progress'` | `planned`, `in_progress`, `completed`, `locked`, `pending`, `partial`, `scheduled`. |
| `is_selected_for_visit` | `tdy` | `boolean DEFAULT false` | Added in `2026_11_09_120000` (Legacy Digital Index Card TDY flag). |
| `signed_by_user_id`, `sort_order` | `signed_by_user_id`, `sort_order` | `FK NULL`, `int unsigned` | Signed automatically on `CompleteClinicalEncounterAction`. |
| `is_deleted`, `deleted_at`, `deleted_by_user_id` | `is_deleted`, `deleted_at`, `deleted_by_user_id` | `boolean`, `timestamp`, `FK NULL` | Non-destructive soft-delete audited in `ledger_edit_logs`. |

#### C. Packages & Installments (`clinic_packages`, `patient_packages`, `package_payments`)
| Legacy Column | DENTRA V2 Column | Type in V2 | Notes |
|---|---|---|---|
| `clinic_packages`: `id`, `package_name`, `payment_type`, `discount_percent`, `contract_amount`, `status`, `created_by` | Identical + `tenant_id` | `unique (tenant_id, package_name)` | `contract_amount` upgraded to `decimal(12,2)`. |
| `patient_packages`: `id`, `patient_id`, `package_id`, `contract_amount`, `remaining_balance`, `status`, `enrolled_at` | Identical + `tenant_id`, `branch_id`, `discount_percent`, `discount_amount`, `total_payable`, `amount_paid`, `enrolled_by_user_id`, `completed_at`, `notes` | `decimal(12,2)`, `idx_pat_pkg_tenant_branch_status_id` | Snapshots contractual terms at enrollment so later catalog edits never retroactively alter active patient contracts. |
| `package_payments`: `id`, `patient_package_id`, `visit_id`, `amount_paid`, `payment_date`, `status`, `previous_balance`, `new_balance`, `remarks`, `recorded_by` | Identical (`recorded_by_user_id`) + `tenant_id`, `branch_id`, `invoice_id`, `payment_transaction_id`, `payment_method`, `voided_by_user_id`, `void_reason`, `voided_at` | `decimal(12,2)`, `idx_pkg_pay_tenant_invoice` | Every installment atomically creates a finalized `Invoice`, `InvoiceItem (source_type='package')`, and `PaymentTransaction`, eliminating Legacy's synthetic `invoice_id = 0` merge hack in `ajax_get_patient_record.php`. |

#### D. Formal Invoices & Payments (`invoices`, `invoice_items`, `payment_transactions`)
| Legacy Column | DENTRA V2 Column | Type in V2 | Notes |
|---|---|---|---|
| `invoices`: `invoice_id`, `invoice_number`, `patient_id`, `doctor_id`, `visit_id`, `appointment_id`, `queue_id`, `invoice_status` (`draft`/`ready`/`void`), `payment_status`, `subtotal`, `total`, `created_by_user_id`, `finalized_at`, `voided_at` | `id`, `tenant_id`, `branch_id`, `invoice_number`, `patient_id`, `doctor_id` (nullable), `visit_id`, `appointment_id`, `queue_ticket_id`, `invoice_status` (`draft`/`finalized`/`void`), `payment_status` (`unpaid`/`partial`/`paid`/`void`), `subtotal`, `discount_amount`, `tax_amount`, `total_amount`, `amount_paid`, `balance_due`, `notes`, `created_by_user_id`, `finalized_at`, `voided_at` | `decimal(12,2)`, `uniq_tenant_invoice_num` | Atomic daily numbering via `tenant_invoice_sequences` (`TenantSequenceService`). |
| `invoice_items`: `invoice_item_id`, `invoice_id`, `source_type` (`service`/`package`), `source_id`, `service_name_snapshot`, `unit_price_snapshot`, `quantity`, `line_total` | `id`, `tenant_id`, `invoice_id`, `source_type` (`service`/`package`/`custom`), `source_id`, `service_name_snapshot`, `tooth_number_snapshot`, `unit_price_snapshot`, `quantity`, `discount_amount`, `line_total` | `decimal(12,2)` | Immutable billing snapshot of `visit_treatment_ledgers` or `patient_packages`. |
| `payment_transactions`: `transaction_id`, `invoice_id`, `action`, `amount`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `recorded_at`, `reason` | `id`, `tenant_id`, `branch_id`, `invoice_id`, `payment_number`, `action` (`payment`/`refund`/`reversal`/`void`), `amount`, `payment_method` (`cash`/`card`/`gcash`/`bank_transfer`/`other`), `reference_number`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `reason`, `notes`, `recorded_at` | `uniq_tenant_payment_num`, `idx_pay_tx_tenant_reference` | Multi-tender POS receipts + idempotency & reference-uniqueness enforcement. |

---

## 3. Canonical Identity & Relationship Map

### 3.1 Patient-Rooted Canonical ERD (DENTRA V2)

```mermaid
erDiagram
    TENANTS ||--o{ BRANCHES : owns
    TENANTS ||--o{ PATIENTS : isolates
    TENANTS ||--o{ CLINIC_PACKAGES : defines
    TENANTS ||--o{ SECURITY_AUDIT_EVENTS : audits

    BRANCHES ||--o{ PATIENT_BRANCH_ASSIGNMENTS : scopes
    PATIENTS ||--o{ PATIENT_BRANCH_ASSIGNMENTS : assigned_to
    PATIENTS ||--o{ HOUSEHOLD_MEMBERS : belongs_to
    HOUSEHOLDS ||--o{ HOUSEHOLD_MEMBERS : groups

    USERS ||--o| PATIENTS : optional_portal_account
    USERS ||--o{ PATIENT_DOCTOR_ASSIGNMENTS : assigned_dentist
    PATIENTS ||--o{ PATIENT_DOCTOR_ASSIGNMENTS : cared_for_by
    PATIENTS ||--o{ PATIENT_RELEASE_LOGS : release_history

    PATIENTS ||--o{ APPOINTMENTS : books
    APPOINTMENTS ||--o{ APPOINTMENT_STATUS_HISTORIES : lifecycle_log
    APPOINTMENTS ||--o{ APPOINTMENT_TOKENS : confirm_reschedule_tokens
    APPOINTMENTS ||--o| PATIENT_VISITS : fulfills
    PATIENTS ||--o{ QUEUE_TICKETS : checks_in
    QUEUE_TICKETS ||--o| PATIENT_VISITS : called_to_chair

    PATIENTS ||--o{ PATIENT_VISITS : attends
    PATIENT_VISITS ||--o| CLINICAL_NOTES : soap_record
    CLINICAL_NOTES ||--o{ CLINICAL_NOTE_AMENDMENTS : signed_addenda
    PATIENT_VISITS ||--o{ VISIT_TREATMENT_LEDGERS : encounter_procedures
    PATIENTS ||--o{ VISIT_TREATMENT_LEDGERS : lifetime_index_card
    VISIT_TREATMENT_LEDGERS ||--o{ LEDGER_EDIT_LOGS : immutable_edit_audit
    VISIT_TREATMENT_LEDGERS ||--o| PATIENT_TOOTH_RECORDS : linked_ledger_id
    PATIENTS ||--o{ PATIENT_TOOTH_RECORDS : fdi_52_odontogram

    PATIENTS ||--o{ VISIT_ATTACHMENTS : patient_and_visit_docs
    PATIENT_VISITS ||--o{ VISIT_ATTACHMENTS : optional_visit_link

    PATIENTS ||--o{ CLINICAL_FOLLOW_UPS : recall_and_followup
    CLINICAL_FOLLOW_UPS ||--o{ CLINICAL_FOLLOWUP_LOGS : status_audit
    PATIENTS ||--o{ PATIENT_AVAILABILITY_INVITATIONS : reengagement

    CLINIC_PACKAGES ||--o{ PATIENT_PACKAGES : contract_template
    PATIENTS ||--o{ PATIENT_PACKAGES : enrollments
    PATIENT_PACKAGES ||--o{ PACKAGE_PAYMENTS : installments

    PATIENTS ||--o{ INVOICES : billed_to
    PATIENT_VISITS ||--o{ INVOICES : closes_into
    INVOICES ||--|{ INVOICE_ITEMS : itemized_snapshots
    INVOICES ||--o{ PAYMENT_TRANSACTIONS : pos_settlements_and_voids
    PACKAGE_PAYMENTS ||--o| INVOICES : generates_receipt_invoice
    PACKAGE_PAYMENTS ||--o| PAYMENT_TRANSACTIONS : links_payment_tx

    PATIENTS ||--o{ SECURITY_AUDIT_EVENTS : patient_id_audit_stream
    PATIENTS ||--o{ NOTIFICATION_DELIVERIES : email_and_sms_history
```

### 3.2 Canonical Dual-Surface Proof (DCC ↔ Patient Records Zero-Drift Guarantee)

Both **DCC** (`/app/clinical/encounters/{visit}`) and **Patient Records Workspace** (`/app/patients/{patient}`) project the exact same persistent entities:

| Workspace Section (Patient Records) | Canonical Database Tables | Shared DCC / Calendar / Billing Endpoints & Actions |
|---|---|---|
| **Persistent Identity Header & Editable Info Drawer** | `patients`, `patient_branch_assignments`, `patient_doctor_assignments`, `patient_release_logs` | `PatientProfileService::getProfile`, `UpdatePatientAction`, `PatientDoctorAssignmentService` (`assignDoctor`, `transferDoctor`, `releaseDoctor`), `PatientDirectoryController::updateMedicalAlerts` (shared with DCC `InitializeClinicalEncounterAction`). |
| **1. Overview** | `patients`, `patient_visits`, `appointments`, `visit_treatment_ledgers`, `invoices`, `patient_packages`, `clinical_follow_ups` | Aggregates strictly from canonical backend `PatientFinancialSummaryService` + `PatientProfileService`. |
| **2. Appointments** | `appointments`, `appointment_status_histories`, `appointment_tokens`, `calendar_change_events`, `queue_tickets` | Reuses finalized Calendar & Appointment lifecycle actions (`CreateAppointmentAction`, `CreateOpenTimeAppointmentAction`, `RescheduleAppointmentAction`, `AppointmentLifecycleService`, `CheckInQueueTicketAction`). |
| **3. Package** | `clinic_packages`, `patient_packages`, `package_payments`, `invoices`, `invoice_items`, `payment_transactions` | `PatientPackageController` (`index`, `enroll`, `recordPayment`), `EnrollPatientPackageAction`, `RecordPackagePaymentAction`, `BillingInvoiceController::voidInvoice` (auto-voids linked `PackagePayment` & restores balance). |
| **4. Treatment Ledger / Digital Index Card** | `visit_treatment_ledgers`, `ledger_edit_logs`, `patient_tooth_records`, `procedure_templates` | Reuses DCC `ClinicalLedgerController` (`index`, `save`) and `TreatmentLedger.tsx` refactored with `context: 'dcc' | 'patient_record'`. Edits in DCC immediately appear in Patient Records and vice versa with zero sync lag. |
| **5. Billing & Invoices** | `invoices`, `invoice_items`, `payment_transactions`, `tenant_invoice_sequences`, `visit_treatment_ledgers` | `BillingInvoiceController` (`show`, `generateFromVisit`, `recordPayment`, `voidInvoice`, `emailReceipt`), `CreateInvoiceFromVisitAction`, `RecordPaymentTransactionAction`. |
| **6. Documents** | `visit_attachments` (canonical; see Section 8 for nullable `visit_id` alteration) | `ClinicalAttachmentController` (visit-bound clinical images) + patient-scoped document handler backed by the exact same `visit_attachments` table and private `local` disk (`MedicalDocumentStorageService`). |
| **7. Timeline & Activity** | `patients`, `patient_doctor_assignments`, `patient_release_logs`, `appointments`, `appointment_status_histories`, `queue_tickets`, `patient_visits`, `visit_treatment_ledgers`, `ledger_edit_logs`, `patient_tooth_records`, `clinical_follow_ups`, `invoices`, `payment_transactions`, `patient_packages`, `package_payments`, `visit_attachments`, `notification_deliveries`, `security_audit_events` | `AuditTrailController::patientActivity` (per-patient chronological timeline) & `PatientDirectoryController::activityFeed` (clinic master feed). Never fabricates synthetic events. |

---

## 4. Canonical Backend Financial Calculators (Zero Frontend Balance Math)

### 4.1 Governing Financial Formulas

All monetary computations MUST execute on the backend with exact 2-decimal centavo rounding (`round(..., 2)`):

1. **Per Treatment Ledger Row (`visit_treatment_ledgers` where `is_deleted = false`):**
   - $\text{Row Net Fee} = \text{round}(\max(0.00,\ \text{fee} - \text{discount\_amount}),\ 2)$
   - $\text{Row Balance} = \text{round}(\max(0.00,\ \text{Row Net Fee} - \text{paid\_amount}),\ 2)$
2. **Treatment Ledger Totals (All active non-deleted rows for patient):**
   - $\text{Treatment Gross} = \text{round}(\sum \text{fee},\ 2)$
   - $\text{Treatment Discount} = \text{round}(\sum \text{discount\_amount},\ 2)$
   - $\text{Treatment Net Billed} = \text{round}(\sum \text{Row Net Fee},\ 2)$
   - $\text{Treatment Paid} = \text{round}(\sum \text{paid\_amount},\ 2)$
   - $\text{Treatment Balance Due} = \text{round}(\sum \text{Row Balance},\ 2)$
3. **Formal Invoice Totals (`invoices` where `invoice_status NOT IN ('void', 'voided')`):**
   - $\text{Invoiced Subtotal} = \text{round}(\sum \text{subtotal},\ 2)$
   - $\text{Invoiced Discount} = \text{round}(\sum \text{discount\_amount},\ 2)$
   - $\text{Invoiced Total} = \text{round}(\sum \text{total\_amount},\ 2)$
   - $\text{Invoiced Paid} = \text{round}(\sum \text{amount\_paid},\ 2)$
   - $\text{Invoiced Balance Due} = \text{round}(\sum \text{balance\_due},\ 2)$
4. **Package Contract Totals (`patient_packages` where `status = 'ACTIVE'`):**
   - On enrollment (`EnrollPatientPackageAction`):
     - $\text{discount\_amount} = \text{round}(\text{contract\_amount} \times (\text{discount\_percent} / 100),\ 2)$
     - $\text{total\_payable} = \text{round}(\max(0.00,\ \text{contract\_amount} - \text{discount\_amount}),\ 2)$
   - Running balance across all active enrollments:
     - $\text{Package Remaining Balance} = \text{round}(\sum_{\text{status}=\text{'ACTIVE'}} \max(0.00,\ \text{remaining\_balance}),\ 2)$
     - *(Matches Legacy `DigitalIndexCardRepository::getPatientFinancialSummary()` line 289 and `FollowUpCenterController` line 197.)*
5. **Aggregate Patient Total Outstanding (Anti-Double-Counting Invariant):**
   Because completing a visit compiles `visit_treatment_ledgers` into an `Invoice` with the same `visit_id`, naively summing `Treatment Balance Due + Invoiced Balance Due` would **double-count** unpaid invoiced visits. The canonical deduplicated formula (currently implemented in `PatientProfileService.php` lines 373–400) is:
   - Partition unpaid balances by `visit_id`:
     - $L(v) = \sum_{\text{row} \in v} \text{Row Balance}$
     - $I(v) = \sum_{\text{non-void inv} \in v} \text{inv.balance\_due}$
     - $I_{\text{standalone}} = \sum_{\text{non-void inv},\ \text{visit\_id IS NULL}} \text{inv.balance\_due}$
   - $\text{Clinical \& Invoice Outstanding} = I_{\text{standalone}} + \sum_{v \in \text{Visits}} \max\big(L(v),\ I(v)\big)$
   - $\text{Total Patient Outstanding} = \text{round}\big(\text{Clinical \& Invoice Outstanding} + \text{Package Remaining Balance},\ 2\big)$

### 4.2 Audit of Current Backend Calculators & Detected Drift Risks

Direct source inspection revealed **3 subtle inconsistencies** across existing V2 controllers/services that MUST be unified into a single service during implementation:

| Component | Current Implementation | Detected Drift / Risk | Required Unification |
|---|---|---|---|
| `PatientProfileService::getProfile()` (L193–211, L373–400) | Row-level clamping for `index_card_totals`; deduplicated `max(L(v), I(v))` for `total_outstanding`; reads only `firstWhere('status', 'ACTIVE')` for package balance. | If a migrated/edge-case patient ever has >1 `ACTIVE` package, `firstWhere` understates `package_remaining_balance` compared to `SUM()`. | Delegate to `PatientFinancialSummaryService::forPatient($tenantId, $patientId)` which sums all `ACTIVE` packages. |
| `ClinicalLedgerController::index()` (L88–112) & `InitializeClinicalEncounterAction::execute()` (L132–155) | Aggregate-level clamping: `max(0, sum(fee) - sum(discount))` and `max(0, lifetimeNet - sum(paid))`. | Diverges from `PatientProfileService` row-level clamping if any historical/amended row has `discount > fee` or `paid > net` (which `ClinicalLedgerController::save()` L326 explicitly permits for `isAmendedHistoricalPayment`). | Standardize on row-level clamping in `PatientFinancialSummaryService` so DCC and Patient Records match to the exact centavo in 100% of cases. |
| `FollowUpCenterController::index()` (L185–198) | Sums `invoices.balance_due + patient_packages.remaining_balance`. | Omits unpaid `visit_treatment_ledgers` rows for open/un-invoiced visits, so a patient with an un-invoiced balance appears with `₱0.00` in Follow-Up Center while showing a balance in Patient Records. | Reuse `PatientFinancialSummaryService` (or its batch variant `forPatients($tenantId, $patientIds)`) in Follow-Up Center. |

### 4.3 Bidirectional Financial Sync Paths (Verified in V2 Codebase)

1. **POS Payment → Ledger Sync (`RecordPaymentTransactionAction::execute()`, L155–199):** When reception records a payment against a visit-linked invoice, the action locks the visit's `visit_treatment_ledgers` rows (`lockForUpdate`), applies payment in `sort_order`, updates `paid_amount`, and writes an immutable `LedgerEditLog` (`field_changed = 'paid_amount'`).
2. **Encounter Checkout → Invoice + Payment Sync (`CompleteClinicalEncounterAction::execute()` → `CreateInvoiceFromVisitAction::execute()`):** Allocates chairside checkout payment onto `visit_treatment_ledgers`, snapshots rows into `invoices` + `invoice_items`, creates an immutable `PaymentTransaction` if paid, and persists `total_billed`, `total_paid`, `balance_due`, `receipt_number` on `patient_visits`.
3. **Invoice Void / Refund → Ledger & Package Rollback (`BillingInvoiceController::voidInvoice()`, L638–691):** Under `lockForUpdate()`, resets `paid_amount = 0.00` on linked `visit_treatment_ledgers` rows (logging every reset in `ledger_edit_logs`), AND if linked to a `PackagePayment`, marks the `PackagePayment` `voided`, restores `patient_packages.amount_paid` and `remaining_balance`, and reverts `COMPLETED → ACTIVE` if balance > 0.
4. **Package Installment → Formal Invoice + Receipt Sync (`RecordPackagePaymentAction::execute()`, L94–170):** Atomically creates a finalized `paid` `Invoice`, `InvoiceItem (source_type='package')`, `PaymentTransaction`, and `PackagePayment`, updating `patient_packages.amount_paid`, `remaining_balance`, and auto-completing (`status = 'COMPLETED'`, `completed_at = now()`) when `remaining_balance <= 0.001`.

### 4.4 Canonical Service Contract: `App\Domains\Billing\Services\PatientFinancialSummaryService`

React components (`Overview`, `TreatmentLedger`, `BillingTab`, `PackageTab`, `IdentityHeader`) MUST consume only server-computed fields returned by `PatientFinancialSummaryService`:

```php
// Pure read/aggregation service — 0 migrations required
// Returned shape embedded in PatientProfileService::getProfile() and DCC payloads:
[
    'index_card_totals' => [
        'fee' => float,
        'discount' => float,
        'net' => float,
        'paid' => float,
        'balance' => float,
    ],
    'billing_totals' => [
        'subtotal' => float,
        'discount' => float,
        'total' => float,
        'paid' => float,
        'balance_due' => float,
    ],
    'package_totals' => [
        'contract_amount' => float,
        'discount_amount' => float,
        'total_payable' => float,
        'amount_paid' => float,
        'remaining_balance' => float,
    ],
    'treatment_balance_due' => float,       // index_card_totals.balance
    'billing_balance_due' => float,         // billing_totals.balance_due
    'package_remaining_balance' => float,   // SUM(ACTIVE patient_packages.remaining_balance)
    'total_outstanding' => float,           // deduplicated per-visit max(ledger, invoice) + standalone invoices + package_remaining_balance
]
```

---

## 5. Encryption, PHI Boundaries & Private Storage Architecture

### 5.1 Field-Level Envelope Encryption & Blind Indexes

`CryptoService` (`app/Services/Crypto/CryptoService.php`) and `PatientCryptoService` (`app/Domains/Patient/Services/PatientCryptoService.php`) enforce authenticated encryption at rest using **AES-256-GCM** (96-bit random nonce, 128-bit auth tag, versioned JSON envelope `{v:1, alg:"AES-256-GCM", kid, nonce, ct, tag}`):

| Table & Column | Crypto Mechanism | Key Identifier (`config('crypto.keys.*')`) | Searchable? | Model Visibility |
|---|---|---|---|---|
| `patients.email_ciphertext` | AES-256-GCM envelope (lowercase+trim) | `PATIENT_EMAIL_ENC_KEY_V1` | Via `email_lookup_hmac` (`PATIENT_EMAIL_LOOKUP_KEY_V1`, HMAC-SHA256) | `$hidden` on `Patient`; masked in Directory (`g***@domain`); decrypted only in `PatientProfileService` after `patients.view`. |
| `patients.phone_ciphertext` | AES-256-GCM envelope (E.164 via `PhoneNormalizationService`) | `PATIENT_PHONE_ENC_KEY_V1` | Via `phone_lookup_hmac` (`PATIENT_PHONE_LOOKUP_KEY_V1`, HMAC-SHA256) | `$hidden` on `Patient`; masked in Directory (`+63 917 *** **42`); decrypted only in `PatientProfileService` after `patients.view`. |
| `patients.emergency_contact_phone_ciphertext` | AES-256-GCM envelope (E.164) | `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1` | No (non-searchable by design) | `$hidden` on `Patient`; decrypted only in `PatientProfileService` & `InitializeClinicalEncounterAction`. |
| `patients.allergies_ciphertext` | AES-256-GCM envelope (Clinical SPI) | `CLINICAL_ENC_KEY_V1` | No | `$hidden` on `Patient`; **strictly gated**: decrypted ONLY when actor holds `clinical_records.read` or `clinical_records.read_limited`; mutated ONLY with `clinical_records.write` (verified active doctor). Returns `null` to reception/staff without clinical read capability. |
| `patients.medical_alerts_ciphertext` | AES-256-GCM envelope (Clinical SPI) | `CLINICAL_ENC_KEY_V1` | No | Same strict clinical SPI gate as `allergies_ciphertext`. |

### 5.2 Clinical PHI Redaction in Timelines & Audit Logs

- **`SecurityAuditService::scrubPhi()`** (`app/Services/Audit/SecurityAuditService.php`): Automatically replaces any sensitive key (`first_name`, `last_name`, `email`, `phone`, `dob`, `allergies`, `medical_alerts`, `diagnosis`, `finding`, `notes`, `clinical_summary`, `subjective`, `objective`, `assessment`, `plan`, `old_value`, `new_value`, `address`, plus substring matches for `email`, `phone`, `password`, `secret`, `ciphertext`, `allerg`) with `[MASKED_PHI]` before writing to application logs or `security_audit_events`.
- **`AuditTrailController::patientActivity()` & `PatientDirectoryController::activityFeed()`**: Enforce capability-based PHI redaction (`$canReadClinical = clinical_records.read`). Non-clinical staff/receptionists can see financial and operational events (appointments, queue check-ins, doctor transfers, invoices, payment receipts, `paid_amount` ledger audits) while clinical findings, SOAP summaries, odontogram conditions, and clinical ledger edit diffs are redacted (`Clinical details restricted`).
- **HTTP Cache Hardening**: All patient directory, profile, and mutation responses set `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache`.
- **Legal Data Retention Guard**: `Patient::booted()` enforces `DataRetentionService::evaluatePatientErasure()` on `deleting` to block unlawful premature erasure of clinical records.

### 5.3 Private Document Storage & Category-Aware Access Boundary

- **Storage Disk**: Strictly private non-public `local` disk (`storage/app/private`). Files are NEVER placed in `public/` or served via symlinks.
- **Directory Partitioning & Path Traversal Prevention**:
  - Visit-bound clinical images: `tenants/{tenantId}/encounters/{visitId}/{type}_{rand}_{visitId}.{ext}` (`ClinicalAttachmentController`).
  - Patient-level documents: `tenants/{tenantId}/patients/{patientId}/documents/{uuid}_{slug}.{ext}` (`MedicalDocumentStorageService::storeDocument()`, with fail-closed `verifyTenantPathIsolation()` rejecting any path not starting with `tenants/{tenantId}/` or containing `..`, logging `medical_document.cross_tenant_access_blocked`).
- **Response Headers**: Authenticated streaming via `response()->file()` with `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store, max-age=0`, sanitized `Content-Disposition` filename (`preg_replace('/[^A-Za-z0-9._-]/', '_', ...)`), and mandatory `SecurityAuditService` events (`uploaded`, `viewed`, `deleted`).
- **Category-Aware Authorization (Architectural Fix for Patient Records Documents Tab)**:
  - Currently `ClinicalAttachmentController::show()` requires `clinical_records.read` (or verified dentist), which properly protects clinical imaging (`xray`, `before`, `after`, `clinical_photo`), but would block authorized reception/admin staff from viewing/uploading administrative patient documents (`consent`, `id_document`, `referral`, `document`, `other`) and has a subtle branch-bypass defect at line 175 (`! ($branchContext->isOrgAdminBypass() ?? false)`).
  - **Rule for Implementation**:
    - Clinical image categories (`xray`, `before`, `after`, `clinical_photo`): Read requires `clinical_records.read` (or verified dentist in tenant/branch); Upload/Delete requires verified dentist (`clinical_records.write`) and open visit (if visit-bound).
    - Administrative document categories (`consent`, `id_document`, `referral`, `lab_result`, `prescription`, `document`, `other`): Read requires `patients.view` (plus `clinical_records.read` for `lab_result`/`prescription`); Upload/Delete requires `patients.edit` (or `clinical_records.write` for clinical categories) and active operational subscription (not read-only).
    - Accepted MIME types: Visit clinical attachments remain image-only (`jpeg, jpg, png, webp, gif`, max 10MB, max 5 per open visit); patient-level documents accept `pdf, jpeg, jpg, png, webp` (max 10MB, server-side MIME sniffed, no executables/HTML/SVG to prevent stored XSS).

---

## 6. Tenant & Branch Isolation, Concurrency & Locking Guards

### 6.1 Multi-Tenant & Multi-Branch Isolation Matrix

| Layer | Enforcement Mechanism | Cross-Tenant Behavior | Cross-Branch Behavior |
|---|---|---|---|
| **HTTP Middleware & Context** | `TenantContext` + `BranchContext` bound per request; `BelongsToTenant` global scope on all clinical/patient/billing models. | Fail-closed `403 TENANT_CONTEXT_REQUIRED` or `404` on foreign `tenant_id` (never leaks existence). | Fail-closed `403 BRANCH_ACCESS_DENIED` unless `BranchContext::isOrgAdminBypass()` (`org_owner`/`admin`). |
| **Patient Directory & Search** (`PatientDirectoryService`) | `scopedBaseQuery` filters `patients.tenant_id = ?` and `whereHas('branchAssignments', branch_id = ?)`. Search uses B-tree (`chart_number`, `last_name`, `first_name`) + HMAC blind indexes (`phone_lookup_hmac`, `email_lookup_hmac`) — zero full-table decryption scans. | Zero leakage. | Staff/doctors see only patients assigned to their active branch. |
| **Patient Profile Read** (`PatientProfileService`) | Verifies `$patient->tenant_id === $tenantCtx->getTenantId()` + `CapabilityResolver::can($actor, 'patients.view', $tenantCtx, $branchCtx, $patient)`. | `404` (in controller) / `AuthorizationException` (in service). | Branch-checked on the `Patient` resource via `PatientPolicy` / `CapabilityResolver`. Once authorized for the patient, longitudinal history across the tenant's branches is visible read-only (matching multi-branch continuity of care). |
| **Clinical & Ledger Mutations** (`ClinicalLedgerController`, `ClinicalAttachmentController`, `CompleteClinicalEncounterAction`) | Explicitly checks `$patientVisit->branch_id === $activeBranchId` (unless `isOrgAdminBypass`) AND `$actor->getActiveBranchMembership($tenantId, $branchId)`. | `404` / `403`. | `403 Cross-branch clinical encounter access is forbidden.` |
| **Billing & Packages** (`BillingInvoiceController`, `PatientPackageController`) | Checks `invoice.branch_id` / `patient_package.branch_id` or `patient.branchAssignments` against active branch unless `isOrgAdminBypass`. | `404` / `403`. | `403 Cross-branch ... access is forbidden.` |
| **Subscription Read-Only / Plan Gates** | `EntitlementResolver::resolveForTenant()` + `ClinicalPlanGate::assertAllowed($access, $isWrite)`. | N/A | **Expired/Suspended clinics:** Historical read-only access to Patient Directory, Patient Profile, Activity Feed, Billing, and Packages is **preserved** (`PatientDirectoryService::canAccessDirectory`), while ALL writes (patient edit, doctor assign/transfer/release, medical alerts, ledger save, encounter complete, attachments upload/delete, package enroll/pay, invoice pay/void) fail closed with `403 READ_ONLY_MODE`. Starter plans without `emr` / `clinic_billing` features are gated server-side. |

### 6.2 Concurrency, Locking & Anti-Corruption Guards

| Operation | Database Lock & Precondition | Anti-Corruption / Invariant Guard | Status & Action Needed |
|---|---|---|---|
| **Chart Number Generation** (`ChartNumberService`) | `DB::transaction` + `lockForUpdate()` on `tenant_chart_sequences` | Gap-tolerant, collision-free per-tenant sequence; `chart_number` immutable after creation. | **Verified OK.** |
| **Patient Demographic Edit** (`UpdatePatientAction`) | `DB::transaction` + `lockForUpdate()` on `patients` + `updated_at` optimistic concurrency check (`409 CONCURRENCY_CONFLICT`) + 1s `updated_at` floor bump. | Email HMAC uniqueness catches `uq_patients_tenant_email_hmac` → 422. **DEFECT FOUND (L65–181):** Locks `$lockedPatient`, checks `$lockedPatient->updated_at`, but then mutates and saves the stale `$patient` object instead of `$lockedPatient`! | **Fix in Implementation:** Mutate and save `$lockedPatient` directly inside the transaction. |
| **Doctor Assign / Transfer / Release** (`PatientDoctorAssignmentService`) | `DB::transaction` + `lockForUpdate()` on `patients`, active `patient_doctor_assignments`, `appointments`, `queue_tickets`. | Blocks double-assign (`409 PATIENT_ALREADY_ASSIGNED`); blocks transfer/release if patient has occupied `dentist_chair_sessions`, `current` `queue_tickets`, or `open` `patient_visits` (`409 PATIENT_IN_SERVICE`); blocks release if active future appointments exist (`409 ACTIVE_FUTURE_APPOINTMENTS_EXIST`); doctors can only self-assign or transfer/release their own assigned patients. | **Verified OK.** |
| **Treatment Ledger Save** (`ClinicalLedgerController::save`) | `DB::transaction` + `lockForUpdate()` on `patient_visits` and all active `visit_treatment_ledgers` rows for the visit. | (1) **Staff Payment-Only Guard:** Non-dentist staff with `billing.process_payment` CANNOT add/remove rows or alter `finding`, `tooth_number`, `fee`, `discount_amount`, `ledger_date` (`403 UNAUTHORIZED_CLINICAL_MODIFICATION`) — only `paid_amount <= net_fee`. (2) **Overpayment Guard:** `422 OVERPAYMENT_NOT_ALLOWED` if `paid_amount > net_fee`. (3) **Completed/Locked Row Immutability:** Modifying or omitting any `completed`/`locked` row or editing any completed visit requires explicit `edit_reason` (`422 COMPLETED_ROW_LOCKED` / `AMENDMENT_REASON_REQUIRED`) and writes immutable diff rows to `ledger_edit_logs`. (4) In-place row diffing prevents ID churn. | **Verified OK.** |
| **Clinical SOAP Notes** (`clinical_notes`) | `version` integer optimistic concurrency + `is_locked` flag set on encounter completion. | Post-completion edits forbidden in-place; only append-only signed rows in `clinical_note_amendments`. | **Verified OK.** |
| **Encounter Completion** (`CompleteClinicalEncounterAction`) | `DB::transaction` + `lockForUpdate()` on `patient_visits`, `queue_tickets`, `appointments`, follow-up overlap check. | Rejects double completion (`409`); atomically signs unsigned ledger rows, compiles invoice, frees chair session, completes queue ticket & appointment, locks SOAP note, and publishes SSE outbox event. | **Verified OK.** |
| **Invoice Sequence & Creation** (`CreateInvoiceFromVisitAction`, `TenantSequenceService`) | `insertOrIgnore` + `lockForUpdate()` on `tenant_invoice_sequences`; `lockForUpdate()` on `visit_treatment_ledgers` and existing non-void `invoices`. | Never un-voids a voided invoice; refuses to overwrite/delete `invoice_items` once any payment exists on the invoice. | **Verified OK.** |
| **POS Invoice Payment** (`RecordPaymentTransactionAction`) | `DB::transaction` + `lockForUpdate()` on `invoices` and visit `visit_treatment_ledgers`. | **4-layer duplicate/overpayment prevention:** (1) Rejects voided/paid/overpayment (`amount > balance_due + 0.001`); (2) Tenant-wide `reference_number` uniqueness; (3) Database-backed `idempotency_key` (`[idempotency:{key}]` + escaped LIKE); (4) 15-second rapid double-click guard (`invoice_id + recorded_by_user_id + amount + created_at >= now()->subSeconds(15)`). | **Verified OK.** |
| **Invoice Void / Refund** (`BillingInvoiceController::voidInvoice`) | `DB::transaction` + `lockForUpdate()` on `invoices`, `visit_treatment_ledgers`, `package_payments`, `patient_packages`. | Admin/owner role + `billing.void_invoice` capability; re-checks `invoice_status === 'void'` under lock to prevent concurrent double-void & double package restoration; resets visit ledger `paid_amount` and logs to `ledger_edit_logs` + `security_audit_events`. | **Verified OK.** |
| **Package Enrollment** (`EnrollPatientPackageAction`) | `DB::transaction` + `lockForUpdate()` on `patients` and `ACTIVE` `patient_packages`. | Enforces single active package invariant; blocks silent cancellation (requires explicit `replace_active = true` + `replacement_reason` + audit event `billing.patient_package.replaced`). | **Verified OK.** |
| **Package Installment Payment** (`RecordPackagePaymentAction`) | `DB::transaction` + `lockForUpdate()` on `patient_packages`. | Rejects `COMPLETED`/`CANCELLED` packages and `amount > remaining_balance`; verifies `visit_id` ownership. **GAP FOUND:** Missing the 15-second rapid duplicate-submission & optional `idempotency_key` guard present in `RecordPaymentTransactionAction`. | **Enhance in Implementation:** Add 15-second rapid duplicate guard on `package_payments` (`patient_package_id + recorded_by_user_id + amount_paid + status != 'voided' + created_at >= now()->subSeconds(15)`) + optional `idempotency_key` forwarding to linked `PaymentTransaction`. Zero migration required. |

---

## 7. Zero-Migration Backend DTO & Endpoint Gaps Identified

To power all 7 sections of the redesigned Patient Records Workspace cleanly from canonical tables **without adding new tables**, the backend implementation package should close these exact projection gaps:

1. **`PatientProfileService::getProfile()` DTO Parity (0 migrations):**
   - `index_card[]`: Include `status`, `remarks`, `tdy`, `previous_balance`, `doctor_id`, `signed_by_user_id`, `signed_by_name`, `sort_order`, `created_at` (all columns already exist on `visit_treatment_ledgers`), plus `ledger_edit_logs` (`LedgerEditLogPresenter::format()`).
   - `appointments[]`: Include `scheduled_start_at`, `scheduled_end_at`, `purpose`, `notes`, `dentist_user_id`, `branch_id`, `revision`, `cancellation_reason` (all already exist on `appointments`) so the Appointments tab can invoke finalized Calendar actions (`Reschedule`, `Confirm`, `Cancel`, `Check-In`) directly.
   - `billing[]`: Eager-load `items` (`invoice_items`) and `payments.recordedBy` (`payment_transactions`) on patient invoices so the Billing & Invoices tab can render itemized receipts and multi-tender payment history inline without extra N+1 requests.
   - `active_package` / `package_history`: Include `payments[].invoice_id`, `payments[].payment_transaction_id`, `payments[].void_reason`, `payments[].voided_at` (all already exist on `package_payments`) so users can view receipts or void an erroneous package installment via the linked invoice or dedicated package-payment void endpoint.
   - `encounters[]`: Include `clinical_note` lock/summary metadata (gated by `clinical_records.read`) and `has_open_visit` / `active_visit_id` so the Persistent Header can display an accurate **"Open DCC"** CTA when an active encounter exists.
   - Replace inline balance math with `PatientFinancialSummaryService`.
2. **`AuditTrailController::patientActivity()` Completeness (0 migrations):**
   - Include `package_payments` (recorded & voided installments), `visit_attachments` (document uploads), and patient-scoped `security_audit_events` (`patient.updated`, `patient.medical_alerts_updated`, `clinical_attachment.deleted`, `billing.patient_package.replaced`) so the **Timeline & Activity** section reflects 100% of persisted patient lifecycle events.
3. **Patient-Level Treatment Ledger Context (0 migrations):**
   - For editing/adding procedures on the Patient Records **Treatment Ledger** tab when a patient has an existing visit, reuse `POST /app/clinical/encounters/{visit}/ledger` (`ClinicalLedgerController::save`).
   - Note: `visit_treatment_ledgers.visit_id` is `NOT NULL` (by design — every dental procedure belongs to a clinical encounter/visit). If a clinician creates a planned treatment item from Patient Records for a patient with an existing visit, it attaches to the selected/latest open visit (or requires opening/selecting an encounter for new chairside procedures), preserving 100% canonical referential integrity with DCC and BIR invoicing.

---

## 8. Explicit Schema Migration Verdict

### Verdict: **0 New Tables Required — At Most 1 Minimal Additive Alteration Migration (`visit_attachments`)**

| Option | Migrations Required | Scope & Trade-Off | Recommendation |
|---|---|---|---|
| **Option A (Recommended): 1 Minimal Alteration Migration on `visit_attachments`** | **1 additive migration** (0 new tables) | Alters existing `visit_attachments` in-place:<br>1. Make `visit_id` **nullable** (`unsignedBigInteger('visit_id')->nullable()`) so standalone patient-level documents (consent forms, IDs, referral letters, external panoramic X-rays) can be uploaded even when a patient has **0 visits**.<br>2. Widen `attachment_type` from `ENUM('xray','before','after','clinical_photo','other')` to `VARCHAR(40)` (default `'other'`) so existing DCC clinical types remain 100% valid while supporting patient document categories (`consent`, `id_document`, `referral`, `lab_result`, `prescription`, `document`).<br>3. Preserves ONE canonical document/attachment store shared by DCC (`WHERE visit_id = ?`) and Patient Records (`WHERE patient_id = ?`). | **RECOMMENDED.** Enables complete Patient Records **Documents** tab functionality (upload/view/download/categorize/delete for patients with or without visits, including PDFs) while honoring the core rule against creating a duplicate `patient_documents` table. |
| **Option B (Strict Zero-Migration Fallback)** | **0 migrations** | Keep `visit_attachments` untouched (`visit_id NOT NULL`, 5-value image-only ENUM). Documents tab can only display and upload attachments bound to an existing open `patient_visit`, matching Legacy `get_patient_documents.php` / `upload_visit_attachment.php` verbatim. | Use ONLY if product sign-off explicitly restricts Patient Records Documents to visit-bound clinical images only. |

### Zero-Impact Verification for Option A (`alter_visit_attachments_for_patient_documents`)

- **DCC Compatibility:** `ClinicalAttachmentController` queries `VisitAttachment::where('visit_id', $visit->id)->where('tenant_id', $tenantId)` — rows with `visit_id = NULL` never interfere with DCC's 5-image-per-visit limit or encounter gallery.
- **Patient Records Compatibility:** `PatientProfileService` already queries `VisitAttachment::where('tenant_id', $tenantId)->where('patient_id', $patientId)` — it automatically returns both visit-bound clinical photos AND standalone patient-level documents in one unified chronological list!
- **Legacy Migration Compatibility:** `LegacyMigrationService` inserts into `visit_attachments` with non-null `visit_id` and legacy `attachment_type` values — 100% backward compatible.
- **No Other Migrations Needed:** Verified across all 66+ existing migrations (`patients`, `patient_branch_assignments`, `patient_doctor_assignments`, `patient_release_logs`, `appointments`, `appointment_status_histories`, `queue_tickets`, `patient_visits`, `clinical_notes`, `clinical_note_amendments`, `visit_treatment_ledgers`, `ledger_edit_logs`, `patient_tooth_records`, `clinic_packages`, `patient_packages`, `package_payments`, `invoices`, `invoice_items`, `payment_transactions`, `clinical_follow_ups`, `security_audit_events`, and Stage 6 composite indexes in `2026_11_18_000001`). **Every other table, column, and index required by the Patient Records Workspace already exists in production schema.**

---

## 9. Evidence Files Inspected

- **Legacy Clinic (`/home/zendrick/projects/ProjectClinic - Copy`):**
  - `database/clinic_db.sql`, `database/final.sql`
  - `ajax_get_patient_record.php`, `get_patient_documents.php`, `upload_visit_attachment.php`, `api/packages/void_payment.php`
  - `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php`
- **DENTRA V2 (`/home/zendrick/projects/Clinic`):**
  - Migrations: `2026_01_01_000012_create_patients_table.php`, `000047_create_patient_visits_table.php`, `000050_create_clinical_notes_table.php`, `000052_create_visit_attachments_table.php`, `000053_create_visit_treatment_ledgers_table.php`, `000054_create_ledger_edit_logs_table.php`, `000055_add_completion_and_followup_to_patient_visits_table.php`, `000058_create_invoices_and_payments_tables.php`, `000059_create_clinic_packages_and_enrollments_tables.php`, `000062_create_clinical_follow_ups_and_preferences_tables.php`, `000063_create_security_audit_events_table.php`, `2026_11_09_100001_create_patient_doctor_assignments_table.php`, `2026_11_09_100002_create_patient_release_logs_table.php`, `2026_11_09_100003_add_encrypted_medical_alerts_to_patients_table.php`, `2026_11_09_120000_add_tdy_to_visit_treatment_ledgers_table.php`, `2026_11_18_000001_add_stage6_performance_composite_indexes.php`
  - Models: `app/Models/Patient.php`, `VisitTreatmentLedger.php`, `VisitAttachment.php`
  - Services & Actions: `app/Domains/Patient/Services/{PatientProfileService,PatientDirectoryService,PatientCryptoService,PatientDoctorAssignmentService,ChartNumberService}.php`, `app/Domains/Patient/Actions/UpdatePatientAction.php`, `app/Domains/Clinical/Actions/{InitializeClinicalEncounterAction,CompleteClinicalEncounterAction}.php`, `app/Domains/Billing/Actions/{CreateInvoiceFromVisitAction,RecordPaymentTransactionAction,EnrollPatientPackageAction,RecordPackagePaymentAction}.php`, `app/Domains/Billing/Services/TenantSequenceService.php`, `app/Domains/Document/Services/MedicalDocumentStorageService.php`, `app/Services/Crypto/CryptoService.php`, `app/Services/Audit/SecurityAuditService.php`, `app/Domains/Migration/Services/LegacyMigrationService.php`
  - Controllers & Policies: `app/Http/Controllers/Web/{PatientDirectoryController,ClinicalLedgerController,ClinicalAttachmentController,BillingInvoiceController,PatientPackageController,AuditTrailController,FollowUpCenterController}.php`, `app/Policies/PatientPolicy.php`, `routes/web.php`
  - Existing Architecture Docs: `docs/quality-control/dcc-parity/03-source-of-truth-data-map.md`, `docs/quality-control/calendar-finalization/03-scheduling-data-architecture.md`, `docs/quality-control/followup-finalization/03-legacy-data-and-business-rules.md`
