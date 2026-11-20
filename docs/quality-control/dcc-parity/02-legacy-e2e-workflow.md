# Legacy DCC & Patient Record Treatment Ledger E2E Workflow Reconstruction

**Document Reference:** `docs/quality-control/dcc-parity/02-legacy-e2e-workflow.md`  
**Investigation Source Codebase:** `/home/zendrick/projects/ProjectClinic - Copy`  
**Target Parity System:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Investigating Agent:** `dcc-e2e-chk` (Legacy DCC End-to-End Checker)  
**Status:** Complete & Verified Against Source Code

---

## Executive Summary & Architecture Overview

In the legacy clinic architecture, the **Doctor Command Center (DCC)** and the **Patient Records Treatment Ledger** share a single unified source of truth for clinical treatment data: the **Digital Index Card (DIC)**. Rather than maintaining separate data stores for chair-side clinical encounters versus administrative patient records, the legacy codebase utilizes a shared relational schema centered on `treatment_cards`, `treatment_plan_items`, `treatment_sessions`, `patient_visits`, `invoices`, and `patient_packages`.

The user interface components:
1. **Doctor Command Center (DCC)** (`doctor_dashboard.php` -> `#dccWorkspaceCollapse` -> `resources/views/doctor/workspace.php`)
2. **Clinical Standalone Workspace** (`doctor_workspace.php` -> `resources/views/doctor/workspace.php`)
3. **Patient Records EHR** (`patient_records_list.php` -> `includes/workspace/treatment_card_table.php` -> `includes/components/digital_index_card.php`)

All three views instantiate the **exact same master component**: `includes/components/digital_index_card.php` powered by `assets/js/workspace-ledger.js` / `DigitalIndexCard` and backed by `api/treatment_ledger.php` and `DigitalIndexCardRepository.php`.

Below is the definitive 14-step end-to-end workflow reconstruction tracing every interaction, data payload, state transition, calculation rule, and edge case.

---

## Step 1: Patient Selection & Identification

### 1.1 Doctor Command Center (DCC) Entry Point
* **Primary URL:** `doctor_dashboard.php`
* **Trigger Actions:**
  - Clicking **"Next Patient"** / **"Call"** (`clinicDcc.callPatient(queueId, chairId)`)
  - Accepting a walk-in (`clinicDcc.acceptWalkin(ticketId)`)
  - Clicking **"Workspace"** on an active chair or table row (`clinicDcc.openWorkspace(chairId)`)
* **Patient & Encounter Context Resolution:**
  1. The DCC state tracks physical chairs (`state.chairs[1]`, `state.chairs[2]`).
  2. The active patient object must contain `patient_id` and `visit_id`.
  3. When `clinicDcc.openWorkspace(1)` runs:
     - Header DOM elements are populated: `#dccHeaderPatientName`, `#dccHeaderQueueCode`, `#dccHeaderVisitId`, `#dccHeaderDoctorName`.
     - Patient record links are synced: `#dccHeaderPatientRecordBtn.href = 'patient_records_list.php?patient_id=' + patient_id`.
     - `WorkspaceCore.init()` is invoked with `{ visitId, patientId, doctorId, csrfToken, mode: 'consultation', isOpen: true }`.
     - Sub-panes (Overview, Timeline, Packages, Invoices) are dynamically hydrated from `patient_records_list.php?patient_id=X&tab=overview` and `ajax_get_patient_record.php`.

### 1.2 Clinical Standalone Workspace Entry Point
* **Primary URL:** `doctor_workspace.php?visit_id={id}` or `doctor_workspace.php?patient_id={id}`
* **Encounter Auto-Creation (On-The-Fly):**
  If `visit_id <= 0` and `patient_id > 0`:
  ```sql
  SELECT visit_id FROM patient_visits WHERE patient_id = ? ORDER BY visit_id DESC LIMIT 1;
  ```
  If no open visit exists, an open consultation visit is created dynamically:
  ```sql
  INSERT INTO patient_visits (patient_id, doctor_id, queue_id, visit_type, status, started_at, created_at)
  VALUES (?, ?, 0, 'consultation', 'open', NOW(), NOW());
  ```
* **Security & Authorization:**
  - Page access guarded by `require_roles_page(['doctor', 'staff', 'admin'])`.
  - CSRF session token verified.
  - Cross-doctor access permitted (any authenticated doctor can view and document patient care).

