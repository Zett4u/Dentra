# Legacy Doctor Command Center (DCC) & Patient Records Parity Analysis
**Subsystem:** Clinical Operations & Electronic Health Records (EHR)  
**Target Repository Analyzed:** `/home/zendrick/projects/ProjectClinic - Copy`  
**Deliverable File:** `docs/quality-control/dcc-parity/01-legacy-codebase-analysis.md`  
**Auditor:** Agent 1 — Legacy DCC Code Investigator (`dcc-code-inv`)  
**Status:** COMPLETE & VERIFIED  

---

## Executive Summary

This investigation performs an exhaustive, line-by-line architectural analysis of the original legacy PHP implementation of the **Doctor Command Center (DCC)** and **Patient Records (EHR)** subsystem in `/home/zendrick/projects/ProjectClinic - Copy`.

### Central Finding
The Doctor Command Center (`doctor_dashboard.php`, `doctor_workspace.php`) and the Patient Records module (`patient_records_list.php`) **do not operate on separate data stores or divergent business logic**. Instead, they share a **Single Source of Truth (SSOT)**:
1. **Shared View Layer:** Both interfaces embed the exact same UI component (`includes/components/digital_index_card.php`), styled identically and driven by the identical JavaScript controller (`window.DigitalIndexCard`).
2. **Dynamic Pane Integration (Micro-Frontend Architecture):** The DCC embeds `patient_records_list.php` directly into its modal and workspace tab containers (`#cw-overview-pane`, `#cw-timeline-pane`, `#cw-package-pane`, `#cw-billing-pane`) using DOM-parsed AJAX fetch routines, ensuring 100% data parity without duplication.
3. **Unified Backend API & Repository:** All clinical ledger mutations (row creation, inline edits, tooth notation, discounting, payments, and checkout) route through the exact same domain controller (`api/treatment_ledger.php`) and repository (`App\Domains\Workspace\Repositories\DigitalIndexCardRepository`).
4. **Shared Finalization Engine:** Both Doctor Chair Visit completion (`doctor_complete_visit.php`) and Desk Universal Checkout (`ehrTriggerFinalizeTransaction` via `api/treatment_ledger.php?action=finalize_transaction`) invoke the exact same core service method: `DigitalIndexCardRepository::finalizeTransaction()`.
5. **Shared Database Tables:** Both workflows manipulate the exact same database entities: `treatment_cards`, `treatment_plan_items`, `treatment_sessions`, `treatment_session_items`, `invoices`, `invoice_items`, `payment_transactions`, `patient_packages`, `package_payments`, `patient_visits`, and `queue_tickets`.

---

## 1. Architectural Topology & Component Decomposition

```mermaid
flowchart TD
    subgraph Frontend Interfaces
        DCC_Dash["Doctor Dashboard & DCC<br/><code>doctor_dashboard.php</code><br/><code>assets/js/doctor-command-center.js</code>"]
        DCC_Work["Doctor Workspace<br/><code>doctor_workspace.php</code><br/><code>assets/js/workspace-core.js</code>"]
        EHR_List["Patient Records & EHR<br/><code>patient_records_list.php</code><br/><code>resources/views/components/patient/floating_dock.php</code>"]
    end

    subgraph Shared View & Script Components
        DIC_Wrap["Treatment Card Wrapper<br/><code>includes/workspace/treatment_card_table.php</code>"]
        DIC_Comp["Digital Index Card Component<br/><code>includes/components/digital_index_card.php</code><br/><code>window.DigitalIndexCard</code>"]
        WS_View["Workspace Master View<br/><code>resources/views/doctor/workspace.php</code>"]
        ST_Tool["Sticky Action Toolbar<br/><code>resources/views/doctor/sticky_toolbar.php</code>"]
    end

    subgraph Unified Backend Endpoints
        API_Ledger["Treatment Ledger Endpoint<br/><code>api/treatment_ledger.php</code>"]
        API_Compl["Visit Completion Handler<br/><code>doctor_complete_visit.php</code>"]
        API_Revert["Visit Revert Handler<br/><code>doctor_revert_visit.php</code>"]
        API_Ajax["Patient Record AJAX<br/><code>ajax_get_patient_record.php</code>"]
        API_DCC["DCC AJAX<br/><code>doctor_command_center_ajax.php</code>"]
    end

    subgraph Domain Repositories & Services
        DIC_Repo["DigitalIndexCardRepository<br/><code>App\Domains\Workspace\Repositories\DigitalIndexCardRepository</code>"]
        PKG_Svc["PackageService<br/><code>App\Domains\Packages\Services\PackageService</code>"]
        DCC_Domain["DoctorCommandCenter Domain<br/><code>App\Domains\DoctorCommandCenter\...</code>"]
    end

    subgraph Single Source of Truth: Database
        T_Cards[("treatment_cards")]
        T_Items[("treatment_plan_items")]
        T_Sess[("treatment_sessions & items")]
        T_Invoices[("invoices & invoice_items")]
        T_Payments[("payment_transactions")]
        T_Packages[("patient_packages & package_payments")]
        T_Visits[("patient_visits")]
        T_Queue[("queue_tickets")]
    end

    %% Wiring DCC
    DCC_Dash --> WS_View
    DCC_Work --> WS_View
    WS_View --> DIC_Comp
    WS_View --> ST_Tool
    DCC_Dash -. "fetches HTML & injects panes" .-> EHR_List

    %% Wiring EHR
    EHR_List --> DIC_Wrap
    DIC_Wrap --> DIC_Comp

    %% Component to Backend
    DIC_Comp --> API_Ledger
    ST_Tool --> API_Compl
    ST_Tool --> API_Revert
    ST_Tool --> DIC_Comp
    EHR_List --> API_Ajax
    DCC_Dash --> API_DCC
    DCC_Dash --> API_Compl

    %% Backend to Domain
    API_Ledger --> DIC_Repo
    API_Compl --> DIC_Repo
    API_Ajax --> DIC_Repo
    API_Ajax --> PKG_Svc
    EHR_List --> PKG_Svc
    API_DCC --> DCC_Domain
    API_DCC --> PKG_Svc

    %% Domain to Database
    DIC_Repo --> T_Cards
    DIC_Repo --> T_Items
    DIC_Repo --> T_Sess
    DIC_Repo --> T_Invoices
    DIC_Repo --> T_Payments
    DIC_Repo --> T_Packages
    DIC_Repo --> T_Visits
    DIC_Repo --> T_Queue
    PKG_Svc --> T_Packages
    DCC_Domain --> T_Visits
    DCC_Domain --> T_Queue
```

