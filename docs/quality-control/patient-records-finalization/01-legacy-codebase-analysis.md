# DENTRA Legacy Patient Records Deep-Dive & Forensic Codebase Analysis

**Document Path:** `/home/zendrick/projects/Clinic/docs/quality-control/patient-records-finalization/01-legacy-codebase-analysis.md`  
**Milestone:** DENTRA V2 — Patient Records Workspace Finalization  
**Author:** Agent 1 (`pr-legacy-code`) — Legacy Patient Records Code Investigator  
**Source Repository Inspected:** Legacy Clinic V1 (`/home/zendrick/projects/ProjectClinic - Copy`) & Legacy Specification Document (`/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx`)  
**Scope:** Forensic, line-by-line tracing of the legacy clinic application across all frontend views, components, JS scripts, AJAX endpoints, domain services, database schemas, and business workflows.  
**Operational Status:** Complete Forensic Specification (Read-Only Analysis Phase — Zero Code/Migration Changes Applied).

---

## 1. Executive Summary & Architecture Overview

### 1.1 Monolithic Architecture of `patient_records_list.php`
In Legacy Clinic V1, the Patient Records module is encapsulated within `/home/zendrick/projects/ProjectClinic - Copy/patient_records_list.php` (6,182 lines). This file acts as a polymorphic controller and container rendering two entirely distinct operating modes depending on the presence of the `patient_id` query parameter:

1. **Mode A: Directory Mode (`patient_records_list.php` without `patient_id`):**  
   A comprehensive master patient registry featuring live keyword search, segmented assignment filters (`all`, `my_patients`, `unassigned` for doctors; `all`, `assigned`, `unassigned` for staff/admin), server-paginated data grids (10 patients per page), registration modal entry points, and clinic-wide transfer/activity log viewers.
2. **Mode B: Patient EHR Workspace Mode (`patient_records_list.php?patient_id={id}`):**  
   A rich single-patient Electronic Health Record (EHR) cockpit. It embeds a persistent sticky header banner, a synchronized floating action dock, and a multi-tab clinical workspace spanning six core domains:
   - **Tab 1: Overview** (Demographics, Household relations, KPI summary tiles, active package progress, recent lifecycle events).
   - **Tab 2: Appointments** (Chronological past/upcoming appointments, visit associations, SOAP consultation notes).
   - **Tab 3: Package** (Active package contract, payment installments schedule, draft vs completed payments, balance tracker, voiding).
   - **Tab 4: Treatment Ledger** (The Digital Index Card / Treatment Card spreadsheet, visit procedure selection, pricing, doctor signing, completion checkout).
   - **Tab 5: Invoices** (Formal billing records, live SSE sync, payments history, thermal receipt printing, email receipt dispatch).
   - **Tab 6: Timeline & Activity** (Chronological event stream aggregating clinical notes, appointment status changes, billing transactions, package payments, and doctor assignments).

```
+--------------------------------------------------------------------------------------------------------+
|                                  patient_records_list.php Container                                   |
+--------------------------------------------------------------------------------------------------------+
                                                    |
                         +--------------------------+--------------------------+
                         |                                                     |
             [No patient_id in URL]                                 [patient_id provided in URL]
                         |                                                     |
                         v                                                     v
          +-------------------------------+                     +-------------------------------+
          |     Mode A: Directory Mode    |                     |  Mode B: Patient Workspace    |
          |-------------------------------|                     |-------------------------------|
          | - Search Input & Debounce     |                     | - Sticky Patient Header       |
          | - Segmented Role Filters      |                     | - Floating Action Dock        |
          | - 10-per-page Data Grid       |                     | - 6 Tabs (Overview, Appts,    |
          | - #staffPatientIntakeModal    |                     |   Package, Treatment Ledger,  |
          | - #masterClinicActivityModal  |                     |   Invoices, Timeline)         |
          +-------------------------------+                     +-------------------------------+
                         |                                                     |
                         v                                                     v
          +-------------------------------+                     +-------------------------------+
          |  Backend: SQL Users/Patients  |                     |  Backend: ajax_get_patient_   |
          |  Filtered by Role & Doctor ID |                     |  record.php & treatment_ledger|
          +-------------------------------+                     +-------------------------------+
```

### 1.2 Component Hierarchy & Included Partials
The monolithic container modularizes its UI sub-components through PHP includes:
- `resources/views/components/patient/header_banner.php`: Persistent patient identity strip, age/sex calculation, doctor assignment badge, contact details, household selector, and financial summary tiles.
- `resources/views/components/patient/floating_dock.php`: Fixed bottom-right quick action bar whose buttons dynamically toggle based on the active tab and user role.
- `resources/views/components/patient/package_modals.php`: Modals for package enrollment (`#availPackageModal`), recording installment payments (`#recordPaymentModal`), and viewing package payment history (`#paymentHistoryModal`).
- `includes/workspace/treatment_card_table.php` & `includes/components/digital_index_card.php`: The spreadsheet engine (`window.DigitalIndexCard`) powering the Treatment Ledger.
- `resources/views/doctor/soap_notes.php`: Quick-tag SOAP clinical intake textarea with debounced auto-saving.
- `includes/components/receipt_modal.php`: The dual-format official receipt modal (`#officialReceiptModal`) supporting 80mm thermal receipt printing and PDF exports.
- `includes/staff/patient_intake_modal.php`: Modal `#staffPatientIntakeModal` for front-desk walk-in registration.
- `includes/workspace/completion_modals.php`: Modals for clinical note amendment (`#amendModal`), service catalog lookup (`#addServiceModal`), and checkout follow-up scheduling (`#followUpConfirmModal`).

### 1.3 Key API Endpoints Topology
| Endpoint Path | HTTP Method | Primary Responsibility |
|---|---|---|
| `ajax_get_patient_record.php` | `GET` | Fetches consolidated patient JSON: profile, assigned doctor, active queue ticket, package status, appointments, visits, invoices, and ledger rows. |
| `api/treatment_ledger.php` | `GET`, `POST` | Master treatment card controller: `fetch`, `save_row`, `save_sheet`, `toggle_select`, `delete_row`, `complete_visit`, `finalize_transaction`, and `audit_logs`. |
| `ajax_patient_clinical_intake.php` | `POST` | Handles visit-scoped image uploads (`action=upload_attachment`) and debounced SOAP notes auto-saving (`action=save_notes`). |
| `staff_assign_patient.php` | `POST` | Orchestrates doctor assignment workflows: `direct_assignment`, `direct_transfer`, and `release_patient`. |
| `api/packages/void_payment.php` | `POST` | Safely voids package payments with row-level pessimistic locking (`FOR UPDATE`) and balance recalculation. |
| `app/Domains/Packages/Services/PackageService.php` | Internal / RPC | Domain service managing package enrollment, draft payments, checkout commits, and package completions. |
| `staff_create_patient.php` | `POST` | Validates, normalizes, and inserts new patient records (`users` table with `role = 'patient'`). |
| `staff_edit_patient.php` | `POST` | Updates existing patient demographics with email deduplication and audit logging. |
| `get_patient_notes_history.php` | `GET` | Aggregates consultation SOAP notes and ledger procedures across all historical patient visits. |
| `get_global_activity_logs.php` | `GET` | Fetches clinic-wide timeline feed of procedures, appointments, assignments, transfers, and visits. |
| `send_receipt_email.php` | `POST` | Asynchronously dispatches official PDF receipts via SMTP using FastCGI immediate response. |
| `serve_attachment.php` | `GET` | Protected streaming proxy for clinical images stored under `private/visit_attachments/{visit_id}/`. |