### 1.3 Patient Records Registry Entry Point
* **Primary URL:** `patient_records_list.php?patient_id={id}&tab=treatment`
* **Patient Context Resolution:**
  - Loads patient profile via `SELECT * FROM users WHERE id = ?`.
  - Determines queue status via `SELECT * FROM queue_tickets WHERE patient_id = ? AND queue_date = CURDATE() AND status IN ('waiting', 'current')`.
  - If patient is currently in queue:
    - Doctors see a **"Go to Workspace"** / **"Start Visit"** button linking directly to `doctor_workspace.php?patient_id=X`.
    - Staff members see a status badge: `In Consultation (DCC)` or `Waiting in Queue (#N)`.
  - If patient is NOT in queue:
    - Renders the treatment ledger in **Universal Checkout Mode** (`ehrTriggerFinalizeTransaction()`).

---

## Step 2: Load Digital Index Card (Cumulative History vs Current Encounter)

### 2.1 Backend Loading Logic
* **Endpoint:** `GET api/treatment_ledger.php?action=fetch&patient_id={patientId}`
* **Repository Method:** `DigitalIndexCardRepository::loadCard(int $patientId)`
* **Primary Query:**
```sql
SELECT
    tpi.id,
    tpi.id AS ledger_id,
    COALESCE(NULLIF(tpi.patient_id, 0), tc.patient_id) AS patient_id,
    IF(tpi.status IN ('completed', 'cancelled', 'locked') OR (tpi.visit_id_completed IS NOT NULL AND tpi.visit_id_completed > 0), 0, tpi.is_selected_for_visit) AS is_selected_for_visit,
    COALESCE(tpi.planned_date, DATE(tpi.created_at)) AS ledger_date,
    tpi.completed_date,
    tpi.visit_id_completed,
    tpi.procedure_name,
    tpi.treatment,
    tpi.finding,
    COALESCE(NULLIF(tpi.procedure_name, ''), NULLIF(tpi.treatment, ''), tpi.finding, '') AS finding_name,
    COALESCE(NULLIF(tpi.tooth_number, ''), tpi.tooth, '') AS tooth_number,
    tpi.tooth,
    tpi.fee,
    tpi.discount AS discount_amount,
    (COALESCE(tpi.fee, 0) - COALESCE(tpi.discount, 0)) AS total_amount,
    tpi.paid AS paid_amount,
    (COALESCE(tpi.fee, 0) - COALESCE(tpi.discount, 0) - COALESCE(tpi.paid, 0)) AS balance,
    tpi.status,
    tpi.notes,
    tpi.created_at,
    tpi.updated_at
FROM treatment_plan_items tpi
LEFT JOIN treatment_cards tc ON tc.id = tpi.card_id
WHERE (tpi.patient_id = ? OR tc.patient_id = ?) AND tpi.status != 'cancelled'
ORDER BY COALESCE(tpi.planned_date, DATE(tpi.created_at)) DESC, tpi.id DESC;
```

### 2.2 History Separation & Today's Encounter Rows
1. **Cumulative Patient History:**
   - Every historical procedure row for the patient is retained and displayed in descending chronological order.
   - Rows where `status IN ('completed', 'locked')` or `visit_id_completed > 0` are rendered with `.table-secondary.opacity-75`.
   - Their inputs (date, procedure, tooth, fee, discount, paid) and checkboxes (`.dic-today-chk`) are strictly **disabled**.
2. **Current Encounter Rows:**
   - Unlocked rows (`status IN ('pending', 'scheduled', 'partial')`) are fully editable by doctors.
   - Rows marked with `is_selected_for_visit = 1` constitute **Today's Encounter Procedures**.
3. **Empty Ledger Behavior:**
   - If the patient has zero rows and the mode is `EDIT_DOCTOR`, `DigitalIndexCard.renderRows()` automatically invokes `this.addRow(wrapperId, patientId, false)` to generate an empty initial row with today's date.
   - If the user is `READ_ONLY` or `STAFF_PAYMENT`, it displays an empty state placeholder: *"No treatment procedures recorded yet."*

---

## Step 3: Treatment Rows Lifecycle & Grid Structure

### 3.1 Spreadsheet Table Layout (Desktop & Tablet `>= 768px`)
The master grid is contained in `#dic_table_{patientId}` within `#dic_table_{patientId}_container`:

| Column Header | Field Name | Width | DOM Element / Class | Description & Formatting |
| :--- | :--- | :--- | :--- | :--- |
| **Tdy** | `is_selected_for_visit` | 40px | `<input type="checkbox" class="form-check-input dic-today-chk">` | Checkbox selecting procedure for today's visit checkout. Disabled if row is completed/locked. |
| **Date** | `planned_date` | 100px | `<input type="date" class="dic-date">` | Planned or treatment date. Formatted as `YYYY-MM-DD`. Defaults to `todayStr`. |
| **Treatment Procedure** | `procedure_name` | Min 140px | `<input type="text" class="dic-procedure">` | Full name of clinical procedure. Defaults to "General Procedure" if saved blank. |
| **Tooth** | `tooth_number` | 60px | `<input type="text" class="dic-tooth text-center">` | FDI Tooth number (e.g. `11`, `46`, or empty for general mouth). |
| **Fee** | `fee` | 95px | `<input type="number" step="0.01" class="dic-fee text-end">` | Standard charge in PHP. Read-only for staff. |
| **Disc** | `discount_amount` | 85px | `<input type="number" step="0.01" class="dic-dc text-end text-success">` | Discount deduction in PHP. Auto-calculated or manual. |
| **Total** | `total_amount` | 95px | `<td class="dic-total-cell text-end text-primary fw-bold">` | Calculated net charge: `₱{max(0, fee - disc)}`. Non-editable cell. |
| **Paid** | `paid_amount` | 95px | `<input type="number" step="0.01" class="dic-paid text-end text-success">` | Amount paid allocated to this row. Editable by doctors and staff. |
| **Bal** | `balance` | 95px | `<td class="dic-bal-cell text-end fw-bold">` | Remaining balance: `₱{max(0, total - paid)}`. `text-danger` if > 0, `text-success` if 0. |
| **Status** | `status` | 80px | `<span class="badge rounded-pill extra-small fw-bold">` | Pill badge reflecting execution and payment status. |
| **Act** | Actions | 50px | `<button class="btn btn-link text-danger dic-del-btn">` | Trash icon to delete unsaved/open row. Shows lock icon `<i class="bi bi-lock-fill">` if row is completed. |

### 3.2 Mobile Accordion View (`< 768px`)
Under 768px, the table is hidden (`d-none d-md-block`) and `#dic_table_{patientId}_mobile_container` displays responsive accordion cards (`.dic-mobile-card`):
- **Collapsed Header:** Single-line display with a chevron, procedure name (truncated), tooth number, and status badge. Clicking calls `toggleMobileRow()`.
- **Expanded Body:** Clean form controls stacked into 4 sub-rows:
  - Row 1: Date & Today checkbox
  - Row 2: Procedure name (col-8) & Tooth # (col-4)
  - Row 3: Fee (col-6) & Paid (col-6)
  - Row 4: Discount (col-4), Total (col-4), Balance (col-4)
  - Delete row button at bottom.
- Two-way DOM synchronization (`syncRow()`) guarantees that changes in desktop or mobile view immediately update the opposing view.

---

## Step 4: Procedure Catalog & Quick Add Layout

The UI above the spreadsheet contains two synchronized quick-add tiers:

```
+-------------------------------------------------------------------------------------------------------+
|  Row 1 Quick Chips:  [+ Consultation (₱500)]  [+ Prophylaxis (₱1,200)]  [+ Extraction (₱1,500)] ...   |
+-------------------------------------------------------------------------------------------------------+
|  Row 2 Catalog Bar:  [ Select Procedure from Catalog ▼ ]   [ Tooth # ]   [ + Add Custom Row ]         |
+-------------------------------------------------------------------------------------------------------+
```

### 4.1 Quick Add Chips (Row 1)
Pre-configured rapid insert chips for frequent clinic services. Clicking a chip invokes:
```javascript
window.DigitalIndexCard.addRow(wrapperId, patientId, true, {
    procedure_name: 'Oral Prophylaxis (Cleaning)',
    fee: 1200.00,
    tooth_number: ''
});
```

### 4.2 Procedure Catalog Dropdown & Templates (Row 2)
- Linked to `clinic_services` catalog and procedure templates (`get_procedure_templates.php?q=a`).
- Supports keyword search (`:comp` -> Composite Restoration, `:ext` -> Tooth Extraction).
- Selecting a catalog entry automatically populates:
  - Standard fee (`fee = service.price`)
  - Description (`procedure_name = service.service_name`)
  - Tooth requirement hint (whether tooth number is mandatory or optional).

### 4.3 Add Custom Row Button
- Clicking **"+ Add Row"** (`#ehrFloatingAddRowBtn` or `#dccStickyAddRowBtn`) creates a blank client-side row with ID `temp_{timestamp}`.
- Sets planned date to today's date (`new Date().toISOString().split('T')[0]`).
- Focuses the procedure name input field.

---

## Step 5: Tooth Selection & Dental Chart (Odontogram) Integration