---

## 2. Deep Dive: Doctor Command Center (DCC) Implementation

### 2.1 Workspace Views & Layout Composition
The Doctor Command Center exists in two operational modes:
1. **Embedded Modal / Drawer Workspace on Dashboard (`doctor_dashboard.php`):**
   - CSS Dependencies: `assets/css/doctor-command-center.css`, `assets/css/workspace.css`.
   - Line 82-86: Houses the workspace container `#dccWorkspaceContainer` which directly includes `resources/views/doctor/workspace.php` and `includes/workspace/completion_modals.php`.
   - Script Suite: Loads `assets/js/workspace-ledger.js`, `assets/js/workspace-attachments.js`, `assets/js/workspace-core.js`, and `assets/js/doctor-command-center.js`.
2. **Dedicated Fullscreen Clinical Workspace (`doctor_workspace.php`):**
   - Reads `visit_id` or `patient_id`.
   - If `visit_id <= 0` and `patient_id > 0`, it checks `patient_visits` for an open visit; if none exists, it automatically creates an open consultation visit on the fly:
     ```php
     $vIns = $db->prepare("INSERT INTO patient_visits (patient_id, doctor_id, queue_id, visit_type, status, started_at, created_at) VALUES (?, ?, 0, 'consultation', 'open', NOW(), NOW())");
     ```
   - Embeds `resources/views/doctor/workspace.php`.
   - Boots `WorkspaceCore.init({ visitId, patientId, doctorId, csrfToken, mode, isOpen })`.

### 2.2 Anatomical Structure of `resources/views/doctor/workspace.php`
`resources/views/doctor/workspace.php` is the master component shared across both views:
- **Header & Visit Context (`patient_header.php`):** Displays patient name, avatar initials, queue code, date, attending doctor, phone, age, and consultation mode badge.
- **Master Navigation Tabs (`#cwTabs`):**
  - `#cw-clinical-tab` ("Clinical Workspace"): Houses the live digital treatment card, summary metrics, attachments, and SOAP notes.
  - `#cw-overview-tab` ("Overview"): Mirrors the patient overview card from `patient_records_list.php`.
  - `#cw-timeline-tab` ("Timeline & Activity"): Mirrors historical visits and events from `patient_records_list.php`.
  - `#cw-package-tab` ("Packages"): Renders active clinic package contract, installment history, remaining balance, and draft payments.
  - `#cw-billing-tab` ("Invoices"): Renders the official invoice ledger and receipt links.
- **Summary Strip (`summary_strip.php`):**
  - Displays exactly 4 real-time metrics dynamically calculated and updated by JavaScript:
    1. Total Fees: `#<?= $wrapperId ?>_sum_fee`
    2. Package Discount: `#<?= $wrapperId ?>_sum_dc`
    3. Total Paid: `#<?= $wrapperId ?>_sum_paid`
    4. Today's Charges: `#<?= $wrapperId ?>_sum_today`