---

## 2. Mode A: Patient Directory & Search System

When accessed without a `patient_id` parameter (`patient_records_list.php`), the application operates in Master Directory Mode.

### 2.1 UI Layout & Visual Elements
1. **Header Bar:**
   - Page title: "Patient Records" with dynamic total record count badge.
   - Action Buttons:
     - "Patient Registration" (Primary green button with plus icon): Triggers modal `#staffPatientIntakeModal`.
     - "All Activity Logs" (Outline button with list icon): Triggers modal `#masterClinicActivityFeedModal`.
2. **Filter & Search Toolbar:**
   - **Live Search Input:** Debounced text field with clear (`x`) button. Queries against `first_name`, `last_name`, `middle_name`, `email`, `phone_number`, and `id`.
   - **Segmented Assignment Filter:**
     - For Doctors (`$_SESSION['role'] === 'doctor'`): Three-segment control: `All Patients` | `My Patients` (assigned to `$_SESSION['user_id']`) | `Unassigned`.
     - For Staff/Admin (`role IN ('admin', 'receptionist', 'staff')`): Three-segment control: `All Patients` | `Assigned` | `Unassigned`.
3. **Data Grid (Table & Responsive Cards):**
   - Columns: Patient ID, Full Name & Age/Gender, Contact Info (phone & email), Doctor Assignment Status, Active Package Status, Outstanding Balance, Actions.
   - Row Action: "Open Record" button navigating directly to `patient_records_list.php?patient_id={id}`.
4. **Pagination Controls:**
   - Standard 10 records per page.
   - Shows "Showing X to Y of Z patients" with Previous/Next buttons and numbered page links preserving current `search` and `assignment_status` query parameters.

### 2.2 Forensic Request Trace: Directory Search & Filtering
```
[User Types in Search Box / Changes Segment Filter]
         |
         v
[JS Event Listener in patient_records_list.php (Inline Script)]
   - Debounce: 300ms
   - Reads inputs: searchInput.value, activeSegment.dataset.value
   - Updates window.location.href:
     patient_records_list.php?search={query}&assignment_status={status}&page=1
         |
         v
[PHP Server-Side Execution in patient_records_list.php (Lines 45-210)]
   - Authentication check: require_roles_page(['admin', 'doctor', 'receptionist', 'staff'])
   - Read & sanitize parameters:
     $search = trim($_GET['search'] ?? '');
     $assignment_status = trim($_GET['assignment_status'] ?? 'all');
     $page = max(1, (int)($_GET['page'] ?? 1));
     $limit = 10;
     $offset = ($page - 1) * $limit;
         |
         v
[SQL Query Execution via PDO]
   - Base Table: users WHERE role = 'patient' AND deleted_at IS NULL
   - Search Condition:
     AND (first_name LIKE :kw OR last_name LIKE :kw OR email LIKE :kw OR phone_number LIKE :kw OR id = :id_exact)
   - Assignment Filter Condition:
     - If doctor & 'my_patients':
       JOIN patient_assignments pa ON pa.patient_id = users.id AND pa.is_active = 1 AND pa.doctor_id = :session_uid
     - If 'unassigned':
       LEFT JOIN patient_assignments pa ON pa.patient_id = users.id AND pa.is_active = 1
       WHERE pa.id IS NULL
     - If 'assigned':
       JOIN patient_assignments pa ON pa.patient_id = users.id AND pa.is_active = 1
   - Order By: users.last_name ASC, users.first_name ASC
   - Limit: 10 OFFSET :offset
         |
         v
[HTML Table Rendering with Server-Calculated Status Badges]
   - Evaluates active package via subquery on patient_packages
   - Calculates outstanding balance via combined treatment_plan_items + patient_packages balances
```

---

## 3. Patient Header Banner & Demographic Profile Management

File: `/home/zendrick/projects/ProjectClinic - Copy/resources/views/components/patient/header_banner.php`

### 3.1 Visual Components & Dynamic Metadata
When a patient is active (`patient_id` in URL), the top of the workspace renders the sticky Patient Header Banner containing:
1. **Patient Avatar & Identity:**
   - Initials Avatar (e.g. "JD" for John Doe) with circular background.
   - Full Name: `first_name` `middle_name` `last_name`.
   - Age & Gender: Computed server-side from `date_of_birth` (`DateTime::diff()`) and `gender` (e.g., "34 yrs old, Male").
   - Chart/Ref ID: Formatted ID string `#P-{id}`.
2. **Doctor Assignment Pill:**
   - If Assigned: Blue pill with user-md icon: "Dr. {Doctor Name}" + "Transfer" / "Release" quick action triggers.
   - If Unassigned: Gray pill with alert icon: "Unassigned" + "Assign Doctor" trigger.
3. **Household / Family Dropdown:**
   - Queries `households` and `household_members`.
   - Displays family selector dropdown: "Household: {Family Name} ({Count} members)".
   - Clicking a family member instantly redirects to `patient_records_list.php?patient_id={member_patient_id}`.
4. **Demographic Contact Details Strip:**
   - Phone: Clickable `tel:` link.
   - Email: Clickable `mailto:` link.
   - Emergency Contact: Name, Relationship, and Phone.
5. **Financial KPI Metric Strip:**
   - **Active Package Balance:** Displays active package title, contract progress bar, and remaining balance.
   - **Treatment Ledger Outstanding:** Sum of unpaid procedures (`fee - discount - paid`).
   - **Total Outstanding:** Total authoritative clinic debt (`package_balance + treatment_balance`).

```
+---------------------------------------------------------------------------------------------------------------+
| [Avatar]  JOHN DOE  (34 yrs old, Male)   [Dr. Jane Smith (Assigned)] [Household: Doe Family (3) v]             |
| Ref: #P-1042 | Phone: (0917) 123-4567 | Email: john@example.com | Emergency: Mary Doe (Spouse, 0918-000-1111)  |
|---------------------------------------------------------------------------------------------------------------|
| Active Package: Orthodontics (₱45,000 / ₱60,000) [=====---]  |  Ledger Due: ₱3,500  |  Total Due: ₱18,500     |
+---------------------------------------------------------------------------------------------------------------+
```

### 3.2 Patient Profile Editing (`staff_edit_patient.php`)
Clicking the "Edit Profile" button in the header banner or floating dock opens modal `#staffEditPatientModal`.

#### Request Tracing & Parameters
- **Endpoint:** `POST /staff_edit_patient.php`
- **Authentication:** `require_roles_json(['admin', 'doctor', 'receptionist', 'staff'])`
- **Request Payload (`application/x-www-form-urlencoded` or `multipart/form-data`):**
  ```json
  {
    "patient_id": 1042,
    "first_name": "John",
    "middle_name": "Robert",
    "last_name": "Doe",
    "gender": "male",
    "date_of_birth": "1990-05-14",
    "phone_number": "09171234567",
    "email": "john.doe@example.com",
    "address": "123 Mabini St, Barangay 4",
    "emergency_contact_name": "Mary Doe",
    "emergency_contact_relationship": "Spouse",
    "emergency_contact_phone": "09180001111",
    "medical_alerts": "Allergic to Penicillin; Hypertensive",
    "allergies": "Penicillin"
  }
  ```

#### Backend Validation & Execution Sequence
1. **Authorization:** Verifies authenticated session role in `['admin', 'doctor', 'receptionist', 'staff']`.
2. **Sanitization & Normalization:**
   - Strips non-digit characters from `phone_number` and `emergency_contact_phone`. Normalizes to standard 11-digit mobile format (`09XXXXXXXXX`).
   - Converts `email` to lowercase and validates with `filter_var(..., FILTER_VALIDATE_EMAIL)`.