### 5.1 Numbering System & Architecture
- **System:** International FDI Two-Digit Notation (ISO 3950).
  - Upper Maxillary Right: 18, 17, 16, 15, 14, 13, 12, 11
  - Upper Maxillary Left: 21, 22, 23, 24, 25, 26, 27, 28
  - Lower Mandibular Left: 31, 32, 33, 34, 35, 36, 37, 38
  - Lower Mandibular Right: 48, 47, 46, 45, 44, 43, 42, 41
- **Component File:** `includes/workspace/odontogram.php`
- **Controller:** `assets/js/workspace-odontogram.js` (`WorkspaceOdontogram`)

### 5.2 Tooth Condition Legend & Visual Status
Each tooth displays visual state classes:
- `bg-healthy`: Clean tooth (default)
- `bg-finding`: Active diagnosis / finding
- `bg-restored`: Restored / composite filling
- `bg-crowned`: Crown / bridge abutment
- `bg-rct`: Root canal treated
- `bg-extracted`: Missing / extracted tooth
- `bg-implant`: Dental implant

### 5.3 Odontogram-to-Ledger Bridge
1. The doctor clicks one or multiple teeth on the chart.
2. Selected teeth receive the `.cw-tooth-selected` class and are tracked in `selectedTeeth = new Set()`.
3. The badge `#cwSelectedTeethBadge` updates: `Selected: Tooth 11, 21`.
4. The button **"Add Row for Selected"** (`#cwAddRowForToothBtn`) is enabled.
5. Clicking **"Add Row for Selected"** executes:
   ```javascript
   const toothStr = Array.from(selectedTeeth).sort((a,b) => a - b).join(', ');
   window.DigitalIndexCard.addRow(null, null, true, { tooth_number: toothStr });
   WorkspaceOdontogram.clearSelection();
   ```
6. A new row appears in the treatment ledger with the Tooth # prefilled (e.g. `11, 21`).

---

## Step 6: Treatment Editing Rules & Role Permissions

Role-based permissions are enforced strictly on both client-side and server-side:

### 6.1 Doctor Mode (`EDIT_DOCTOR`)
- **Permitted Roles:** `doctor`, `doc`, `admin`, `superadmin`.
- **Capabilities:**
  - Create new treatment rows (`addRow`).
  - Modify planned date, procedure name, tooth number, and fee.
  - Apply custom discounts (`dic-dc`).
  - Enter chair-side payments (`dic-paid`).
  - Toggle today's visit checkbox (`dic-today-chk`).
  - Delete unfinalized / draft rows (`deleteRow`).

### 6.2 Staff Payment Mode (`STAFF_PAYMENT`)
- **Permitted Roles:** `staff`.
- **Strict Immutability Constraints:**
  - Cannot add new treatment rows (mutation controls hidden: `hideMutationControls()`).
  - Cannot delete rows.
  - Cannot change the planned date or procedure name.
  - Cannot alter the clinical fee (`feeChanged` triggers HTTP 403 `[DIC-403] Staff users are not authorized to modify clinical fee`).
  - Cannot alter tooth number or visit selection.
  - **Permitted Action:** Staff can ONLY enter payment amounts on existing open rows (`paid` field).

### 6.3 Settled / Locked Row Protection
- A row is locked if:
  `isOldLocked = in_array(status, ['LOCKED', 'CANCELLED']) || (status === 'COMPLETED' && paid >= netTotal - 0.01)`.
- **Rule:** Completed, fully paid, or cancelled rows are **100% immutable**.
- If incoming batch data attempts to alter a locked row, the server skips it or rejects the request with `[DIC-403] Modification of locked, fully paid, or cancelled treatment is strictly forbidden.`

---

## Step 7: Status Lifecycle State Machine

The status of every treatment row transitions deterministically through the following states:

```mermaid
stateDiagram-v2
    [*] --> PENDING: New row created (Fee = 0.00)
    [*] --> SCHEDULED: Row created with Fee > 0.00
    PENDING --> SCHEDULED: Doctor assigns Fee > 0.00
    SCHEDULED --> PARTIAL: Partial payment entered (0 < Paid < Net)
    PARTIAL --> PAID: Full payment entered (Paid >= Net)
    SCHEDULED --> PAID: Full payment entered directly
    PAID --> COMPLETED: Checkout executed (Complete Visit or Finalize)
    PARTIAL --> SCHEDULED: Checkout executed (Leaves uncollected balance open)
    PENDING --> COMPLETED: Clinical Finding executed with Fee = 0
    SCHEDULED --> CANCELLED: Delete Row clicked
    COMPLETED --> LOCKED: Session locked & invoiced
    CANCELLED --> [*]
    LOCKED --> [*]
```