- **Clinical Treatment Ledger:**
  - Directly requires `includes/components/digital_index_card.php` (line 91).
- **Clinical Attachments & SOAP Notes:**
  - `includes/workspace/attachments.php` (X-rays, intraoral photos, documents).
  - `resources/views/doctor/soap_notes.php` (Subjective, Objective, Assessment, Plan notes with autosave to `patient_visits.clinical_summary`).
- **Sticky Action Toolbar (`resources/views/doctor/sticky_toolbar.php`):**
  - Floating pill toolbar at the bottom of the workspace with instant actions:
    - `Add Row` (`window.dccTriggerAddRow()` -> switches to clinical tab and calls `window.DigitalIndexCard.addRow()`).
    - `Save` (`#saveNotesBtn` -> saves clinical summary and calls `window.DigitalIndexCard.saveSheet()`).
    - `Package` (`window.dccTriggerPackageAction()` -> conditionally opens `recordPaymentModal` if balance > 0, or `availPackageModal` if no active package).
    - `Notes & History` (`openClinicalNotesHistoryModal()`).
    - `Revert` (`dccRevertQueue()` -> calls `doctor_revert_visit.php` with `action_type: 'revert'`).
    - `No Show` (`dccNoShow()` -> calls `doctor_revert_visit.php` with `action_type: 'noshow'`).
    - `Complete` (`dccCompleteVisit()` -> triggers visit finalization, invoice creation, and receipt modal).
    - `Close` (`dccCloseWorkspace()`).

---

## 3. Deep Dive: Patient Records Implementation

### 3.1 Patient Records Shell (`patient_records_list.php`)
`patient_records_list.php` serves as the primary medical records repository for receptionists, staff, and doctors:
- Tab structure: Overview, Timeline, Package, Billing, and Treatment Card.
- At line 2798, under the Treatment Card tab, it includes:
  ```php
  <?php require __DIR__ . '/includes/workspace/treatment_card_table.php'; ?>
  ```
- Looking inside `includes/workspace/treatment_card_table.php`:
  ```php
  <?php
  // includes/workspace/treatment_card_table.php - Unified Wrapper for Digital Index Card (Phase 7.5)
  if (!isset($patientId) || $patientId <= 0) {
      $patientId = (int)($_GET['patient_id'] ?? $_POST['patient_id'] ?? 0);
  }
  if (!isset($mode)) {
      $uRole = strtolower(trim((string)($_SESSION['user']['role'] ?? 'staff')));
      if (isset($isEditable) && $isEditable) {
          $mode = 'EDIT_DOCTOR';
      } elseif (in_array($uRole, ['doctor', 'doc', 'admin', 'superadmin'], true)) {
          $mode = 'EDIT_DOCTOR';
      } elseif (in_array($uRole, ['staff'], true)) {
          $mode = 'STAFF_PAYMENT';
      } else {
          $mode = 'READ_ONLY';
      }
  }

  require __DIR__ . '/../components/digital_index_card.php';
  ?>
  <script>
  window.TreatmentSpreadsheet = window.DigitalIndexCard;
  </script>
  ```
- **Conclusive Evidence 1:** `patient_records_list.php` does not implement its own treatment table. It delegates directly to `includes/components/digital_index_card.php`.

### 3.2 Floating Quick-Action Dock (`resources/views/components/patient/floating_dock.php`)
Rendered at line 3914 of `patient_records_list.php`:
- Displays action pills:
  - If patient is currently in chair (`$activeQueueTicket['status'] === 'current'`) and user is a doctor: renders `<a href="doctor_workspace.php?patient_id=<?= $selectedPatientId ?>">Go to Workspace</a>`.
  - If patient has an active package with remaining balance: renders `Enter Payment` (opens `#recordPaymentModal`).
  - If patient has no package: renders `Avail Package` (opens `#availPackageModal`).
  - Finalize Transaction: `<button id="ehrFloatingFinalizeBtn" onclick="ehrTriggerFinalizeTransaction(<?= $selectedPatientId ?>)">Finalize Transaction</button>`.
- Inside `floating_dock.php` JavaScript:
  ```javascript
  function ehrTriggerAddRow(wrapperId, patientId) {
      // Switches to treatment tab and calls window.DigitalIndexCard.addRow()
      window.DigitalIndexCard.addRow(effectiveWrapperId, patientId, true);
  }

  function ehrTriggerFinalizeTransaction(patientId) {
      // Calls window.DigitalIndexCard.finalizeTransaction()
      window.DigitalIndexCard.finalizeTransaction(wrapperId, patientId);
  }
  ```
- **Conclusive Evidence 2:** The action triggers on `patient_records_list.php` call the exact same client-side functions on `window.DigitalIndexCard` as the DCC sticky toolbar.

---