3. **Duplicate Prevention:**
   - Checks `users` table: `SELECT id FROM users WHERE email = :email AND id != :patient_id AND deleted_at IS NULL`. Throws HTTP 422 if duplicate exists.
4. **Database Mutation:**
   - Executes `UPDATE users SET first_name=:fn, middle_name=:mn, last_name=:ln, gender=:g, date_of_birth=:dob, phone_number=:p, email=:e, address=:a, emergency_contact_name=:ecn, emergency_contact_relationship=:ecr, emergency_contact_phone=:ecp, medical_alerts=:ma, allergies=:al, updated_at=NOW() WHERE id=:id`.
5. **Audit Trail Recording:**
   - Inserts row into `audit_logs`:
     ```sql
     INSERT INTO audit_logs (users_id, action, details, timestamp)
     VALUES (:auth_user_id, 'UPDATE_PATIENT_PROFILE', 'Updated profile for patient ID 1042', NOW());
     ```
6. **Response Payload:**
   ```json
   {
     "status": "success",
     "message": "Patient profile updated successfully",
     "patient": { "id": 1042, "name": "John Robert Doe", "age": 34, "gender": "male" }
   }
   ```
7. **Client-Side Effect:** Closes modal, updates DOM text nodes in Header Banner without requiring a full page refresh, and flashes a success toast.

---

## 4. Doctor Assignment, Transfer, and Release Lifecycle

Backend File: `/home/zendrick/projects/ProjectClinic - Copy/staff_assign_patient.php`  
Domain Repository: `app/Domains/Appointments/Repositories/AppointmentRepository.php`  
Modals: `#assignDoctorModal`, `#transferDoctorModal`, `#releasePatientModal`

### 4.1 Lifecycle State Machine
```
                       +-----------------------------+
                       |         UNASSIGNED          |
                       +-----------------------------+
                          |                       ^
      direct_assignment   |                       |  release_patient
      (Admin, Staff, or   |                       |  (Assigned Doctor
       Doctor self-assign)|                       |   or Admin)
                          v                       |
                       +-----------------------------+
                       |      ASSIGNED TO DR. A      |
                       +-----------------------------+
                          |                       ^
          direct_transfer |                       |  direct_transfer
          (Admin, Staff,  |                       |  (Admin, Staff,
           or Dr. A)      v                       |   or Dr. B)
                       +-----------------------------+
                       |      ASSIGNED TO DR. B      |
                       +-----------------------------+
```

### 4.2 Security & Ownership Matrix
| Operation | Allowed Roles | Critical Guard Invariants |
|---|---|---|
| **Direct Assignment** (`action=direct_assignment`) | `admin`, `staff`, `receptionist`, `doctor` | - If performed by a `doctor`, they can **only** assign the patient to **themselves** (`target_doctor_id === $_SESSION['user_id']`).<br>- Patient must currently have no active assignment (`is_active = 0` on all records in `patient_assignments`). |
| **Direct Transfer** (`action=direct_transfer`) | `admin`, `staff`, `receptionist`, `doctor` | - If performed by a `doctor`, they must either be the currently assigned doctor OR the destination doctor.<br>- **CRITICAL IN-SERVICE GUARD:** Blocked if `patient_is_currently_in_service($patient_id) === true` (patient seated in dental chair with an open clinical encounter). Must end visit before transfer. |
| **Release Patient** (`action=release_patient`) | `admin`, `doctor` | - Staff/receptionists **cannot** release a patient.<br>- A `doctor` can **only** release their **own** assigned patients (`current_doctor_id === $_SESSION['user_id']`). Doctors cannot release other doctors' patients.<br>- **CRITICAL IN-SERVICE GUARD:** Blocked if patient is currently in service. |

### 4.3 Request Parameters & Response Payloads
- **Endpoint:** `POST /staff_assign_patient.php`
- **HTTP Method:** `POST`
- **Request Headers:** `Content-Type: application/x-www-form-urlencoded`, `X-Requested-With: XMLHttpRequest`

#### Action 1: Direct Assignment
```json
// Request Body
{
  "action": "direct_assignment",
  "patient_id": 1042,
  "doctor_id": 15,
  "notes": "Patient requested Dr. Smith for orthodontic consultation"
}

// Success Response (HTTP 200)
{
  "status": "success",
  "message": "Doctor assigned successfully",
  "data": {
    "assignment_id": 312,
    "doctor_id": 15,
    "doctor_name": "Dr. Jane Smith",
    "assigned_at": "2026-11-20 10:15:00"
  }
}
```

#### Action 2: Direct Transfer
```json
// Request Body
{
  "action": "direct_transfer",
  "patient_id": 1042,
  "new_doctor_id": 22,
  "transfer_reason": "Primary doctor on medical leave",
  "notes": "Transfer approved by clinic supervisor"
}

// Success Response (HTTP 200)
{
  "status": "success",
  "message": "Patient transferred to Dr. Robert Lee successfully",
  "data": {
    "transferred_appointments_count": 1,
    "cancelled_future_appointments_count": 2,
    "queue_ticket_reassigned": true
  }
}
```

#### Action 3: Release Patient
```json
// Request Body
{
  "action": "release_patient",
  "patient_id": 1042,
  "release_reason": "Course of treatment completed; routine maintenance follow-up advised"
}

// Success Response (HTTP 200)
{
  "status": "success",
  "message": "Patient released from doctor care successfully"
}
```

### 4.4 Atomic Database Transactions & Cross-System Side Effects
When `direct_transfer` or `release_patient` executes, the backend wraps operations in a PDO database transaction (`$pdo->beginTransaction()`):
1. **Deactivate Existing Assignment:**
   ```sql
   UPDATE patient_assignments
   SET is_active = 0, transfer_type = :transfer_type, updated_at = NOW()
   WHERE patient_id = :patient_id AND is_active = 1;
   ```
2. **Insert Assignment / Release Log:**
   - For transfers:
     ```sql
     INSERT INTO patient_assignments (patient_id, doctor_id, assigned_by, is_active, notes, created_at)
     VALUES (:patient_id, :new_doctor_id, :auth_uid, 1, :notes, NOW());
     ```
   - For releases:
     ```sql
     INSERT INTO patient_release_logs (patient_id, doctor_id, released_by, release_reason, created_at)
     VALUES (:patient_id, :current_doctor_id, :auth_uid, :reason, NOW());
     ```
3. **Appointment Reassignment & Dissolution (`AppointmentRepository`):**
   - **Today's Active Appointments:** Transferred to the new doctor:
     ```sql
     UPDATE appointments
     SET doctor_id = :new_doctor_id, updated_at = NOW()
     WHERE patient_id = :patient_id AND appointment_date = CURRENT_DATE()
       AND status IN ('pending', 'confirmed');
     ```
   - **Future Appointments with Former Doctor:** Automatically dissolved/cancelled to prevent orphaned doctor calendar schedules:
     ```sql
     UPDATE appointments
     SET status = 'cancelled', cancellation_reason = 'Doctor transferred or released', updated_at = NOW()
     WHERE patient_id = :patient_id AND appointment_date > CURRENT_DATE()
       AND doctor_id = :former_doctor_id AND status IN ('pending', 'confirmed');
     ```
4. **Queue Ticket Synchronization (`reassignTodayQueueTicket`):**
   - If the patient has an active queue ticket today (`queue_tickets.status IN ('waiting', 'called')`), its `doctor_id` is updated to `:new_doctor_id`, and a log is inserted into `queue_assignment_logs`.