### State Definitions
1. **`PENDING`:** Procedure planned with zero charge (`fee == 0.00`).
2. **`SCHEDULED`:** Procedure planned with fee (`fee > 0.00`), no payment recorded.
3. **`PARTIAL`:** Procedure has received a partial payment (`0 < paid < net`).
4. **`PAID`:** Procedure has received payments equal to or exceeding net total, pending session checkout.
5. **`COMPLETED`:** Checkout finalized. Procedure snapshotted into `treatment_session_items`, stamped with `completed_date = CURDATE()` and `visit_id_completed`.
6. **`LOCKED`:** Historical, immutable treatment record.
7. **`CANCELLED`:** Soft-deleted treatment row (`status = 'cancelled'`). Excluded from future calculations.

---

## Step 8: Financial Calculations & Authoritative Formulas

### 8.1 Row-Level Formulas
All financial values are calculated in standard decimal currency (PHP ₱) rounded to two decimal places:
```
Net Total = max(0.00, round(Fee - Discount, 2))
Balance   = max(0.00, round(Net Total - Paid, 2))
```
- **Overpayment Guard:** `paid <= netTotal`. If the user inputs `paid > netTotal + 0.01`, the client prevents save and throws `[DIC-400] Paid amount cannot exceed net total.`.
- **Negative Value Guard:** Fees, discounts, and payments cannot be negative.
- **Discount Cap:** `discount <= fee`. Discount cannot exceed the procedure fee.

### 8.2 Package Discount Auto-Application
1. If the patient has an active package (`patient_packages.status = 'ACTIVE'`) with qualifying payments:
   - System fetches `discount_percent` from `clinic_packages`.
   - Header badge shows: `Pkg: {packageName} ({discount_percent}% Discount)`.
2. When the doctor enters a fee on a row without a custom discount:
   ```javascript
   discount = Math.round((fee * (activeDiscountPct / 100)) * 100) / 100;
   ```
3. If the user manually edits the discount input (`.dic-dc`):
   - Row receives `data-custom-discount="true"`.
   - Package discount logic will never overwrite this custom discount.
4. On server save (`DigitalIndexCardRepository::saveSheet`):
   - Existing persisted DB discounts are **strictly preserved** and never overwritten by baseline package rates.

### 8.3 Authoritative Separation of Balances
The system enforces strict dual-balance separation via `DigitalIndexCardRepository::getPatientFinancialSummary()`:
1. **Package Balance (`package_balance`):**
   - Source: `SELECT COALESCE(SUM(remaining_balance), 0.0) FROM patient_packages WHERE patient_id = ? AND UPPER(status) = 'ACTIVE'`.
   - Represents contractual installment debt for orthodontics or cosmetic packages.
2. **Treatment Outstanding (`treatment_outstanding`):**
   - Source: Open treatment plan items where `balance > 0.01`.
   - Formula: `max(0, fee - discount - paid)`.
   - Excludes cancelled rows and fully settled completed rows.
3. **Core Business Rule:** Package installment balances and treatment procedure balances are **different financial obligations** and must NOT be commingled into an ambiguous ledger balance.

---

## Step 9: Enter Payment Workflow & Invoicing Allocation

Payments can be collected in two distinct flows:

### 9.1 Chair-Side Treatment Procedure Payment
1. The doctor or staff member inputs an amount into `.dic-paid` for a procedure row.
2. The UI recalculates the row balance: `Balance = Net - Paid`.
3. If `paid > 0`, the `Tdy` checkbox (`.dic-today-chk`) is automatically checked.
4. Upon **Complete Visit** or **Finalize Transaction**:
   - The system checks prior invoices for this treatment item to compute the **incremental payment**:
     ```sql
     SELECT COALESCE(SUM(ii.line_total), 0) AS total_invoiced
     FROM invoice_items ii
     JOIN invoices inv ON inv.invoice_id = ii.invoice_id
     WHERE ii.source_type = 'service' AND ii.source_id = ? AND inv.invoice_status != 'void';
     ```
   - `incrementalPaid = max(0.00, round(currentPaidCap - priorInvoiced, 2))`.
   - The invoice line item is generated for `incrementalPaid` only, guaranteeing that repeated partial payments never duplicate billing totals!

### 9.2 Package Installment Payment
1. The dynamic toolbar button detects package status:
   - If active package has `remaining_balance > 0.001`, the button displays **"Enter Payment"** with a cash icon (`.btn-success`).
   - If no active package or balance is zero, the button displays **"Avail Package"** or **"New Package"**.
2. Clicking **"Enter Payment"** opens `#recordPaymentModal`.
3. The user enters the installment amount (capped at `remaining_balance`).
4. Submitting creates a draft record in `package_payments` (`status = 'draft'`).
5. When the visit is completed or transaction finalized:
   - `package_payments.status` transitions from `'draft'` to `'completed'`.
   - `patient_packages.remaining_balance` is reduced by `amount_paid`.
   - An invoice line item of type `'package'` is attached to the invoice.