## 4. Single Source of Truth Proof: The Exact Data Flow

### 4.1 UI Component Convergence
Both subsystems converge onto `includes/components/digital_index_card.php`:
- **Table Element:** `<table class="table table-hover align-middle mb-0 dic-table" id="dic_table_<?= $patientId ?>">`
- **Columns (11 standard columns):**
  1. `Tdy` (Checkbox `.dic-today-chk`): Marks row for inclusion in today's visit / transaction.
  2. `Date` (Input `.dic-date`): Planned or completed date.
  3. `Treatment Procedure` (Input `.dic-procedure`): Procedure name.
  4. `Tooth` (Input `.dic-tooth`): FDI tooth number or range.
  5. `Fee` (Input `.dic-fee`): Procedure fee (₱).
  6. `Disc` (Input `.dic-dc`): Package or manual discount (₱).
  7. `Total` (Readonly text `.dic-total`): Net payable (`Fee - Disc`).
  8. `Paid` (Input `.dic-paid`): Amount paid today or cumulatively.
  9. `Bal` (Readonly text `.dic-bal`): Outstanding balance (`Total - Paid`).
  10. `Status` (Badge `.dic-status`): `SCHEDULED`, `PENDING`, `PARTIAL`, `COMPLETED`, `LOCKED`.
  11. `Act` (Action button): Delete/cancel row icon.

### 4.2 Dynamic Pane Synchronization (The Micro-Frontend Mechanism)
When a doctor opens a patient in the DCC (`assets/js/doctor-command-center.js`), lines 675–710 execute:
```javascript
fetch(`patient_records_list.php?patient_id=${patient.patient_id}&tab=overview`)
    .then(r => r.text())
    .then(html => {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');

        if (overviewPane) {
            const overviewContent = doc.getElementById('content-overview');
            if (overviewContent) overviewPane.innerHTML = overviewContent.innerHTML;
        }
        if (timelinePane) {
            const timelineContent = doc.getElementById('content-timeline');
            if (timelineContent) timelinePane.innerHTML = timelineContent.innerHTML;
        }
        if (packagePane) {
            const packageContent = doc.getElementById('content-package') || doc.getElementById('content-packages');
            if (packageContent) packagePane.innerHTML = packageContent.innerHTML;
        }
        if (billingPane) {
            const billingContent = doc.getElementById('content-billing');
            if (billingContent) billingPane.innerHTML = billingContent.innerHTML;
        }
    });
```
Furthermore:
1. **Dynamic Pagination Clicks (lines 2824–2855):** When a user paginates through billing invoices or package history inside DCC, `doctor-command-center.js` intercepts the click, fetches the target URL from `patient_records_list.php`, extracts the updated tab container via DOMParser, and re-renders the pane seamlessly.
2. **Package Modal Submissions (lines 3030–3100):** When `record_payment` or `avail_package` forms are submitted inside the DCC, the form action defaults to `patient_records_list.php`. Upon successful JSON response, `window.refreshDccPatientPanes(pId)` re-queries `patient_records_list.php` to refresh the overview, timeline, package, and billing panes in place.
3. **Draft Package Payment Deletion (lines 2857–2900):** Deleting a draft payment inside DCC posts `action: 'delete_package_payment'` to `patient_records_list.php`.

### 4.3 Unified Mutation Flow: `saveSheet` & `finalizeTransaction`

Both modules route all data modifications through the exact same flow:

```
[User edits row in UI: DCC or EHR]
               │
               ▼
   window.DigitalIndexCard.saveSheet()
               │
               ▼  HTTP POST (FormData)
      api/treatment_ledger.php (action = 'save_sheet')
               │
               ▼
DigitalIndexCardRepository::saveSheet($patientId, $rows, $userId)
               │
               ▼
SQL UPDATE/INSERT into treatment_plan_items
(Calculates net, discount %, validates non-negative fees, logs audit trail)
```

And when completing a visit or checking out:

```
[DCC: Sticky Toolbar "Complete"]                [EHR: Floating Dock "Finalize"]
               │                                                │
               ▼                                                ▼
     doctor_complete_visit.php                      api/treatment_ledger.php
(POST visit_id, treatment_item_ids)             (POST action='finalize_transaction')
               │                                                │
               ▼                                                ▼
DigitalIndexCardRepository::completeVisit()     DigitalIndexCardRepository::finalizeTransaction()
               │                                                │
               └───────────────────────┬────────────────────────┘
                                       ▼
                 DigitalIndexCardRepository::finalizeTransaction($params)
                                       │
     ┌─────────────────────────────────┴─────────────────────────────────┐
     ▼                                 ▼                                 ▼
Lock Selected Rows             Create Snapshot Session          Create Universal Invoice
FOR UPDATE on                  INSERT INTO                      INSERT INTO
treatment_plan_items           treatment_sessions &             invoices &
& package_payments             treatment_session_items          invoice_items
     │                                 │                                 │
     └─────────────────────────────────┼─────────────────────────────────┘
                                       ▼
                        Insert payment_transactions
                                       ▼
                       Update patient_packages balance
                                       ▼
                    IF visit_id > 0: Mark patient_visits
                    'completed' and queue_tickets 'done'
                                       ▼
                   Return unified receipt JSON & trigger modal
```