---

## 5. Tab 1: Patient Overview Workspace

The Overview Tab serves as the clinical summary cockpit, rendering four key card components:

### 5.1 Overview Cards Breakdown
1. **Patient Demographic Card:**
   - Full legal name, date of birth, age, sex, civil status, occupation, home address.
   - Registration timestamp, registering receptionist name.
   - Emergency contact card: Name, relation, normalized telephone.
2. **Active Package Card:**
   - If enrolled in an active package (`patient_packages.status = 'ACTIVE'`):
     - Package Name: e.g. "Comprehensive Orthodontic Treatment".
     - Total Contract Value: Formatted PHP currency (e.g. `₱60,000.00`).
     - Amount Paid: Sum of non-voided payments (e.g. `₱45,000.00`).
     - Remaining Balance: `₱15,000.00`.
     - Visual Progress Bar: `<div class="progress-bar" style="width: 75%">75% Paid</div>`.
     - Action Links: "View Installments" (switches to Tab 3), "Record Payment" (opens `#recordPaymentModal`).
   - If not enrolled: Shows empty state with "Avail Package" CTA button opening `#availPackageModal`.
3. **Financial Balances Card (Authoritative Split):**
   - **Package Balance:** Derived strictly from `patient_packages.remaining_balance`.
   - **Treatment Ledger Outstanding:** Derived from `treatment_plan_items` where `status != 'completed'` or `paid_amount < fee - discount_amount`.
   - **Total Outstanding:** Sum of both balances. Kept strictly disaggregated so clinical procedure debt is never confused with package installment contracts.
4. **Recent Clinical Lifecycle & Next Appointment Card:**
   - Next Appointment: Date, scheduled time slot, attending doctor, procedure purpose, and status pill. Includes "Reschedule" and "Cancel" buttons.
   - Last Encounter: Date of last visit, treating doctor, procedures performed, and link to view historical SOAP consultation notes.

---

## 6. Tab 2: Treatment Ledger / Digital Index Card (DIC)

Files:
- Frontend View: `/home/zendrick/projects/ProjectClinic - Copy/includes/workspace/treatment_card_table.php`
- JavaScript Engine: `/home/zendrick/projects/ProjectClinic - Copy/includes/components/digital_index_card.php` (1,728 lines)
- Backend Controller: `/home/zendrick/projects/ProjectClinic - Copy/api/treatment_ledger.php` (705 lines)

### 6.1 Architectural Design & Operation Modes
The Digital Index Card is implemented as a JavaScript class (`window.DigitalIndexCard`) that renders both a tabular desktop spreadsheet and responsive mobile cards. It operates in one of three strict modes determined by session authentication and context:
- `EDIT_DOCTOR`: Full administrative and clinical permissions. Doctors and Admins can add rows, edit procedure descriptions, specify tooth numbers, change fees and discounts, sign rows, and checkout.
- `STAFF_PAYMENT`: Receptionists and billing staff. Clinical fields (procedure, tooth number, base fee) are **read-only**. Staff can select rows for today's visit (`is_selected_for_visit`), apply payments, and finalize financial transactions.
- `READ_ONLY`: Patients or unauthorized staff. All inputs disabled; no saving or checkout allowed.

### 6.2 Data Model & Relational Tables
In Legacy Clinic V1, the treatment card ledger spans five tables:
1. `treatment_cards`: Master header record linking `patient_id` and clinic metadata.
2. `treatment_plan_items`: Individual procedure rows on the index card.
   - Columns: `id`, `treatment_card_id`, `visit_id`, `procedure_name`, `tooth_number`, `surface`, `fee`, `discount_amount`, `paid_amount`, `status` (`'scheduled'`, `'pending'`, `'partial'`, `'completed'`), `is_selected_for_visit`, `doctor_id`, `signed_by_doctor_id`, `signed_at`, `notes`, `created_at`, `updated_at`.
3. `treatment_sessions`: Encounter snapshots created upon visit completion.
4. `treatment_session_items`: Line-item snapshots mapping procedure items to completed sessions.
5. `treatment_ledger_edit_logs` / `ledger_edit_logs`: Immutable audit trail of every row edit, fee adjustment, and deletion.

### 6.3 Spreadsheet Row State Machine
```
                       +-----------------------------+
                       |          SCHEDULED          |  (Draft / Planned)
                       +-----------------------------+  - Unlocked
                          |                       ^     - Fully editable
     select_for_visit = 1 |                       |     - Fee/Discount editable
                          v                       |
                       +-----------------------------+
                       |          SELECTED           |  (Active Visit Encounter)
                       +-----------------------------+  - Staged for checkout
                          |                             - Autosaved
                          |
             completeVisit() / finalizeTransaction()
                          |
           +--------------+--------------+
           |                             |
      (Paid in Full)              (Partially Paid)
           |                             |
           v                             v
+-----------------------+     +-----------------------+
|       COMPLETED       |     |        PARTIAL        |
+-----------------------+     +-----------------------+
- Permanently Locked          - Outstanding balance persists
- Read-only; cannot delete    - Next visit can collect remainder
- Linked to Invoice & Session - Snapshot created
```

### 6.4 API Endpoints in `api/treatment_ledger.php`

#### 1. Fetch Ledger (`action=fetch`)
- **Method:** `GET`
- **Parameters:** `patient_id={id}`
- **Response Payload:**
  ```json
  {
    "status": "success",
    "data": {
      "items": [
        {
          "id": 501,
          "procedure_name": "Composite Resin Restoration",
          "tooth_number": "16",
          "fee": 2500.00,
          "discount_amount": 200.00,
          "net_amount": 2300.00,
          "paid_amount": 0.00,
          "balance": 2300.00,
          "status": "scheduled",
          "is_selected_for_visit": 1,
          "doctor_id": 15,
          "doctor_name": "Dr. Jane Smith",
          "signed_at": null,
          "notes": "Occlusal cavity restoration"
        }
      ],
      "financial_summary": {
        "total_fee": 2500.00,
        "total_discount": 200.00,
        "net_total": 2300.00,
        "total_paid": 0.00,
        "outstanding_balance": 2300.00
      }
    }
  }
  ```

#### 2. Save Sheet / Row (`action=save_sheet` or `action=save_row`)
- **Method:** `POST`
- **Request Body (JSON):**
  ```json
  {
    "action": "save_sheet",
    "patient_id": 1042,
    "items": [
      {
        "id": 501,
        "procedure_name": "Composite Resin Restoration",
        "tooth_number": "16",
        "fee": 2500.00,
        "discount_amount": 200.00,
        "notes": "Occlusal cavity restoration"
      },
      {
        "id": "temp_1710928347",
        "procedure_name": "Prophylaxis (Scaling & Polishing)",
        "tooth_number": "All",
        "fee": 1500.00,
        "discount_amount": 0.00,
        "notes": "Routine cleaning"
      }
    ]
  }
  ```
- **Backend Behavior:**
  - Iterates over items. Temporary IDs (`temp_*`) trigger `INSERT INTO treatment_plan_items`. Existing IDs trigger `UPDATE treatment_plan_items`.
  - **Critical Rule:** Rows with `status = 'completed'` cannot have their `fee`, `discount_amount`, or `procedure_name` altered. Attempts to modify completed rows throw HTTP 403.
  - Inserts audit diff into `treatment_ledger_edit_logs` recording previous fee, new fee, and user ID.