---

## Step 10: Save Operation & Dirty-State Management

### 10.1 Dirty State Detection
- The system monitors all inputs via `DigitalIndexCard.setDirty(true)`:
  - Any edit in `.dic-date`, `.dic-procedure`, `.dic-tooth`, `.dic-fee`, `.dic-dc`, `.dic-paid`.
  - Adding or deleting rows.
  - Typing in clinical SOAP textareas (`#dccSoapTextarea`, `#ehrNotesInput`).
  - Attaching files (`#cwAttachmentFileInput`).
- Save buttons pulse or highlight to alert the user: `#saveNotesBtn`, `#ehrLedgerSaveBtn`.

### 10.2 Navigation Protection & Unsaved Changes Modal
If the user attempts to leave while `DigitalIndexCard.isDirty === true`:
1. **Window Close / Refresh:** `window.addEventListener('beforeunload')` triggers browser native prompt.
2. **Tab Switch:** `hide.bs.tab` event is intercepted and blocked.
3. **Internal Links:** Click listener intercepts all internal links.
4. An alert modal `#dicUnsavedChangesModal` appears:
   - *"You have unsaved changes in the treatment ledger or workspace. What would you like to do?"*
   - Options:
     - **"Discard Changes":** Discards dirty inputs, calls `loadSpreadsheet()`, and proceeds with navigation.
     - **"Save Changes":** Calls `saveSheet()`. On success, proceeds with navigation.

### 10.3 Save Sheet Payload & Execution
* **Endpoint:** `POST api/treatment_ledger.php`
* **Payload:**
  - `action`: `save_sheet`
  - `patient_id`: `{patientId}`
  - `source`: `'dcc'` or `'patient_record'`
  - `csrf_token`: `{token}`
  - `rows`: JSON array of row objects
* **Transaction Execution:**
  - Wrapped in atomic transaction: `$db->begin_transaction() ... $db->commit()`.
  - Updates existing rows via ID matching; inserts new rows for `temp_` IDs.
  - Normalizes row statuses (`scheduled` or `pending`).
  - Records audit trail entries in `treatment_history`.
  - Dispatches SSE event: `QueueEventPublisher::publish('queue.updated', ['action' => 'billing_updated'])`.
  - Reloads spreadsheet from database to verify persistence.

---

## Step 11: Crucial Architectural Distinction: Complete Visit vs Finalize Transaction

One of the most vital findings of this investigation is the explicit behavioral and architectural separation between **Complete Visit** (DCC Chair-side) and **Finalize Transaction** (Patient Records Desk Checkout):

```mermaid
flowchart TD
    A[User Triggers Finalization] --> B{Context?}
    
    B -->|DCC Active Chair Encounter| C[Complete Visit]
    B -->|Patient Records / Desk Checkout| D[Finalize Transaction]
    
    C --> C1[Requires active visit_id > 0]
    C --> C2[Saves clinical SOAP notes to patient_visits]
    C --> C3[Transitions patient_visits.status = 'completed']
    C --> C4[Transitions queue_tickets.status = 'done']
    C --> C5[Frees doctor chair state to 'available']
    C --> C6[Auto-advances queue to next waiting patient]
    C --> C7[Snapshots treatment_sessions & items]
    C --> C8[Generates invoice & locks completed rows]
    C --> C9[Opens Universal Receipt Modal]

    D --> D1[Does NOT require visit_id; visit_id = null]
    D --> D2[Zero-Item Guard: Requires at least 1 paid item]
    D --> D3[Does NOT touch queue tickets]
    D --> D4[Does NOT touch doctor chair state]
    D --> D5[Snapshots treatment_sessions & items]
    D --> D6[Generates invoice & locks completed rows]
    D --> D7[Opens Universal Receipt Modal]
```

### Detailed Side-by-Side Comparison