---

## 5. Comprehensive Backend Operations & Endpoint Catalog

| Endpoint URL | HTTP Method | Authorized Roles | Request Payload | Core Handler / Service | Affected Database Tables | Business Logic & Output |
|---|---|---|---|---|---|---|
| `api/treatment_ledger.php?action=fetch` | `GET` | Doctor, Staff, Admin | `patient_id` | `DigitalIndexCardRepository::loadCard()` | `treatment_plan_items`, `treatment_cards`, `patient_packages`, `clinic_packages` | Loads all ledger items, calculates totals (fee, discount, net, paid, bal, today's selections), and retrieves active package discount. |
| `api/treatment_ledger.php?action=save_sheet` | `POST` | Doctor, Admin (Staff restricted) | `patient_id`, `rows` (JSON string), `csrf_token`, `skip_receipt` | `DigitalIndexCardRepository::saveSheet()` | `treatment_plan_items`, `treatment_cards`, `treatment_ledger_edit_logs` | Upserts/inserts treatment plan items. Validates discounts (cannot exceed fee), balances, and locks immutable completed rows. |
| `api/treatment_ledger.php?action=toggle_select` | `POST` | Doctor, Admin | `id`, `patient_id`, `is_selected` | `DigitalIndexCardRepository::toggleSelect()` | `treatment_plan_items` | Toggles `is_selected_for_visit` flag (1 or 0) for visit chair inclusion. |
| `api/treatment_ledger.php?action=delete_row` | `POST` | Doctor, Admin | `id`, `patient_id` | `DigitalIndexCardRepository::cancelRow()` | `treatment_plan_items`, `treatment_ledger_edit_logs` | Sets row status to `cancelled` and unchecks visit selection. |
| `api/treatment_ledger.php?action=finalize_transaction` | `POST` | Doctor, Staff, Admin | `patient_id`, `treatment_item_ids` (JSON), `package_payment_ids` (JSON), `csrf_token` | `DigitalIndexCardRepository::finalizeTransaction()` | `treatment_plan_items`, `treatment_sessions`, `treatment_session_items`, `invoices`, `invoice_items`, `payment_transactions`, `patient_packages`, `package_payments` | Universal Desk Checkout: snapshots selected treatments, locks fully paid items as completed, transitions package payments to completed, generates invoice and receipt. |
| `api/treatment_ledger.php?action=audit_logs` | `GET` | Doctor, Staff, Admin | `patient_id`, `limit` | `DigitalIndexCardRepository::getAuditLogs()` | `treatment_ledger_edit_logs`, `treatment_cards`, `users` | Returns audit trail of edits, creations, cancellations, and fee updates. |
| `doctor_complete_visit.php` | `POST` | Doctor, Staff, Admin | `visit_id`, `patient_id`, `treatment_item_ids`, `package_payment_ids`, `notes`, `clinical_summary`, `csrf_token` | `DigitalIndexCardRepository::completeVisit()` via `doctor_complete_visit.php` | `patient_visits`, `queue_tickets`, `treatment_plan_items`, `treatment_sessions`, `treatment_session_items`, `invoices`, `invoice_items`, `payment_transactions`, `patient_packages`, `package_payments` | Chair Consultation Completion: validates active visit, delegates to `finalizeTransaction()`, completes `patient_visits`, marks queue ticket `done`, clears chair state, auto-advances next patient in queue, and publishes `queue.updated` event. |
| `doctor_revert_visit.php` | `POST` | Doctor | `visit_id`, `queue_id`, `appointment_id`, `action_type` (`revert` or `noshow`), `csrf_token` | `doctor_revert_visit.php`, `ChairStateRepository` | `patient_visits`, `visit_services`, `queue_tickets`, `appointments` | **Revert:** deletes open visit, returns queue ticket to `waiting`, sets chair state `available`.<br/>**No-Show:** cancels queue ticket, marks appointment `no_show`, frees chair, auto-calls next appointed ticket. |
| `ajax_get_patient_record.php` | `GET` | Doctor, Staff, Admin | `patient_id` | `ajax_get_patient_record.php`, `DigitalIndexCardRepository`, `PackageService` | `users`, `patient_assignments`, `queue_tickets`, `patient_packages`, `package_payments`, `appointments`, `patient_visits`, `invoices`, `invoice_items` | Full EHR patient snapshot: demographics, assigned doctor, chair status, package contract, appointment timeline, visit history, invoice list, and authoritative separate balances. |
| `patient_records_list.php` (POST Actions) | `POST` | Doctor, Staff, Admin | `action` (`avail_package`, `record_payment`, `delete_package_payment`, `complete_package`), `patient_id`, `package_id`, `patient_package_id`, `amount`, `remarks` | `App\Domains\Packages\Services\PackageService` | `patient_packages`, `package_payments`, `clinic_packages` | Canonical package contract operations. Staged draft payments are recorded with `status = 'draft'` for subsequent checkout finalization. |
| `doctor_command_center_ajax.php` | `GET` / `POST` | Doctor | `action` (`get_summary`, `accept_walkin`, `enroll_package`, `record_package_payment`) | `doctor_command_center_ajax.php`, `ChairStateRepository`, `PackageService` | `queue_tickets`, `patient_visits`, `users`, `patient_packages`, `package_payments` | DCC queue poller and operational actions: chair tracking, queue categorization (waiting, open time, walk-ins, completed, no-shows), walk-in chair claiming. |
| `api/v1/doctor_command_center.php` | `GET` / `POST` | Doctor | `action` (`get_summary`, `get_active_visit`, `accept_walkin`, `decline_walkin`, `accept_pending`, `save_soap`) | `App\Domains\DoctorCommandCenter\Controllers\DoctorCommandCenterController` | `queue_tickets`, `patient_visits`, `medical_records`, `visit_services`, `users` | RESTful Domain MVC DCC endpoint powering mobile and modern queue integrations. |
| `save_clinical_summary.php` | `POST` | Doctor | `visit_id`, `clinical_summary`, `csrf_token` | Direct PDO / MySQLi update | `patient_visits` | Updates `patient_visits.clinical_summary` during workspace notes autosave. |
| `get_procedure_templates.php` | `GET` | Doctor | `q` (query prefix) | Direct query | `procedure_templates` | Fast autocompletion for treatment procedure names, default fees, and tooth hints. |

---

## 6. Database Entity-Relationship & Schema Impact Matrix

### 6.1 Database Schema Inventory
The table below specifies every database table impacted by DCC and Patient Records operations, documenting exact column names, constraints, and relationships.

```mermaid
erDiagram
    users ||--o{ patient_visits : "patient or doctor"
    users ||--o{ treatment_cards : "patient"
    users ||--o{ patient_packages : "patient"
    users ||--o{ invoices : "patient or doctor"
    users ||--o{ queue_tickets : "patient or doctor"

    treatment_cards ||--o{ treatment_plan_items : "contains"
    treatment_cards ||--o{ treatment_sessions : "snapshots into"

    treatment_sessions ||--o{ treatment_session_items : "contains"
    treatment_plan_items ||--o{ treatment_session_items : "references"

    patient_visits ||--o{ treatment_sessions : "visit session"
    patient_visits ||--o{ invoices : "visit invoice"
    patient_visits ||--o| queue_tickets : "queue ticket"

    clinic_packages ||--o{ patient_packages : "template"
    patient_packages ||--o{ package_payments : "payments"

    invoices ||--o{ invoice_items : "line items"
    invoices ||--o{ payment_transactions : "transactions"

    treatment_plan_items ||--o{ invoice_items : "source_id (service)"
    package_payments ||--o{ invoice_items : "source_id (package)"
```

### 6.2 Table Specifications

#### 1. `treatment_cards`
- **Purpose:** Primary digital index card container per patient.
- **Columns:** `id` (PK, int), `patient_id` (FK -> users.id), `card_number` (varchar, e.g. `TC-20261120-123`), `status` (`'active'`, `'archived'`), `created_at`, `updated_at`.
- **Invariants:** Every patient has at least one active treatment card (`status = 'active'`). Auto-created via `DigitalIndexCardRepository::getOrCreateActiveCardId()` if absent.

#### 2. `treatment_plan_items` (The Universal Treatment Ledger)
- **Purpose:** Central tabular spreadsheet rows for all dental procedures, findings, fees, and payments.
- **Columns:**
  - `id` (PK, int)
  - `card_id` (FK -> treatment_cards.id)
  - `patient_id` (FK -> users.id)
  - `is_selected_for_visit` (tinyint: 1 = checked for today's visit/checkout, 0 = unchecked)
  - `planned_date` (date)
  - `completed_date` (date, null until finalized)
  - `visit_id_completed` (int, FK -> patient_visits.visit_id)
  - `finding` (text, diagnosis/notes)
  - `treatment` / `procedure_name` (varchar 255)
  - `tooth` / `tooth_number` (varchar 30)
  - `fee` / `standard_fee` (decimal 10,2)
  - `discount` (decimal 10,2)
  - `discount_percent` (decimal 5,2)
  - `paid` (decimal 10,2)
  - `balance` (decimal 10,2: calculated as `max(0, fee - discount - paid)`)
  - `status` (enum: `'pending'`, `'scheduled'`, `'partial'`, `'completed'`, `'locked'`, `'cancelled'`)
  - `created_by_user_id`, `updated_by_user_id`, `created_at`, `updated_at`

#### 3. `treatment_sessions` & `treatment_session_items`
- **Purpose:** Immutable legal medical record snapshot captured upon visit completion / transaction finalization.
- **`treatment_sessions` Columns:** `id` (PK), `card_id`, `visit_id`, `appointment_id`, `doctor_id`, `session_number`, `session_date`, `status` (`'locked_completed'`), `locked_at`, `locked_by_user_id`, `created_at`.
- **`treatment_session_items` Columns:** `id` (PK), `session_id`, `plan_item_id`, `tooth_number`, `procedure_name`, `standard_fee`, `discount_percent`, `actual_charged_fee`, `created_at`.

#### 4. `invoices` & `invoice_items`
- **Purpose:** Universal financial billing records. Created upon visit completion or desk checkout if payment collected > 0.
- **`invoices` Columns:** `invoice_id` (PK), `invoice_number` (varchar, e.g. `INV-20261120-1001`), `patient_id`, `doctor_id`, `visit_id`, `appointment_id`, `subtotal`, `total`, `invoice_status` (`'ready'`, `'void'`), `payment_status` (`'paid'`, `'partial'`, `'unpaid'`), `created_by_user_id`, `finalized_at`, `created_at`.
- **`invoice_items` Columns (Polymorphic Billing Line Items):** `item_id` (PK), `invoice_id`, `source_type` (`'service'` for treatments, `'package'` for package installments), `source_id` (points to `treatment_plan_items.id` or `package_payments.id`), `service_name_snapshot`, `unit_price_snapshot`, `line_total`, `quantity`.

#### 5. `payment_transactions`
- **Purpose:** Audit-compliant financial payment transactions.
- **Columns:** `transaction_id` (PK), `invoice_id`, `action` (`'payment'`, `'void'`), `amount`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `recorded_at`, `reason` (e.g. `"Doctor Chair Visit Checkout"`, `"Desk Universal Checkout"`).

#### 6. `patient_packages` & `package_payments`
- **Purpose:** Orthodontic / long-term prepaid clinical package contracts.
- **`patient_packages` Columns:** `id` (PK), `patient_id`, `package_id` (FK -> clinic_packages.id), `contract_amount`, `downpayment_amount`, `monthly_installment`, `remaining_balance`, `status` (`'ACTIVE'`, `'COMPLETED'`, `'CANCELLED'`), `created_at`.
- **`package_payments` Columns:** `id` (PK), `patient_package_id`, `visit_id`, `amount_paid`, `previous_balance`, `new_balance`, `payment_date`, `status` (`'draft'` when staged during consultation, `'completed'` upon checkout/visit complete, `'voided'`), `recorded_by`, `remarks`, `created_at`.

#### 7. `patient_visits`
- **Purpose:** Doctor clinical chair encounter.
- **Columns:** `visit_id` (PK), `patient_id`, `doctor_id`, `treating_doctor_id`, `appointment_id`, `queue_id`, `visit_type` (`'consultation'`, `'historical'`), `status` (`'open'`, `'completed'`), `chief_complaint`, `clinical_summary`, `treatment_notes`, `started_at`, `completed_at`, `created_at`.

#### 8. `queue_tickets`
- **Purpose:** Real-time clinic physical waiting line & chair tracking.
- **Columns:** `queue_id` (PK), `queue_code` (e.g. `W-001`, `A-002`), `queue_number`, `queue_date`, `patient_id`, `doctor_id` (attending/treating doctor), `scheduled_doctor_id` (original booking doctor), `appointment_id`, `visit_id`, `status` (`'waiting'`, `'pending'`, `'current'`, `'done'`, `'cancelled'`, `'no_show'`), `is_walk_in` (tinyint), `check_in_time`, `started_at`, `completed_time`, `created_at`.

---

## 7. State Transitions & Lifecycle Mechanics

### 7.1 Visit & Queue Lifecycle
```mermaid
stateDiagram-v2
    [*] --> CheckedIn: Patient arrives at clinic
    CheckedIn --> Waiting: Appointed ticket check-in
    CheckedIn --> Pending: Walk-in ticket check-in
    
    Pending --> Current: Doctor accepts walk-in
    Waiting --> Current: Doctor calls patient into Chair 1
    
    state Current {
        [*] --> OpenVisit: Creates patient_visits record (status='open')
        OpenVisit --> WorkspaceActive: Loads Digital Index Card & SOAP notes
        WorkspaceActive --> LedgerMutations: saveSheet / toggleSelect
    }
    
    Current --> Waiting: Doctor Reverts Visit (doctor_revert_visit.php)
    Current --> Cancelled: Doctor marks No Show (doctor_revert_visit.php)
    
    Current --> Done: Doctor Completes Visit (doctor_complete_visit.php)
    Done --> [*]: Invoices created, Queue Ticket marked 'done', Chair freed
```

### 7.2 Treatment Plan Item Lifecycle & Locking Rules
1. **Creation / Draft Save (`saveSheet`):**
   - If row has `fee > 0`, it is saved with `status = 'scheduled'`.
   - If row has `fee == 0`, it is saved with `status = 'pending'`.
   - Rows in draft mode are fully editable.
2. **Checkout / Visit Finalization (`finalizeTransaction`):**
   - **Fully Paid Items (`paid >= net`):** Transition to `status = 'completed'`, stamped with `completed_date = CURDATE()` and `visit_id_completed`. Once completed, rows become **immutable** (`$isOldLocked = true`). Any future `saveSheet` calls will ignore attempted modifications to completed rows.
   - **Partially Paid Items (`0 < paid < net`):** Remain in `status = 'scheduled'` (or `'partial'`), with `is_selected_for_visit = 0`. These rows **remain open** so the patient can make future installment payments across subsequent visits.
   - **Unpaid Scheduled Items (`fee > 0, paid == 0`):** Are unchecked (`is_selected_for_visit = 0`) and remain `status = 'scheduled'`. They are preserved on the card for future visits without triggering premature invoicing.
   - **Zero-Fee Finding Items (`fee == 0, paid == 0` with diagnosis text):** Transition to `status = 'completed'` and are snapshot into the treatment session as permanent clinical diagnostic records.

### 7.3 Financial Outstanding Separation Rule
The legacy codebase enforces a strict separation between two independent debt obligations in `DigitalIndexCardRepository::getPatientFinancialSummary()`:
1. **Package Balance:** Outstanding balance on active long-term installment contracts (`patient_packages.remaining_balance`).
2. **Treatment Outstanding:** Outstanding balance on procedural treatment ledger rows (`treatment_plan_items`). Calculated authoritatively as `max(0, fee - discount - paid)`, explicitly excluding items that are `'completed'`, `'cancelled'`, `'locked'`, or have `visit_id_completed > 0`.
3. **Core Architectural Rule:** These two balances are **never merged or summed together** on summary strips. They represent separate legal obligations.

---

## 8. Parity Directives for DENTRA V2 Implementation

To achieve 100% architectural, visual, and behavioral parity with the legacy DCC and Patient Records implementation, the following engineering directives must be maintained in DENTRA V2:

1. **Zero-Divergence Treatment Ledger:**
   - The React treatment grid in `resources/js/Pages/DCC/` and `resources/js/Pages/Patients/` must use the same underlying TypeScript interfaces and Inertia/REST endpoints.
   - Must support FDI two-digit tooth notation (e.g. `11`, `18`, `21`, `48`) and multi-tooth notation (e.g. `14-16`, `upper arch`).
2. **Real-Time 4-Metric Summary Strip:**
   - Must calculate `Total Fees`, `Package Discount`, `Total Paid`, and `Today's Charges` identically, with instant client-side updates upon checkbox toggling, fee entry, or discount modification.
3. **Draft Package Payment Staging:**
   - Package payments entered during a consultation must stage as `draft` and only finalize when checkout/completion occurs.
   - Deleting a draft payment must immediately restore the preview balance.
4. **Idempotent Visit Completion:**
   - Multiple clicks on "Complete" must be guarded against duplicate invoice generation using database row locks (`FOR UPDATE`) and transaction boundaries.
5. **Immediate Receipt Modal Trigger:**
   - Any transaction with `total_paid > 0.001` must trigger the BIR Sales Invoice / Official Receipt modal immediately upon completion without requiring page refresh.
6. **Queue Ticket State Synchronization:**
   - Completing a visit must immediately set `patient_visits.status = 'completed'` and `queue_tickets.status = 'done'`, freeing the doctor's chair for the next patient.

---

## 9. Conclusion

The legacy codebase inspection conclusively proves that:
- **`doctor_workspace.php` and `patient_records_list.php` share ONE SINGLE SOURCE OF TRUTH.**
- There are no separate databases, no duplicate procedure tables, and no divergent financial models.
- Both subsystems rely entirely on `includes/components/digital_index_card.php`, `api/treatment_ledger.php`, `DigitalIndexCardRepository`, and `PackageService`.
- DENTRA V2 can proceed with complete confidence that unifying DCC and Patient Records into a single authoritative component architecture preserves 100% of the original clinic's business logic.