#### 3. Complete Visit & Finalize Transaction (`action=complete_visit` or `action=finalize_transaction`)
- **Method:** `POST`
- **Payload:**
  ```json
  {
    "action": "complete_visit",
    "patient_id": 1042,
    "visit_id": 88,
    "payment_method": "cash",
    "amount_received": 3800.00,
    "selected_item_ids": [501, 502],
    "notes": "Procedure completed smoothly; follow up in 6 months"
  }
  ```
- **Execution Workflow:**
  1. Opens database transaction.
  2. Queries selected items with `SELECT * FROM treatment_plan_items WHERE id IN (...) FOR UPDATE`.
  3. Verifies items belong to `patient_id`.
  4. Calculates line totals: `net = fee - discount`. If `amount_received >= net`, marks `status = 'completed'`, `paid_amount = net`.
  5. Inserts master snapshot record into `treatment_sessions` (`patient_id`, `doctor_id`, `visit_id`, `session_date`, `total_amount`, `notes`).
  6. Inserts items into `treatment_session_items`.
  7. Generates formal invoice in `invoices` (`invoice_number` via sequence `INV-{YYYYMMDD}-{XXXX}`).
  8. Inserts invoice items into `invoice_items` (`source_type = 'service'`).
  9. Inserts transaction into `payment_transactions` (`reference_number`, `amount`, `payment_method`).
  10. Updates `patient_visits` record (`status = 'completed'`, `ended_at = NOW()`).
  11. Commits transaction and returns receipt payload for modal rendering.

---

## 7. Tab 3: Clinic Packages & Package Payments

Files:
- Modals View: `/home/zendrick/projects/ProjectClinic - Copy/resources/views/components/patient/package_modals.php`
- Void Controller: `/home/zendrick/projects/ProjectClinic - Copy/api/packages/void_payment.php`
- Domain Service: `/home/zendrick/projects/ProjectClinic - Copy/app/Domains/Packages/Services/PackageService.php` (449 lines)
- Catalog Manager: `/home/zendrick/projects/ProjectClinic - Copy/packages_list.php`

### 7.1 Catalog vs Patient Instances
1. **Clinic Packages Catalog (`clinic_packages`):**
   - Template definitions managed in `packages_list.php`.
   - Columns: `id`, `name`, `description`, `total_contract_amount`, `standard_duration_months`, `default_downpayment`, `is_active`, `created_at`.
   - Enforces unique package names (`name UNIQUE`). Archived packages (`is_active = 0`) cannot be newly assigned but persist on existing contracts.
2. **Patient Package Agreements (`patient_packages`):**
   - Represents an agreed contractual instance for a specific patient.
   - Columns: `id`, `patient_id`, `package_id`, `contract_amount`, `discount_percent`, `discount_amount`, `total_payable`, `amount_paid`, `remaining_balance`, `status` (`'ACTIVE'`, `'COMPLETED'`, `'CANCELLED'`), `start_date`, `completed_at`, `notes`.
3. **Package Payments (`package_payments`):**
   - Individual installment records.
   - Columns: `id`, `patient_package_id`, `visit_id`, `amount`, `payment_method`, `payment_date`, `reference_number`, `notes`, `status` (`'completed'`, `'draft'`, `'voided'`), `voided_at`, `voided_by`, `void_reason`.

### 7.2 The "One Active Package" Rule
A strict business rule enforced in `PackageService::enrollPatient()` specifies:
> **A patient may have at most ONE active package at any given time.**  
> If an administrator or doctor enrolls a patient into a new package while an existing package has `status = 'ACTIVE'`, the previous package agreement is automatically transitioned to `status = 'CANCELLED'`.

### 7.3 Draft vs Completed Payments in Active Visits
When a receptionist or doctor records a package installment payment during an active visit encounter (`visit_id` present), the payment is initially staged with:
```sql
status = 'draft'
```
- **Draft Invariant:** Draft payments are projected in the UI but are **not deducted** from `patient_packages.remaining_balance` until the visit is completed via `completeVisit()` or `finalizeTransaction()`.
- **Pre-Checkout Removal:** If an entered installment is mistaken or discarded before encounter checkout, clicking "Delete Draft" permanently deletes the un-finalized draft row (`DELETE FROM package_payments WHERE id = :id AND status = 'draft'`).
- **Checkout Finalization:** Upon visit completion, `PackageService::commitDraftPayments($visit_id)` executes:
  ```sql
  UPDATE package_payments
  SET status = 'completed', updated_at = NOW()
  WHERE visit_id = :visit_id AND status = 'draft';
  ```
  Followed by an atomic recalculation of `remaining_balance`.

### 7.4 Forensic Trace: Payment Voiding (`api/packages/void_payment.php`)
Voiding a completed package payment is a strictly controlled, immutable accounting reversal.

#### Request Parameters
- **Endpoint:** `POST /api/packages/void_payment.php`
- **Authentication:** `require_roles_json(['admin', 'doctor'])` (Staff/receptionists **cannot** void payments).
- **Request Body (JSON):**
  ```json
  {
    "payment_id": 418,
    "void_reason": "Erroneous credit card transaction; patient paid via bank transfer instead"
  }
  ```

#### Backend Execution Flow & Pessimistic Locking
```
[POST /api/packages/void_payment.php]
   |
   v
[Auth & Role Check: Admin / Doctor Only]
   |
   v
[Begin PDO Transaction: $pdo->beginTransaction()]
   |
   v
[Pessimistic Lock on Payment Record]
   SELECT * FROM package_payments WHERE id = :payment_id FOR UPDATE;
   - Check: payment exists and status === 'completed'. If already voided, rollback & HTTP 400.
   |
   v
[Pessimistic Lock on Parent Package Agreement]
   SELECT * FROM patient_packages WHERE id = :patient_package_id FOR UPDATE;
   |
   v
[Mark Payment as Voided (Immutable Preservation)]
   UPDATE package_payments
   SET status = 'voided',
       voided_at = NOW(),
       voided_by = :auth_user_id,
       void_reason = :void_reason
   WHERE id = :payment_id;
   |
   v
[Recalculate Authoritative Package Balance]
   SELECT COALESCE(SUM(amount), 0) AS total_valid_paid
   FROM package_payments
   WHERE patient_package_id = :package_id AND status = 'completed';

   $new_balance = $package['contract_amount'] - $total_valid_paid;
   $new_status = ($new_balance <= 0) ? 'COMPLETED' : 'ACTIVE';

   UPDATE patient_packages
   SET amount_paid = :total_valid_paid,
       remaining_balance = :new_balance,
       status = :new_status,
       updated_at = NOW()
       WHERE id = :package_id;
   |
   v
[Audit & Payment Transaction Log]
   INSERT INTO payment_transactions (patient_id, amount, payment_method, action, reference_number, notes)
   VALUES (:pid, -:amount, 'reversal', 'void', :ref_num, :audit_notes);
   |
   v
[$pdo->commit()]
   |
   v
[JSON Response with Updated Balances]
```

---

## 8. Tab 4: Appointments & Clinical Visits

### 8.1 Appointments Data Grid & Card View
Tab 4 displays the patient's complete appointment and encounter history.
- **Fields Displayed:** Appointment Date, Time Window, Attending Doctor, Purpose/Service Category, Status Badge, Linked Visit Status, Action Buttons.
- **Status Badges:**
  - `pending` (Yellow): Awaiting clinic confirmation.
  - `confirmed` (Blue): Patient confirmed attendance.
  - `in-service` (Purple pulsing): Patient currently seated in chair.
  - `completed` (Green): Encounter finished and bill processed.
  - `cancelled` (Red): Cancelled by staff or patient.
  - `no-show` (Gray): Patient failed to arrive.