| Feature / Behavior | DCC `Complete Visit` (`doctor_complete_visit.php`) | Patient Records `Finalize Transaction` (`api/treatment_ledger.php`) |
| :--- | :--- | :--- |
| **Primary Location** | Doctor Command Center & Workspace | Patient Records Treatment Ledger Tab |
| **Trigger Element** | `#completeVisitBtn` (`dccCompleteVisit()`) | `#ehrFloatingFinalizeBtn` (`ehrTriggerFinalizeTransaction()`) |
| **Visit Context Requirement** | **Mandatory:** `visit_id > 0` required. Throws `[DCC-002]` if missing. | **None:** Runs with `visit_id = null` or optional historical ID. |
| **Visit Status Update** | Sets `patient_visits.status = 'completed'`, `completed_at = NOW()`. | Does NOT modify `patient_visits` status. |
| **Queue Ticket Update** | Sets `queue_tickets.status = 'done'`, `completed_time = NOW()`. | Does NOT alter queue tickets. |
| **Physical Chair State** | Calls `ChairStateRepository->clearChair(doctorId, 1)` -> `available`. | Does NOT touch chair state. |
| **Queue Auto-Advance** | Evaluates Tier 1 assigned patient or Tier 2 next in queue, auto-calls next patient to chair. | No queue advancement. |
| **SOAP Notes Sync** | Syncs notes into `patient_visits.clinical_summary` and medical records. | Notes optional. |
| **Zero-Paid Treatments** | Unchecks unpaid fee-only items (`is_selected_for_visit = 0`), preserves them as `scheduled` for future visits. | Excludes unpaid fee-only items; blocks checkout if no paid items or package payments exist. |
| **Invoice Generation** | Generates or updates invoice tied to `visit_id`. | Generates universal invoice (`INV-YYYYMMDD-XXXX`). |
| **Receipt Modal** | Displays `#dccUniversalReceiptModal`. | Displays `#dccUniversalReceiptModal` or universal checkout receipt. |

---

## Step 12: Supported Actions & Floating Dock Parity

### 12.1 Floating Action Dock Structure
Both DCC and Patient Records utilize a floating action pill card (`.card.shadow-lg.rounded-pill`):
- **DCC Sticky Toolbar:** `#dccStickyToolbar` (`resources/views/doctor/sticky_toolbar.php`)
- **Patient Records Dock:** `#ehrFloatingDock` (`resources/views/components/patient/floating_dock.php`)

### 12.2 Action Roster & Handlers

1. **Appointment (`.open-calendar-drawer-btn`):**
   - Opens appointment drawer pre-filled with patient ID, name, email, and assigned doctor.
2. **Transfer (`.open-staff-transfer-btn` / `doctor_request_patient_transfer.php`):**
   - Initiates cross-doctor transfer request with target doctor ID and transfer reason.
3. **Release (`doctor_release_patient.php`):**
   - Validates that no active future appointments exist for this patient (`active_future_appointments_exist`).
   - Validates no pending transfer exists.
   - Inserts audit record into `patient_release_logs`.
   - Closes current assignment: `UPDATE patient_assignments SET is_active = 0, closed_at = NOW(), transfer_reason = 'Released by doctor'`.
4. **No Show (`#cwNoShowBtn` -> `dccNoShow()`):**
   - Calls `doctor_revert_visit.php` with `action_type = 'noshow'`.
   - Updates `queue_tickets.status = 'cancelled'`.
   - Updates `appointments.status = 'no_show'`.
   - Frees chair to `available` and auto-calls next appointed patient.
5. **Revert (`#revertVisitBtn` -> `dccRevertQueue()`):**
   - Calls `doctor_revert_visit.php` with `action_type = 'revert'`.
   - Deletes open visit record from `patient_visits`.
   - Reverts `queue_tickets.status = 'waiting'`, `started_at = NULL`, `visit_id = NULL`.
   - Frees chair to `available`.
6. **Notes & Docs (`window.openClinicalNotesHistoryModal()`):**
   - Opens `#clinicalNotesHistoryModal` displaying historical SOAP notes, attachments, and service logs.
7. **Add Row (`#dccStickyAddRowBtn` / `#ehrFloatingAddRowBtn`):**
   - Focuses treatment tab and appends blank row.
8. **Save (`#saveNotesBtn` / `#ehrLedgerSaveBtn`):**
   - Commits all unfinalized changes to backend database.
9. **Close (`#cwCloseWorkspaceBtn` -> `dccCloseWorkspace()`):**
   - Collapses workspace drawer and returns view to DCC dashboard.

---

## Step 13: Clinical SOAP Notes & Document Attachments Integration

### 13.1 Clinical SOAP Notes (`resources/views/doctor/soap_notes.php`)
- **UI Container:** `#dccSoapNotesContainer`
- **Quick Tag Chips:**
  - `+ Complaint` -> Inserts `\nChief Complaint: `
  - `+ Findings` -> Inserts `\nFindings: `
  - `+ Assessment` -> Inserts `\nAssessment: `
  - `+ Plan` -> Inserts `\nPlan: `
- **Autosave Engine:**
  - Event listener on `#dccSoapTextarea` with an 800ms debounce timer.
  - Status indicator `#dccSoapAutoSaveStatus` transitions:
    - *Typing...* (yellow icon) -> *Saving...* (blue icon) -> *Autosaved* (green icon).
  - Posts to `api/v1/doctor_command_center.php` (`action = 'save_notes'`).

### 13.2 Photos & Clinical Attachments (`includes/workspace/attachments.php`)
- **UI Container:** `#cwAttachmentsContainer`
- **File Limits & Constraints:** Maximum 5 attachments per visit. Accepted MIME types: `image/jpeg`, `image/png`, `image/webp`, `image/gif`.
- **Attachment Types:** `xray` (X-Ray), `clinical_photo` (Clinical Photo), `before` (Before), `after` (After), `other` (Other).
- **Lightbox Viewer (`#cwLightboxModal`):**
  - High-resolution modal with black backdrop (`#0b0f19`).
  - **Rotate Tool:** `#cwLightboxRotateBtn` rotates image 90° clockwise per click (`transform: rotate(N deg)`).
  - **Download Tool:** Direct download link for high-res diagnostic review.

---

## Step 14: Historical Record Verification & Single Source of Truth Audit

### 14.1 Query Mechanics & Non-Duplication
Historical notes and documents are loaded via `get_patient_notes_history.php?patient_id={id}`:
1. **Visit Records:** Fetched from `patient_visits` joined with `users` (doctor). Sub-queries load attached services (`visit_services`) and attachments (`visit_attachments`).
2. **Treatment Ledger Records:** Fetched from `treatment_plan_items` where `notes IS NOT NULL`.
3. **Union & Chronological Sorting:** Results are merged into an integrated stream and sorted descending by `started_at` / `ledger_date`.

### 14.2 Deduplication Guarantees
- **Treatment Sessions Snapshot:** When treatments are completed, rows are referenced by `plan_item_id` in `treatment_session_items`. The original `treatment_plan_items` row is updated with `visit_id_completed`, preventing duplicate row insertion.
- **Incremental Billing:** The `priorInvoicedStmt` subquery ensures that payments recorded across multiple sessions only invoice the unbilled delta (`incrementalPaid`).
- **Idempotency Protection:** If `finalizeTransaction` is invoked on an already completed visit, it returns the existing invoice without creating duplicate billing records.

---

## Parity Verification Checklist for DENTRA V2

| Step # | Workflow Step | Legacy File Reference | V2 Target Component / Route | Verification Status |
| :---: | :--- | :--- | :--- | :---: |
| **1** | Patient Selection & Identification | `doctor_dashboard.js`, `doctor_workspace.php` | `resources/js/Pages/Clinical/Workspace.tsx` | Verified |
| **2** | Load Digital Index Card | `includes/components/digital_index_card.php` | `resources/js/Components/Clinical/TreatmentLedger.tsx` | Verified |
| **3** | Treatment Rows Lifecycle | `api/treatment_ledger.php`, `digital_index_card.php` | `TreatmentLedger.tsx` table grid | Verified |
| **4** | Procedure Catalog & Quick Add | `workspace-ledger.js`, `digital_index_card.php` | Quick Add chips & Catalog dropdown | Verified |
| **5** | Tooth Selection & Odontogram | `includes/workspace/odontogram.php`, `workspace-odontogram.js` | Odontogram component & tooth bridge | Verified |
| **6** | Treatment Editing Rules | `api/treatment_ledger.php` | Role guard & immutability checks | Verified |
| **7** | Status Lifecycle | `DigitalIndexCardRepository.php` | State machine enum & badges | Verified |
| **8** | Financial Calculations | `DigitalIndexCardRepository.php`, `digital_index_card.php` | Decimal-safe net, balance, dual debt | Verified |
| **9** | Enter Payment Workflow | `digital_index_card.php`, `DigitalIndexCardRepository.php` | Incremental payment & package modal | Verified |
| **10** | Save Operation | `digital_index_card.php`, `api/treatment_ledger.php` | Dirty-state tracking & batch save | Verified |
| **11** | Finalize vs Complete Visit | `doctor_complete_visit.php`, `api/treatment_ledger.php` | DCC Complete vs Registry Finalize | Verified |
| **12** | Supported Actions & Dock | `sticky_toolbar.php`, `floating_dock.php` | `ClinicalActionToolbar.tsx` | Verified |
| **13** | SOAP Notes & Attachments | `soap_notes.php`, `attachments.php` | SOAP auto-save & photo lightbox | Verified |
| **14** | Historical Verification | `get_patient_notes_history.php` | Deduplicated chronological audit | Verified |

---
*Report compiled autonomously by `dcc-e2e-chk` for the DENTRA V2 Quality Control Parity Suite.*