### 8.2 Clinical SOAP Notes System
File: `resources/views/doctor/soap_notes.php` & `ajax_patient_clinical_intake.php`
During consultations, the doctor records clinical progress notes using the SOAP methodology:
- **S - Subjective:** Chief Complaint, Patient History.
- **O - Objective:** Clinical Examination Findings, Diagnostic Tests.
- **A - Assessment:** Diagnosis, Differential Diagnoses.
- **P - Plan:** Treatment Undertaken, Prescriptions, Follow-Up Plan.

#### Quick Tags Bar
Four quick-insert pill buttons inject standard clinical boilerplate into the editor:
- `+ Complaint`: Inserts `[Chief Complaint]: `
- `+ Findings`: Inserts `[Clinical Findings]: Tooth #___ shows...`
- `+ Assessment`: Inserts `[Assessment]: `
- `+ Plan`: Inserts `[Treatment Plan]: `

#### Auto-Save Mechanics (`ajax_patient_clinical_intake.php`)
- **Trigger:** JavaScript `input` event on the SOAP textarea, debounced by 1,000ms.
- **Request Payload:**
  ```json
  {
    "action": "save_notes",
    "visit_id": 88,
    "patient_id": 1042,
    "chief_complaint": "Severe throbbing pain in upper right quadrant",
    "findings": "Deep caries on mesial surface of tooth 16",
    "treatment_notes": "Local anesthesia administered (2% Lidocaine 1:100k epi). Excavated caries.",
    "progress_notes": "Temporary restoration placed. Prescribed Ibuprofen 400mg."
  }
  ```
- **Locked Note Rule:** Once a visit is marked `'completed'` (`patient_visits.status = 'completed'`), the base SOAP notes textarea becomes **read-only**. Any subsequent modifications must be made via the Clinical Addendum modal (`#amendModal`), which stores timestamped amendments in `clinical_note_amendments`.

---

## 9. Tab 5: Invoices, Unified Billing & Official Receipts

Files:
- Component: `/home/zendrick/projects/ProjectClinic - Copy/includes/components/receipt_modal.php`
- Email Dispatch: `/home/zendrick/projects/ProjectClinic - Copy/send_receipt_email.php`
- Live SSE: `/home/zendrick/projects/ProjectClinic - Copy/queue_sse.php`

### 9.1 Invoices Table & Live SSE Sync
The Invoices tab displays all historical billing invoices generated from treatment ledger completions and package payments.
- Columns: Invoice Number (`INV-YYYYMMDD-XXXX`), Date, Items/Services Summary, Total Amount, Discount, Net Amount, Paid Amount, Balance Due, Payment Status (`PAID`, `PARTIAL`, `UNPAID`, `VOID`), Actions.
- **Live Sync Badge:** The UI establishes an EventSource connection to `queue_sse.php`. Whenever a cashier or doctor finalizes an invoice, an SSE event (`invoice_created` or `payment_recorded`) updates the invoice grid and balance KPI tiles without page refresh.

### 9.2 Dual-Format Official Receipt Modal (`#officialReceiptModal`)
Clicking "Print Receipt" opens `#officialReceiptModal`, which supports two distinct rendering pipelines:
1. **Standard Graphical Receipt / PDF:**
   - Full A4/Letter printable layout with clinic logo, registration details, tax identification numbers, itemized procedures, subtotal, discounts, vat/tax lines, payments applied, and doctor license numbers.
2. **80mm ESC/POS Thermal Receipt (`window.printDccThermalReceipt`):**
   - Formatted for POS receipt printers (32 to 42 monospace characters per line).
   - Generates compact, high-contrast monospace text:
     ```text
     ========================================
                 DENTRA DENTAL CLINIC        
          123 Health Ave, Metro Manila       
                TIN: 123-456-789-000         
     ========================================
     Receipt #: REC-20261120-0088
     Date: Nov 20, 2026  14:32:10
     Patient: John Doe (#P-1042)
     Attending: Dr. Jane Smith (Lic: 0098765)
     ----------------------------------------
     DESCRIPTION                QTY    AMOUNT
     ----------------------------------------
     Comp Resin Rest (T16)       1   2,500.00
       Discount: -200.00             (200.00)
     Prophylaxis (Full Mouth)    1   1,500.00
     ----------------------------------------
     SUBTOTAL:                       4,000.00
     DISCOUNTS:                       -200.00
     NET TOTAL:                      3,800.00
     CASH TENDERED:                  4,000.00
     CHANGE:                           200.00
     ----------------------------------------
     BALANCE DUE:                        0.00
     ========================================
           THANK YOU FOR YOUR SMILE!         
     ========================================
     ```

### 9.3 Asynchronous Email Receipt Dispatch (`send_receipt_email.php`)
- **Trigger:** Clicking "Email Receipt" inside the receipt modal.
- **Endpoint:** `POST /send_receipt_email.php`
- **Payload:** `{"invoice_id": 88, "recipient_email": "john.doe@example.com"}`
- **FastCGI Non-Blocking Optimization:**
  To prevent HTTP request timeouts while connecting to external SMTP gateways, `send_receipt_email.php` flushes an immediate HTTP 200 response to the client browser using `fastcgi_finish_request()`. The script continues execution in the background:
  1. Instantiates `PHPMailer`.
  2. Generates the PDF receipt attachment in memory via Dompdf.
  3. Sends email via authenticated TLS SMTP.
  4. Records delivery status in `notification_deliveries`.

---

## 10. Tab 6: Patient Documents & Clinical Attachments

Files:
- Upload Handler: `/home/zendrick/projects/ProjectClinic - Copy/ajax_patient_clinical_intake.php`
- Protected Streamer: `/home/zendrick/projects/ProjectClinic - Copy/serve_attachment.php`

### 10.1 Storage Architecture & Scoping
In Legacy Clinic V1, attachments are strictly tied to a clinical encounter (`visit_id`):
- **Physical Disk Path:** `private/visit_attachments/{visit_id}/{file_name}`.
- **Relational Table:** `visit_attachments`.
  - Columns: `id`, `visit_id`, `patient_id`, `file_name`, `original_name`, `file_type`, `file_size`, `uploaded_by`, `created_at`.
- **Allowed Formats:** Images only (`image/jpeg`, `image/png`, `image/jpg`). PDFs or arbitrary documents are blocked.
- **File Size Limit:** 5 Megabytes per upload.

### 10.2 Protected Proxy Streaming (`serve_attachment.php`)
Direct public web access to `private/visit_attachments/` is prohibited via `.htaccess` (`Deny from all`). Files are streamed strictly through `serve_attachment.php`:
1. Validates user session (`$_SESSION['user_id']`).
2. Checks role permissions (Admin, Doctor, Staff, or the authenticated Patient).
3. Resolves attachment ID from `visit_attachments`.
4. Validates file existence on disk (`realpath()` inside allowed directory).
5. Sets security headers:
   ```php
   header('Content-Type: ' . $attachment['file_type']);
   header('Content-Length: ' . filesize($path));
   header('X-Content-Type-Options: nosniff');
   header('Content-Disposition: inline; filename="' . basename($attachment['original_name']) . '"');
   readfile($path);
   ```

---

## 11. Tab 7: Unified Patient Timeline & Lifecycle Stream

Tab 7 renders a single chronological event feed representing the patient's entire medical and administrative journey.

### 11.1 Multi-Table Aggregation Engine
The timeline aggregates events from 7 relational tables via unified `UNION ALL` queries:
```sql
SELECT 'appointment' AS event_type, created_at AS occurred_at, status AS event_title, notes AS event_details, doctor_id
FROM appointments WHERE patient_id = :pid
UNION ALL
SELECT 'clinical_soap' AS event_type, updated_at AS occurred_at, 'Clinical SOAP Note Recorded' AS event_title, chief_complaint AS event_details, doctor_id
FROM patient_visits WHERE patient_id = :pid AND chief_complaint IS NOT NULL
UNION ALL
SELECT 'treatment_procedure' AS event_type, created_at AS occurred_at, procedure_name AS event_title, CONCAT('Fee: ₱', fee, ' | Status: ', status) AS event_details, doctor_id
FROM treatment_plan_items WHERE treatment_card_id = :card_id
UNION ALL
SELECT 'package_payment' AS event_type, payment_date AS occurred_at, 'Package Installment Payment' AS event_title, CONCAT('Amount: ₱', amount, ' (', payment_method, ')') AS event_details, NULL AS doctor_id
FROM package_payments WHERE patient_package_id = :pkg_id AND status = 'completed'
UNION ALL
SELECT 'invoice' AS event_type, invoice_date AS occurred_at, CONCAT('Invoice #', invoice_number) AS event_title, CONCAT('Total: ₱', total_amount, ' | Status: ', payment_status) AS event_details, NULL AS doctor_id
FROM invoices WHERE patient_id = :pid
UNION ALL
SELECT 'doctor_assignment' AS event_type, created_at AS occurred_at, 'Doctor Assigned/Transferred' AS event_title, notes AS event_details, doctor_id
FROM patient_assignments WHERE patient_id = :pid
UNION ALL
SELECT 'doctor_release' AS event_type, created_at AS occurred_at, 'Patient Released by Doctor' AS event_title, release_reason AS event_details, doctor_id
FROM patient_release_logs WHERE patient_id = :pid
ORDER BY occurred_at DESC;
```

### 11.2 Category Badges & Filtering
The UI provides toggle filters:
- **All Events:** Full master feed.
- **Clinical Only:** SOAP notes, procedures, diagnostic attachments.
- **Billing Only:** Invoices, payments, package installments.
- **Administrative Only:** Doctor assignments, appointment schedule updates.

---

## 12. Global Modals & Cross-Cutting Controls

### 12.1 Master Clinic Activity & Transfer Feed Modal (`#masterClinicActivityFeedModal`)
- **Trigger:** "All Activity Logs" button in Mode A Directory Header.
- **Backend Endpoint:** `GET /get_global_activity_logs.php`
- **Functionality:** Displays a clinic-wide event audit log across all patients. Allows clinic directors and head nurses to monitor patient flows, recent doctor transfers, emergency consults, and high-value payments.

### 12.2 Floating Action Dock (`resources/views/components/patient/floating_dock.php`)
A persistent floating bar anchored at the bottom-right of the patient record:
- **Buttons:**
  1. `Jump to Tab`: Quick dropdown to navigate between Overview, Appts, Package, Ledger, Invoices, Timeline.
  2. `Schedule Appointment`: Opens appointment drawer modal.
  3. `Avail Package / Payment`: Contextual trigger opening `#availPackageModal` or `#recordPaymentModal`.
  4. `Edit Profile`: Opens `#staffEditPatientModal`.
  5. `Assign / Transfer Doctor`: Dynamic based on assignment state.
  6. `Add Procedure Row`: Directly appends a new blank row to the Treatment Ledger (active when on Tab 2).
  7. `Save Sheet`: Triggers `DigitalIndexCard.saveSheet()` (active when on Tab 2).
  8. `Finalize Visit`: Triggers visit checkout and invoice generation.

---

## 13. Role-Based Access Control (RBAC) & Permissions Matrix

| Feature / Action | Admin | Doctor | Staff / Receptionist | Patient (Self-Service) |
|---|:---:|:---:|:---:|:---:|
| **Directory Search & View** | Full Access | Full Access | Full Access | Denied |
| **View Unassigned Patients** | Yes | Yes | Yes | Denied |
| **View Assigned Patients** | All | Own + Unassigned | All | Own Record Only |
| **Register New Patient** | Yes | Yes | Yes | Self-registration |
| **Edit Patient Demographics** | Yes | Yes | Yes | Read-only / Profile request |
| **Assign Unassigned Patient** | Yes | Yes (Self only) | Yes | Denied |
| **Transfer Doctor** | Yes | Yes (Assigned only) | Yes | Denied |
| **Release Patient** | Yes | Yes (Own only) | **Denied** | Denied |
| **Create Treatment Row** | Yes | Yes | **Denied** | Denied |
| **Edit Procedure / Fee / Discount** | Yes | Yes | **Denied** | Denied |
| **Select Row for Visit** | Yes | Yes | Yes | Denied |
| **Delete Scheduled Row** | Yes | Yes | **Denied** | Denied |
| **Record Ledger Payment** | Yes | Yes | Yes | Denied |
| **Finalize Encounter / Checkout**| Yes | Yes | Yes | Denied |
| **Enroll Clinic Package** | Yes | Yes | Yes | Denied |
| **Record Package Installment** | Yes | Yes | Yes | Denied |
| **Void Package Payment** | **Yes** | **Yes** | **Denied (HTTP 403)** | Denied |
| **Delete Draft Payment** | Yes | Yes | Yes | Denied |
| **Record / Amend SOAP Notes** | Yes | Yes | **Denied** | Read-only |
| **Upload Clinical Images** | Yes | Yes | Yes (Walk-in intake) | Denied |
| **Print / Email Official Receipt**| Yes | Yes | Yes | Download Receipt |

---

## 14. Complete State Transitions & Finalization Matrix

| Domain Entity | Status Flow | Transition Trigger | Reversible? | Locking Invariant |
|---|---|---|---|---|
| **Treatment Ledger Row** (`treatment_plan_items`) | `scheduled` -> `selected` -> `completed` (or `partial`) | `complete_visit` or `finalize_transaction` | **No** (Once `completed`, row is permanently locked) | Cannot edit fee, discount, or procedure name once `completed`. Must issue separate adjustment row if erroneous. |
| **Package Agreement** (`patient_packages`) | `ACTIVE` -> `COMPLETED` | Total payments >= `contract_amount` | **Yes** (Reverts to `ACTIVE` if a payment is voided) | `PackageService::voidPayment()` automatically reopens a `COMPLETED` contract if balance > 0. |
| **Package Agreement** (`patient_packages`) | `ACTIVE` -> `CANCELLED` | Enrolling a new package | **No** | Superseded contracts cannot be reopened. |
| **Package Payment** (`package_payments`) | `draft` -> `completed` | Encounter checkout (`commitDraftPayments`) | **Yes** (via Void) | Moves from draft stage to permanent ledger. |
| **Package Payment** (`package_payments`) | `completed` -> `voided` | `POST /api/packages/void_payment.php` | **No** (Cannot un-void) | Row preserved immutably with `voided_at`, `voided_by`, `void_reason`. |
| **Package Payment** (`package_payments`) | `draft` -> *(Deleted)* | "Delete Draft" button | **Yes** (Permanent deletion) | Only un-finalized draft rows can be deleted. |
| **Doctor Assignment** (`patient_assignments`) | `is_active = 1` -> `is_active = 0` | `direct_transfer` or `release_patient` | **No** (Creates new log) | Blocked if `patient_is_currently_in_service()`. Future appointments cancelled. |
| **Clinical SOAP Note** (`patient_visits`) | `unlocked` -> `locked` | Encounter checkout | **No** | Textarea becomes read-only. Further clinical commentary requires addendum via `#amendModal`. |
| **Billing Invoice** (`invoices`) | `UNPAID` / `PARTIAL` -> `PAID` | Payment transaction application | **Yes** (via BIR void) | Voiding marks invoice `status = 'VOID'`; negative transaction posted. |

---

## 15. End-to-End Forensic Traceability Matrix

| UI Component / Button | DOM Selector | Event / Trigger | JavaScript Handler | HTTP Endpoint & Method | Backend Handler / Domain Class | Database Tables & SQL Operations | Response / UI Side Effect |
|---|---|---|---|---|---|---|---|
| **Search Input** | `#searchInput` | `input` (300ms debounce) | `patientDirectory.handleSearch()` | `GET patient_records_list.php?search={kw}` | `patient_records_list.php` | `SELECT users WHERE role='patient' AND (name LIKE ...)` | Renders filtered patient table rows |
| **Filter Segment** | `.assignment-filter-btn` | `click` | `patientDirectory.setFilter(btn.value)` | `GET patient_records_list.php?assignment_status={s}` | `patient_records_list.php` | `SELECT users JOIN patient_assignments ...` | Updates table with assigned/unassigned scope |
| **Open Record** | `a.btn-open-record` | `click` | Browser Navigation | `GET patient_records_list.php?patient_id={id}` | `patient_records_list.php` + `ajax_get_patient_record.php` | Queries patient, doctor, packages, appointments, visits, ledgers | Transitions UI into Mode B Workspace |
| **Edit Profile Button** | `#btnEditPatientProfile` | `click` | `patientProfile.openModal()` | None (DOM Modal Open) | Client Modal `#staffEditPatientModal` | None | Shows profile edit form prefilled with data |
| **Save Profile Form** | `#formEditPatient` | `submit` | `patientProfile.submit(e)` | `POST /staff_edit_patient.php` | `staff_edit_patient.php` | `UPDATE users SET ... WHERE id = :id; INSERT INTO audit_logs ...` | Updates header text nodes; flashes success toast |
| **Assign Doctor** | `#btnConfirmAssignDoctor` | `click` | `doctorAssignment.submitAssign()` | `POST /staff_assign_patient.php` | `staff_assign_patient.php` | `INSERT INTO patient_assignments ...` | Updates doctor badge in header; refreshes timeline |
| **Transfer Doctor** | `#btnConfirmTransferDoctor` | `click` | `doctorAssignment.submitTransfer()` | `POST /staff_assign_patient.php` + `AppointmentRepository` | `staff_assign_patient.php` | `UPDATE patient_assignments SET is_active=0; UPDATE appointments SET doctor_id=...` | Reassigns appointments; updates header doctor badge |
| **Release Patient** | `#btnConfirmReleasePatient`| `click` | `doctorAssignment.submitRelease()` | `POST /staff_assign_patient.php` + `AppointmentRepository` | `staff_assign_patient.php` | `UPDATE patient_assignments SET is_active=0; INSERT INTO patient_release_logs ...` | Header switches to "Unassigned" pill |
| **Add Ledger Row** | `#btnAddLedgerRow` | `click` | `window.DigitalIndexCard.addRow()` | None (Local DOM insertion) | `includes/components/digital_index_card.php` | None | Appends editable row with temp ID (`temp_*`) |
| **Recalculate Row** | `input.ledger-calc` | `input` | `window.DigitalIndexCard.recalcRow(row)`| None (Local math) | `includes/components/digital_index_card.php` | None | Updates Net Total (`fee - disc`) and Balance |
| **Save Treatment Sheet**| `#btnSaveLedgerSheet` | `click` | `window.DigitalIndexCard.saveSheet()` | `POST /api/treatment_ledger.php` (`action=save_sheet`) | `api/treatment_ledger.php` | `INSERT / UPDATE treatment_plan_items; INSERT INTO treatment_ledger_edit_logs` | Flashes saved status; replaces temp IDs |
| **Checkout / Finalize** | `#btnFinalizeTransaction`| `click` | `window.DigitalIndexCard.finalizeTransaction()`| `POST /api/treatment_ledger.php` (`action=complete_visit`) | `api/treatment_ledger.php` | `UPDATE treatment_plan_items SET status='completed'; INSERT INTO invoices, invoice_items, payment_transactions` | Locks rows; opens `#officialReceiptModal` |
| **Avail Package** | `#btnEnrollPackage` | `submit` | `packageManager.enroll(e)` | `POST /app/Domains/Packages/Services/PackageService.php` | `PackageService::enrollPatient()` | `UPDATE patient_packages SET status='CANCELLED'; INSERT INTO patient_packages ...` | Renders active package card; updates summary |
| **Record Installment** | `#btnSavePackagePayment`| `submit` | `packageManager.recordPayment(e)` | `POST /app/Domains/Packages/Services/PackageService.php` | `PackageService::recordPayment()` | `INSERT INTO package_payments (status='completed'/'draft'); UPDATE patient_packages` | Updates remaining balance & progress bar |
| **Void Package Payment**| `button.btn-void-payment` | `click` | `packageManager.voidPayment(id)` | `POST /api/packages/void_payment.php` | `api/packages/void_payment.php` | `SELECT FOR UPDATE; UPDATE package_payments SET status='voided'; Recalculate balance` | Marks payment voided; adjusts package balance |
| **Save SOAP Notes** | `#soapNotesTextarea` | `input` (1000ms debounce) | `soapNotes.autoSave()` | `POST /ajax_patient_clinical_intake.php` (`action=save_notes`)| `ajax_patient_clinical_intake.php` | `UPDATE patient_visits SET chief_complaint=..., findings=... WHERE id=:id` | Flashes "All changes saved" badge |
| **Print Thermal Receipt**| `#btnPrintThermal` | `click` | `window.printDccThermalReceipt()` | None (Browser Window Print / ESC-POS stream)| `includes/components/receipt_modal.php` | None | Spools 80mm thermal receipt to printer |
| **Email Receipt** | `#btnSendReceiptEmail` | `click` | `receiptModal.sendEmail()` | `POST /send_receipt_email.php` | `send_receipt_email.php` | Generates PDF in memory; dispatches SMTP via FastCGI background task | Flashes "Receipt emailed successfully" toast |

---

## 16. Forensic Verdict & Parity Mandate for DENTRA V2

1. **Zero Divergence in Relational Source of Truth:**  
   Every treatment ledger entry, package agreement, payment transaction, doctor assignment, and clinical SOAP record must operate on the exact canonical database tables documented in `docs/quality-control/patient-records-finalization/03-patient-data-architecture.md`. DENTRA V2 React components must never maintain divergent financial state or separate ledger stores.
2. **Strict Financial Separation Invariant:**  
   The authoritative financial engine must strictly preserve the disaggregation between **Package Installment Debt** (`patient_packages.remaining_balance`) and **Clinical Treatment Card Outstanding** (`treatment_plan_items` unpaid balance). These two financial obligations must never be merged into an ambiguous single balance.
3. **Pessimistic Concurrency Preservation:**  
   All critical financial and lifecycle transitions—specifically Package Payment Voiding, Visit Encounter Checkout, and Doctor Assignment Transfers—must enforce row-level pessimistic locking (`FOR UPDATE`) to guarantee zero duplicate submissions or race conditions.
4. **Clinical Immutability & Audit Trail:**  
   Once clinical procedures and SOAP notes are completed at visit checkout, they become legally binding and immutable. Corrections must be handled through formal addenda (`clinical_note_amendments`) or adjustment ledger rows, preserving an unbroken forensic audit log.
