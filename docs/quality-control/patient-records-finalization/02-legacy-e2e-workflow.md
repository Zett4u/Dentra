# DENTRA V2 Quality Control: Legacy End-to-End Workflow Verification
**Target Milestone:** Patient Records Workspace Finalization  
**Document ID:** `02-legacy-e2e-workflow.md`  
**Agent:** Agent 2 — Legacy End-to-End Workflow Checker (`pr-legacy-e2e`)  
**Scope:** Complete Step-by-Step Legacy Execution Paths (Admin, Receptionist/Staff, Doctor) across `/home/zendrick/projects/ProjectClinic - Copy`, cross-referenced with `TESTING_CHECKLIST.md` and legacy system documentation (`calendar,dcc,followupcenter.docx`).

---

## Executive Summary & System Architecture Map

The Legacy Clinic management system (`ProjectClinic`) implements the Patient Records workspace through a hybrid multi-role PHP/JavaScript architecture centered on `patient_records_list.php` (6,182 LOC), supported by dedicated component templates, modular AJAX handlers, and REST-style endpoints.

### Core Architecture Components
1. **Directory vs. Workspace Controller (`patient_records_list.php`)**:
   - **Mode A (Directory View)**: Displays paginated patient directory with multi-role segmented filters (`Unassigned`, `Assigned`, `My Patients`, `All`), multi-field search, and doctor assignment dropdowns.
   - **Mode B (Patient Workspace)**: Activated when `patient_id` parameter is present (`patient_records_list.php?patient_id={id}`). Renders the patient header banner (`header_banner.php`), responsive single-row tab navigation (`#patientRecordTabs`), active tab pane, and the queue-aware floating action dock (`floating_dock.php`).
2. **Tab Modules**:
   - Tab 1: **Overview** (`#content-overview`): Demographics, household memberships, insurance/package summary, top financial KPI metric cards.
   - Tab 2: **Appointments** (`#content-appointments`): Past visits, upcoming appointments, appointment editor drawer trigger.
   - Tab 3: **Package** (`#content-package`): Active dental package contract tracking, installment payment history, package modals.
   - Tab 4: **Treatment** (`#content-treatment`): The Digital Index Card (DIC) / Treatment Ledger (`digital_index_card.php`), Photos & Clinical Attachments gallery (`visit_attachments`), and SOAP Consultation Notes card (`soap_notes.php`).
   - Tab 5: **Billing** (`#content-billing`): Invoices, itemized billing, receipt generation, payment history deduplication.
   - Tab 6: **Timeline** (`#content-timeline`): Unified chronological audit trail combining appointments, visits, clinical notes, payments, and assignment transfers.
3. **Queue-Aware Floating Action Dock (`#ehrFloatingDock`)**:
   - Dynamically checks `patient_is_currently_in_service($patientId)` via `includes/auth.php`.
   - If patient is currently active in consultation in Doctor Command Center (DCC), displays `In Consultation (DCC)` status, disables staff checkout collisions, and presents doctors with `[Go to Workspace]`.
4. **Role Guards & Permissions**:
   - Guard: `require_roles_page(['doctor', 'staff', 'admin'])`.
   - `admin`: Unrestricted read/write access to all demographic, financial, assignment, and ledger operations.
   - `staff`: Front-desk operations, patient registration, demographic updates, doctor assignment/transfer/release, package availing, payment entries, invoice reviews, receipt printing/emailing, attachment uploads. Clinical SOAP note editing is restricted.
   - `doctor`: Clinical diagnosis, SOAP notes authoring/editing, procedure addition/editing, treatment status transitions/locking, attachments review/upload. Directory defaults to "My Patients".

---

## 26 End-to-End Workflow Specifications

```
                                  LEGACY PATIENT RECORDS WORKFLOW PIPELINE
  ==================================================================================================================
  [1. Open Directory] ──> [2. Search & Filter] ──> [3. Select Patient] ──> [4. Open Workspace View]
                                                                                   │
       ┌────────────────────────┬─────────────────────────┬────────────────────────┼────────────────────────┐
       ▼                        ▼                         ▼                        ▼                        ▼
  [5. Demographics]       [9. Appointments]      [10. Packages]          [11. Treatment Ledger]     [17. Invoices]
  [6. Edit Profile]       [21. Timeline]         - Avail Package         [12. Add Procedure]        [18. Receipts]
  [7. Contact Info]       [22. Medical Alerts]   - Record Installment    [13. Edit Procedure]       [16. Balances]
  [8. Doctor Assignment]                         - Complete Package      [14. Status & Locking]     [19. Documents]
                                                                         [15. Enter Payment]        [20. SOAP Notes]
       │                                                                           │                        │
       └────────────────────────┬─────────────────────────┬────────────────────────┴────────────────────────┘
                                ▼                         ▼
                        [23. Save Changes] ──> [24. Reopen Workspace] ──> [25. Verify Persistence] ──> [26. DCC Parity]
  ==================================================================================================================
```

---

### Workflow 1: Open Patient Records

#### 1. Starting State
- User (Admin, Staff, or Doctor) is authenticated in the system (`$_SESSION['user']` populated).
- Navigating from main clinic dashboard, navigation sidebar (`sidebar.php`), or direct link.

#### 2. User Action
- User clicks "Patient Records" in the main navigation menu or navigates directly to `http://localhost/patient_records_list.php`.

#### 3. Frontend Behavior
- Browser loads `patient_records_list.php` without query parameters.
- Mode A (Directory View) is rendered:
  - Top header displays "Patient Directory" with total active patient count.
  - Search input box `#patientSearchInput` is initialized with autofocus.
  - Role-specific segmented control filter pills are rendered (`#assignmentFilterGroup`).
  - Patient table `#patientTableList` renders first 10 patient records with skeleton loaders transitioning to rendered rows.
  - Bottom pagination controls (`.pagination-container`) display total page count.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php`
- **Method:** `GET`
- **Payload / Query Parameters:** None (defaults applied: `page=1`, `assignment_status=all` or `my_patients` based on role).

#### 5. Database Mutation
- **Mutations:** None (Read-only execution).
- **Queries Executed:**
  ```sql
  -- Role check & active patient count
  SELECT COUNT(*) as total_patients FROM users WHERE role = 'patient' AND is_active = 1;
  -- Directory pagination query (10 per page)
  SELECT u.id, u.first_name, u.middle_name, u.last_name, u.suffix, u.email, u.phone, 
         u.birthday, u.gender, pa.doctor_id, d.first_name AS doc_first, d.last_name AS doc_last
  FROM users u
  LEFT JOIN patient_assignments pa ON u.id = pa.patient_id AND pa.is_active = 1
  LEFT JOIN users d ON pa.doctor_id = d.id
  WHERE u.role = 'patient' AND u.is_active = 1
  ORDER BY u.last_name ASC, u.first_name ASC
  LIMIT 10 OFFSET 0;
  ```

#### 6. Resulting UI State
- Responsive table listing patients. Each row contains:
  - Patient Avatar with initials.
  - Full Name (`LastName, FirstName M. Suffix`) and Patient Code (`P-XXXXX`).
  - Age (dynamically computed from birthday) and Gender badge.
  - Contact number and email link.
  - Assigned Doctor badge (e.g., `Dr. Sarah Smith`) or amber pill `Unassigned`.
  - Action column with blue button: `[Open Record]`.

#### 7. Validation and Error Behavior
- If `$_SESSION['user']` is missing, `require_roles_page()` redirects to `/login.php?redirect=patient_records_list.php`.
- If user role is not in `['doctor', 'staff', 'admin']`, HTTP 403 Forbidden page is rendered.

#### 8. Permission Requirements (by Role)
- **Admin:** Full access; sees all directory filters and doctor assignment selectors.
- **Staff / Receptionist:** Full access to all patients; assignment filters enabled.
- **Doctor:** Access granted; default view automatically scopes to `my_patients` where `pa.doctor_id = $_SESSION['user']['id']`.

---

### Workflow 2: Search for a Patient & Filter

#### 2. Starting State
- User is on `patient_records_list.php` directory view.
- 10 default patients displayed in table.

#### 2. User Action
- User types search string into `#patientSearchInput` (e.g., "Santos" or "09171234567" or ID "45").
- User toggles assignment status pill: clicks `Unassigned` or `Assigned` or `All`.
- If Admin/Staff: selects specific doctor from dropdown `#filterDoctorSelect`.

#### 3. Frontend Behavior
- Debounced (300ms) event listener on `#patientSearchInput` or form submit triggers table reload.
- Segmented control pills update active state classes (`.btn-filter-active`).
- Table `#patientTableList` displays loading spinner overlay.
- URL updates via `window.history.replaceState` or page reload with query string: `patient_records_list.php?search=Santos&assignment_status=unassigned&doctor_id=`.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php`
- **Method:** `GET`
- **Payload / Query Parameters:**
  ```http
  search=Santos
  assignment_status=unassigned
  doctor_id=
  page=1
  ```

#### 5. Database Mutation
- **Mutations:** None (Read-only execution).
- **Queries Executed:**
  ```sql
  SELECT u.*, pa.doctor_id, d.first_name AS doc_first, d.last_name AS doc_last
  FROM users u
  LEFT JOIN patient_assignments pa ON u.id = pa.patient_id AND pa.is_active = 1
  LEFT JOIN users d ON pa.doctor_id = d.id
  WHERE u.role = 'patient' AND u.is_active = 1
    AND (
      u.first_name LIKE '%Santos%' OR 
      u.last_name LIKE '%Santos%' OR 
      u.phone LIKE '%Santos%' OR 
      u.email LIKE '%Santos%' OR 
      u.id = 'Santos'
    )
    AND pa.doctor_id IS NULL
  ORDER BY u.last_name ASC
  LIMIT 10 OFFSET 0;
  ```

#### 6. Resulting UI State
- Table updates showing only patients matching search criteria without assigned doctor.
- Counter text updates: "Showing 3 matching unassigned patients".
- If no results match: renders `#noPatientsEmptyState` with icon and "No patients found matching your search criteria".

#### 7. Validation and Error Behavior
- Search string is sanitized via `htmlspecialchars()` and parameterized PDO binding.
- SQL wildcards (`%`, `_`) are escaped to prevent pattern injection.
- Invalid page parameter (`page=-1` or `page=abc`) is caught and coerced to integer `1`.

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Can filter across `all`, `assigned`, `unassigned`, and any doctor.
- **Doctor:** Filter options restricted to `my_patients`, `all`, and `unassigned`.

---

### Workflow 3: Select a Patient

#### 1. Starting State
- Search or directory results displayed on `patient_records_list.php`.
- Target patient identified in list (e.g., Patient ID `108`, "Dela Cruz, Juan").

#### 2. User Action
- User clicks on patient row or clicks the blue action button: `<a href="patient_records_list.php?patient_id=108" class="btn-open-record">Open Record</a>`.

#### 3. Frontend Behavior
- Link click triggers browser navigation to `patient_records_list.php?patient_id=108`.
- Browser shows top progress indicator.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108`
- **Method:** `GET`
- **Query Parameter:** `patient_id=108`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  - Validates patient existence: `SELECT * FROM users WHERE id = 108 AND role = 'patient' AND is_active = 1;`
  - Fetches core clinical and financial summary for workspace header initialization.

#### 6. Resulting UI State
- Page transitions from Mode A (Directory View) to Mode B (Patient Workspace).
- URL displays `patient_records_list.php?patient_id=108`.

#### 7. Validation and Error Behavior
- If `patient_id` does not exist or has `role != 'patient'`:
  - Controller sets session flash message: `$_SESSION['flash_error'] = "Patient record not found or inactive."`.
  - Redirects immediately to `patient_records_list.php`.
  - Directory view renders red flash notification banner.

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Can select any active patient.
- **Doctor:** Can select any patient; if patient is assigned to another doctor, a warning banner notes "Viewing patient assigned to Dr. [Name]".

---

### Workflow 4: Open Patient Workspace / Record View

#### 1. Starting State
- Patient `108` selected. System transitions to Workspace view.

#### 2. User Action
- Navigation completes or user directly opens URL: `http://localhost/patient_records_list.php?patient_id=108`.

#### 3. Frontend Behavior
- Workspace template structure renders:
  1. **Breadcrumb Bar**: `Patients / Dela Cruz, Juan (P-00108)` with `[Back to Directory]` button.
  2. **Header Banner (`header_banner.php`)**: Full name, code, avatar initials, birthday, calculated age, phone, email, assigned doctor badge, outstanding balance chip, and live consultation status badge.
  3. **Single-Row Responsive Tab Navigation (`#patientRecordTabs`)**:
     - `Overview` (`#tab-overview`) [Active by default]
     - `Appointments` (`#tab-appointments`)
     - `Package` (`#tab-package`)
     - `Treatment` (`#tab-treatment`)
     - `Billing` (`#tab-billing`)
     - `Timeline` (`#tab-timeline`)
  4. **Active Tab Content Pane (`#content-overview`)**.
  5. **Floating Action Dock (`#ehrFloatingDock`)**: Anchored at bottom right with action buttons: `[Edit Profile]`, `[Assign/Transfer]`, `[Book Appointment]`, `[Add Row]`, `[Save Sheet]`.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108`
- **Method:** `GET`
- **Payload:** None.

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  -- Patient details
  SELECT * FROM users WHERE id = 108;
  -- Active assignment
  SELECT pa.*, u.first_name, u.last_name FROM patient_assignments pa 
  JOIN users u ON pa.doctor_id = u.id WHERE pa.patient_id = 108 AND pa.is_active = 1;
  -- Outstanding treatment balance
  SELECT COALESCE(SUM(balance), 0) AS treatment_balance FROM treatment_plan_items 
  WHERE patient_id = 108 AND is_deleted = 0;
  -- Active package balance
  SELECT COALESCE(SUM(remaining_balance), 0) AS package_balance FROM patient_packages 
  WHERE patient_id = 108 AND status = 'ACTIVE';
  -- Consultation status check
  SELECT * FROM patient_visits WHERE patient_id = 108 AND status = 'IN_SERVICE' LIMIT 1;
  ```

#### 6. Resulting UI State
- Patient Workspace fully loaded.
- Floating Action Dock checks queue status: if not in service, displays standard dock buttons.

#### 7. Validation and Error Behavior
- If database connection fails during component queries, user is presented with a structured alert box and logged out if session drops.

#### 8. Permission Requirements (by Role)
- **Admin / Staff / Doctor:** All authorized roles can open the workspace.

---

### Workflow 5: View Demographics

#### 1. Starting State
- Patient Workspace open for patient `108`.
- Tab `#tab-overview` is selected.

#### 2. User Action
- User views the Overview tab content (or clicks `#tab-overview` if on another tab).

#### 3. Frontend Behavior
- Tab pane `#content-overview` is rendered:
  - **Demographics Card (`#patientDemographicsCard`)**:
    - Full legal name: `Juan Carlos Dela Cruz Jr.`
    - Sex / Gender: `Male`
    - Date of Birth: `May 15, 1990`
    - Computed Age: `34 yrs old`
    - Civil Status: `Married`
    - Occupation: `Software Engineer`
    - Full Home Address: `123 Sampaguita St., Diliman, Quezon City`
  - **Emergency Contact Card**:
    - Contact Name: `Maria Dela Cruz (Spouse)`
    - Emergency Phone: `0918-765-4321`
  - **Family / Household Membership Card**:
    - Lists related household accounts (e.g., Head of Family, Dependent).
  - **Package Summary Card**:
    - Displays active orthodontic or implant package, progress bar, contract value.
  - **Top Financial KPI Metric Cards**:
    - `Total Outstanding`, `Package Remaining`, `Last Visit Date`.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108&tab=overview`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  SELECT hm.household_id, h.household_name, hm.relationship 
  FROM household_members hm
  JOIN households h ON hm.household_id = h.id
  WHERE hm.user_id = 108;
  ```

#### 6. Resulting UI State
- Read-only formatted cards with edit shortcuts. Empty fields display gray placeholder `Not provided`.

#### 7. Validation and Error Behavior
- Birthday computation checks for `null` or invalid dates; falls back to `Age: Unknown` if unparseable.

#### 8. Permission Requirements (by Role)
- **Admin, Staff, Doctor:** All roles can view demographics.

---

### Workflow 6: Edit Patient Information

#### 1. Starting State
- Patient Workspace open on any tab.
- Floating Action Dock or Overview card edit button visible.

#### 2. User Action
- User clicks `[Edit Profile]` button in floating action dock (`#dockBtnEditProfile`) or `#btnEditDemographics`.

#### 3. Frontend Behavior
- Modal `#editPatientProfileModal` opens via Bootstrap modal API (`$('#editPatientProfileModal').modal('show')`).
- Form `#editPatientProfileForm` fields are pre-populated with current database values:
  - `#edit_first_name`: `Juan`
  - `#edit_middle_name`: `Carlos`
  - `#edit_last_name`: `Dela Cruz`
  - `#edit_suffix`: `Jr.`
  - `#edit_gender`: `Male`
  - `#edit_birthday`: `1990-05-15`
  - `#edit_civil_status`: `Married`
  - `#edit_occupation`: `Lead Software Engineer`
  - `#edit_address`: `456 Acacia Ave., New Manila, Quezon City`
- User edits occupation and address.
- User clicks `[Save Profile Changes]` button (`#btnSubmitEditProfile`).

#### 4. Backend Request
- **Endpoint:** `POST /staff_edit_patient.php`
- **Method:** `POST`
- **Payload (`application/x-www-form-urlencoded`):**
  ```http
  patient_id=108
  &first_name=Juan
  &middle_name=Carlos
  &last_name=Dela+Cruz
  &suffix=Jr.
  &gender=Male
  &birthday=1990-05-15
  &civil_status=Married
  &occupation=Lead+Software+Engineer
  &address=456+Acacia+Ave.%2C+New+Manila%2C+Quezon+City
  &csrf_token=9a8b7c6d5e4f...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  UPDATE users 
  SET first_name = 'Juan',
      middle_name = 'Carlos',
      last_name = 'Dela Cruz',
      suffix = 'Jr.',
      gender = 'Male',
      birthday = '1990-05-15',
      civil_status = 'Married',
      occupation = 'Lead Software Engineer',
      address = '456 Acacia Ave., New Manila, Quezon City',
      updated_at = NOW()
  WHERE id = 108 AND role = 'patient';

  INSERT INTO audit_logs (user_id, action, target_table, target_id, details, created_at)
  VALUES ($_SESSION['user']['id'], 'UPDATE_PROFILE', 'users', 108, 'Updated demographics and address', NOW());
  ```

#### 6. Resulting UI State
- Submit button shows spinner: `Saving...`.
- Modal `#editPatientProfileModal` automatically closes.
- Green toast notification appears: `Patient profile updated successfully`.
- Overview demographics card immediately updates DOM with new occupation and address without hard page reload.

#### 7. Validation and Error Behavior
- **Client-Side:** HTML5 required attributes on `first_name`, `last_name`, `birthday`.
- **Server-Side:** If `first_name` or `last_name` is empty:
  - Returns JSON `{ "status": "error", "message": "First name and last name are required." }` with HTTP 422.
  - Modal stays open; error alert `#editProfileErrorBox` displays message.

#### 8. Permission Requirements (by Role)
- **Admin:** Authorized.
- **Staff:** Authorized.
- **Doctor:** Restricted in standard legacy configuration (read-only for core demographic registration).

---

### Workflow 7: Change Contact Information

#### 1. Starting State
- Inside `#editPatientProfileModal` (or `#editContactModal`).
- Current contact: Phone `09171234567`, Email `juan.legacy@example.com`.

#### 2. User Action
- User updates `#edit_phone` to `09189998877`.
- User updates `#edit_email` to `juan.delacruz.new@example.com`.
- User clicks `[Save Profile Changes]`.

#### 3. Frontend Behavior
- Regex pattern validation runs on client:
  - Phone regex: `^(09|\+639)\d{9}$`.
  - Email regex: standard RFC 5322 email pattern.
- Form submits via AJAX to `staff_edit_patient.php`.

#### 4. Backend Request
- **Endpoint:** `POST /staff_edit_patient.php`
- **Method:** `POST`
- **Payload:**
  ```http
  patient_id=108
  &phone=09189998877
  &email=juan.delacruz.new%40example.com
  &csrf_token=9a8b7c6d5e4f...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  UPDATE users 
  SET phone = '09189998877',
      email = 'juan.delacruz.new@example.com',
      updated_at = NOW()
  WHERE id = 108 AND role = 'patient';
  ```

#### 6. Resulting UI State
- Header banner contact chips update:
  - Phone link: `<a href="tel:09189998877">09189998877</a>`.
  - Email link: `<a href="mailto:juan.delacruz.new@example.com">...</a>`.
- Success notification toast displayed.

#### 7. Validation and Error Behavior
- If email is already registered to another user ID:
  - Query: `SELECT id FROM users WHERE email = :email AND id != 108;`
  - Returns JSON `{ "status": "error", "message": "Email address is already in use by another user account." }`.
  - Form highlights `#edit_email` in red with error text.

#### 8. Permission Requirements (by Role)
- **Admin:** Authorized.
- **Staff:** Authorized.
- **Doctor:** Restricted or authorized via administrator delegation.

---

### Workflow 8: Change / Assign / Transfer / Release Assigned Doctor

#### 1. Starting State
- Patient Workspace open.
- Current status: Patient assigned to Dr. Sarah Smith (Doctor ID `5`), OR unassigned.

#### 2. User Action
- **Scenario A (Direct Assignment - Unassigned Patient):** User clicks `[Assign Doctor]` in floating dock -> Modal `#staffAssignModal` opens. Selects Dr. Mark Taylor (ID `8`).
- **Scenario B (Transfer Doctor - Currently Assigned):** User clicks `[Transfer]` in floating dock -> Modal `#staffTransferModal` opens. Selects Dr. Mark Taylor (ID `8`), enters transfer reason: `Schedule conflict, patient requested weekend doctor`.
- **Scenario C (Release Patient):** User clicks `[Release]` -> Modal `#staffReleaseModal` opens. Enters reason: `Treatment completed, patient released to general care`.

#### 3. Frontend Behavior
- Modals show doctor selector, notes textarea, and warning confirmation.
- On submit, button shows loading spinner.

#### 4. Backend Request
- **Endpoint:** `POST /staff_assign_patient.php`
- **Method:** `POST`
- **Payload (Transfer Example):**
  ```http
  patient_id=108
  &action_type=direct_transfer
  &new_doctor_id=8
  &reason=Schedule+conflict%2C+patient+requested+weekend+doctor
  &csrf_token=9a8b7c6d5e4f...
  ```

#### 5. Database Mutation
- **Mutations (Executed inside DB Transaction):**
  ```sql
  -- Deactivate previous assignment
  UPDATE patient_assignments 
  SET is_active = 0, 
      released_at = NOW(), 
      release_reason = 'Transfer to Dr. Mark Taylor: Schedule conflict'
  WHERE patient_id = 108 AND is_active = 1;

  -- Insert new active assignment
  INSERT INTO patient_assignments (patient_id, doctor_id, assigned_by, is_active, assigned_at)
  VALUES (108, 8, $_SESSION['user']['id'], 1, NOW());

  -- Record transfer log
  INSERT INTO patient_transfer_requests (patient_id, previous_doctor_id, requested_doctor_id, requested_by, status, reason, created_at)
  VALUES (108, 5, 8, $_SESSION['user']['id'], 'APPROVED', 'Schedule conflict', NOW());
  ```

#### 6. Resulting UI State
- Header banner assigned doctor badge changes from `Dr. Sarah Smith` to `Dr. Mark Taylor`.
- Floating dock updates available actions.
- Timeline tab records new doctor assignment event.

#### 7. Validation and Error Behavior
- If patient is currently in active consultation (`patient_is_currently_in_service(108)` returns `true`):
  - Operation blocked with error: `Cannot transfer or release a patient currently in an active consultation. Please complete or cancel the consultation first.`
- If `new_doctor_id` is invalid or inactive, returns HTTP 400.

#### 8. Permission Requirements (by Role)
- **Admin:** Direct assignment, transfer, and release authorized without restriction.
- **Staff:** Direct assignment, transfer, and release authorized.
- **Doctor:** Can initiate transfer request; cannot release patient assigned to another doctor without permission.

---

### Workflow 9: View and Manage Appointments

#### 1. Starting State
- Patient Workspace open. User clicks `Appointments` tab (`#tab-appointments`).

#### 2. User Action
- **View:** User scrolls past and upcoming appointments list.
- **Book New:** User clicks `[Book Appointment]` in tab toolbar or floating dock (`#dockBtnAppointment`).
- **Update Status:** User clicks `[Cancel]` or `[Reschedule]` on an upcoming appointment.

#### 3. Frontend Behavior
- Tab pane `#content-appointments` displays appointments cards.
- Clicking `[Book Appointment]` opens the slide-out Appointment Drawer (`#appointmentEditorDrawer`).
- Fields: Doctor selector, Date picker (`#app_date`), Time slot picker (`#app_time`), Service category, Notes.

#### 4. Backend Request
- **Endpoint (Create):** `POST /admin_create_appointment.php`
- **Method:** `POST`
- **Payload:**
  ```http
  patient_id=108
  &doctor_id=8
  &appointment_date=2026-11-28
  &appointment_time=14%3A00%3A00
  &service_id=14
  &notes=Root+Canal+Follow-up
  &status=CONFIRMED
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, service_id, notes, status, created_at)
  VALUES (108, 8, '2026-11-28', '14:00:00', 14, 'Root Canal Follow-up', 'CONFIRMED', NOW());
  ```

#### 6. Resulting UI State
- Drawer slides closed.
- Upcoming appointment card appears in `#content-appointments` with status badge `CONFIRMED`.
- Overview tab next appointment KPI updates.

#### 7. Validation and Error Behavior
- Scheduling conflict validation:
  ```sql
  SELECT id FROM appointments 
  WHERE doctor_id = 8 AND appointment_date = '2026-11-28' AND appointment_time = '14:00:00' 
    AND status IN ('CONFIRMED', 'PENDING');
  ```
- If conflict exists, drawer alerts: `Selected time slot is already booked for Dr. Mark Taylor. Please select another time.`

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Full booking, reschedule, cancellation permissions.
- **Doctor:** Can view schedule and book appointments for their own roster.

---

### Workflow 10: View & Manage Treatment Packages

#### 1. Starting State
- Patient Workspace open. User clicks `Package` tab (`#tab-package`).

#### 2. User Action
- **Scenario A (Avail Package):** User clicks `[Avail Package]` -> Modal `#availPackageModal`. Selects "Orthodontic Braces Package", contract amount `₱50,000.00`, down payment `₱10,000.00`, monthly installment `₱2,500.00`.
- **Scenario B (Record Installment):** User clicks `[Record Payment]` on active package -> Modal `#recordPaymentModal`. Enters `₱2,500.00`, method `GCASH`, ref `#GC-99281`.
- **Scenario C (Complete Package):** When balance reaches ₱0.00, user clicks `[Complete Package]` -> Modal `#completePackageModal`.

#### 3. Frontend Behavior
- Package summary displays visual contract progress:
  - Progress bar: `([Paid Amount] / [Total Contract]) * 100%`.
  - Remaining balance calculation.
  - Payment schedule ledger table.
- Modals dynamically compute remaining contract balance.

#### 4. Backend Request
- **Endpoint (Record Installment):** `POST /api/patient_package.php?action=record_payment`
- **Method:** `POST`
- **Payload:**
  ```http
  patient_package_id=12
  &patient_id=108
  &amount=2500.00
  &payment_method=GCASH
  &reference_number=GC-99281
  &month_covered=Month+3
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  -- Record payment
  INSERT INTO package_payments (patient_package_id, patient_id, amount_paid, payment_method, reference_number, month_covered, payment_date, created_at)
  VALUES (12, 108, 2500.00, 'GCASH', 'GC-99281', 'Month 3', CURDATE(), NOW());

  -- Update package remaining balance
  UPDATE patient_packages 
  SET remaining_balance = remaining_balance - 2500.00,
      status = IF(remaining_balance - 2500.00 <= 0, 'COMPLETED', status),
      updated_at = NOW()
  WHERE id = 12;

  -- Create corresponding invoice record for accounting parity
  INSERT INTO invoices (patient_id, total_amount, paid_amount, balance_amount, status, payment_method, notes, created_at)
  VALUES (108, 2500.00, 2500.00, 0.00, 'PAID', 'GCASH', 'Package Installment - Month 3', NOW());
  ```

#### 6. Resulting UI State
- Package ledger appends new payment row.
- Remaining balance updates immediately in Package tab, Overview card, and Header Banner balance pill.

#### 7. Validation and Error Behavior
- Installment amount cannot exceed `remaining_balance`.
- Negative payment amounts rejected with HTTP 422.
- Cannot avail package if another package of identical active category exists.

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Full management (avail, payment, cancel, complete).
- **Doctor:** View-only access to contract terms, session progress, and remaining treatments.

---

### Workflow 11: Open Digital Index Card / Treatment Ledger

#### 1. Starting State
- Patient Workspace open.

#### 2. User Action
- User clicks `Treatment` tab (`#tab-treatment`).

#### 3. Frontend Behavior
- Tab pane `#content-treatment` displays:
  - The Digital Index Card (`digital_index_card.php`) table container `#dicContainer_108`.
  - Table `#dicTable_108` with sticky headers:
    `Date` | `Tooth No` | `Procedure / Treatment Description` | `Fee (₱)` | `Discount (₱)` | `Total (₱)` | `Paid (₱)` | `Balance (₱)` | `Status` | `Doctor` | `Actions`
  - Sticky bottom footer with live column aggregations: `Total Fee`, `Total Discount`, `Net Total`, `Total Paid`, `Outstanding Balance`.
  - Floating Action Dock switches buttons to DIC context: `[Add Row]`, `[Save Sheet]`, `[Export Ledger PDF]`.

#### 4. Backend Request
- **Endpoint:** Initial render embedded in page, or AJAX refresh: `GET /api/treatment_ledger.php?action=fetch&patient_id=108`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  SELECT tpi.*, s.service_name, u.first_name AS doc_first, u.last_name AS doc_last
  FROM treatment_plan_items tpi
  LEFT JOIN services s ON tpi.service_id = s.id
  LEFT JOIN users u ON tpi.doctor_id = u.id
  WHERE tpi.patient_id = 108 AND tpi.is_deleted = 0
  ORDER BY tpi.created_at DESC, tpi.id DESC;
  ```

#### 6. Resulting UI State
- Spreadsheet-style interactive ledger loaded.
- Status badges colored: `PENDING` (amber), `SCHEDULED` (blue), `IN_PROGRESS` (cyan), `COMPLETED` (green), `LOCKED` (dark gray).

#### 7. Validation and Error Behavior
- If patient has no treatment records, renders empty state with message: `No procedures recorded. Click [Add Row] or [Catalog] to record treatments.`

#### 8. Permission Requirements (by Role)
- **Admin, Doctor, Staff:** All roles can open and inspect the Treatment Ledger.

---

### Workflow 12: Add a Procedure (Catalog & Custom)

#### 1. Starting State
- Treatment Ledger open on `#content-treatment`.

#### 2. User Action
- **Method A (Quick Row):** User clicks `[Add Row]` (`#dockBtnAddRow` or `#dicBtnAddRow`).
- **Method B (Service Catalog Modal):** User clicks `[+ From Catalog]` -> Modal `#addServiceCatalogModal` opens. User selects category "Restorative", chooses "Composite Resin Restoration - 2 Surfaces" (Standard Fee ₱2,500.00), specifies Tooth `16`, clicks `[Add to Ledger]`.

#### 3. Frontend Behavior
- `DigitalIndexCard.addRow()` executes:
  - Generates client-side temporary row ID: `temp_1732104567890`.
  - Appends new `<tr>` to `#dicTable_108 tbody`.
  - Pre-fills date with today's date (`2026-11-20`).
  - Sets inputs: Tooth `#16`, Procedure title, Fee `2500.00`, Discount `0.00`, Net Total `2500.00`, Paid `0.00`, Balance `2500.00`, Status `PENDING`.
  - Doctor dropdown defaults to currently assigned doctor.
  - Recalculates footer totals instantly.
  - Triggers `DigitalIndexCard.setDirty(true)`:
    - Floating dock `[Save]` button activates with pulsating indicator.
    - Window beforeunload handler registers unsaved changes guard.

#### 4. Backend Request
- **Payload:** None immediately (Client-side state maintained until user saves or triggers autosave).

#### 5. Database Mutation
- **Mutations:** Deferred to save step (Workflow 23).

#### 6. Resulting UI State
- New editable row active in table. Cursor placed in tooth number or procedure title input. Unsaved changes banner appears: `You have unsaved changes in the treatment ledger.`

#### 7. Validation and Error Behavior
- Tooth number input validates against FDI two-digit notation (11-48, 51-85) or text descriptors (`Upper`, `Lower`, `Full Mouth`).

#### 8. Permission Requirements (by Role)
- **Admin / Doctor:** Unrestricted addition of procedures.
- **Staff:** Authorized to add procedures based on doctor order or front-desk intake.

---

### Workflow 13: Edit a Procedure

#### 1. Starting State
- Existing or newly added procedure row in Treatment Ledger (e.g., Row ID `84`).
- Procedure is unlocked (`is_locked = 0`).

#### 2. User Action
- User clicks into Fee input cell: changes `2500.00` to `3000.00`.
- User enters Discount: `500.00` (or toggles percent mode: `10%`).
- User updates Procedure text: `Composite Resin Restoration - MOD (Tooth 16)`.

#### 3. Frontend Behavior
- Inputs dispatch `input` and `change` events.
- `DigitalIndexCard.recalcRow(rowElement)` executes:
  ```javascript
  const fee = parseFloat(row.querySelector('.dic-fee-input').value) || 0;
  const discount = parseFloat(row.querySelector('.dic-discount-input').value) || 0;
  const paid = parseFloat(row.querySelector('.dic-paid-input').value) || 0;
  const netTotal = Math.max(0, fee - discount);
  const balance = Math.max(0, netTotal - paid);
  row.querySelector('.dic-total-cell').textContent = formatCurrency(netTotal);
  row.querySelector('.dic-balance-cell').textContent = formatCurrency(balance);
  ```
- Table footer totals update dynamically.
- `DigitalIndexCard.setDirty(true)` is asserted.

#### 4. Backend Request
- Client-side calculation; persisted upon save.

#### 5. Database Mutation
- Deferred to save step (Workflow 23).

#### 6. Resulting UI State
- Net Total cell displays `₱2,500.00`.
- Balance cell displays `₱2,500.00`.
- Row is tagged with CSS class `.dic-row-modified`.

#### 7. Validation and Error Behavior
- Negative numbers are clamped to `0.00`.
- Discount exceeding Fee is clamped to `fee` (preventing negative total).

#### 8. Permission Requirements (by Role)
- **Admin / Doctor:** Full edit permission on unlocked rows.
- **Staff:** Authorized to edit unlocked non-clinical fields (e.g. fees/discounts if cashier role).

---

### Workflow 14: Change Treatment Status (and Locking Behavior)

#### 1. Starting State
- Procedure row ID `84` currently in status `PENDING`.

#### 2. User Action
- User clicks status dropdown selector `.dic-status-select`:
  - Changes status to `IN_PROGRESS`, then to `COMPLETED`.

#### 3. Frontend Behavior
- Status dropdown changes value to `COMPLETED`.
- Badge updates to green: `COMPLETED`.
- If procedure is marked `COMPLETED` and Paid equals Net Total (Balance = 0):
  - Row locking visual indicator triggers: lock icon replaces delete button.
  - Inputs (Fee, Discount, Procedure name) transition to `readonly` or `disabled`.
- Marks ledger dirty for persistence.

#### 4. Backend Request
- **Endpoint (Direct Status API):** `POST /api/treatment_ledger.php?action=update_status`
- **Method:** `POST`
- **Payload:**
  ```http
  item_id=84
  &patient_id=108
  &status=COMPLETED
  &is_locked=1
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  UPDATE treatment_plan_items 
  SET status = 'COMPLETED',
      is_locked = 1,
      completed_at = NOW(),
      updated_at = NOW()
  WHERE id = 84 AND patient_id = 108;
  ```

#### 6. Resulting UI State
- Procedure row is locked. Inputs cannot be edited directly without administrator override.
- Lock tooltip indicates: `Locked: Completed procedure cannot be modified.`

#### 7. Validation and Error Behavior
- **Locking Guard:** Staff role cannot unlock a row once `is_locked = 1`.
- If staff attempts to edit locked row, client blocks interaction and displays warning toast: `Procedure is locked. Contact clinic administrator to make alterations.`

#### 8. Permission Requirements (by Role)
- **Doctor:** Can mark procedures `IN_PROGRESS` or `COMPLETED`.
- **Admin:** Can change any status and toggle unlock override.
- **Staff:** Restricted from modifying locked procedures.

---

### Workflow 15: Enter a Payment

#### 1. Starting State
- Treatment row ID `84` has Net Total `₱2,500.00`, Paid `₱0.00`, Balance `₱2,500.00`.

#### 2. User Action
- **Method A (Direct in Ledger Cell):** User clicks into Paid cell input `.dic-paid-input`, types `2500.00`.
- **Method B (Payment Modal):** User clicks `[Pay]` action button on row -> Modal `#recordTreatmentPaymentModal` opens. Enters amount `₱2,500.00`, selects `Cash`, notes `Full payment upon completion`, clicks `[Confirm Payment]`.

#### 3. Frontend Behavior
- Cell Input: `recalcRow()` updates Balance to `₱0.00`. Status automatically switches or prompts `PAID`.
- Payment Modal: Submits payment record via AJAX.

#### 4. Backend Request
- **Endpoint:** `POST /api/treatment_ledger.php?action=record_payment`
- **Method:** `POST`
- **Payload:**
  ```http
  patient_id=108
  &treatment_plan_item_id=84
  &amount=2500.00
  &payment_method=CASH
  &reference_number=
  &notes=Full+payment+upon+completion
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations (Inside DB Transaction):**
  ```sql
  -- Update treatment plan item payment
  UPDATE treatment_plan_items 
  SET paid = paid + 2500.00,
      balance = total - (paid + 2500.00),
      status = IF(total - (paid + 2500.00) <= 0, 'COMPLETED', status),
      updated_at = NOW()
  WHERE id = 84;

  -- Create Official Invoice
  INSERT INTO invoices (patient_id, total_amount, paid_amount, balance_amount, status, payment_method, cashier_id, created_at)
  VALUES (108, 2500.00, 2500.00, 0.00, 'PAID', 'CASH', $_SESSION['user']['id'], NOW());

  SET @invoice_id = LAST_INSERT_ID();

  -- Link Invoice Item
  INSERT INTO invoice_items (invoice_id, treatment_plan_item_id, description, amount)
  VALUES (@invoice_id, 84, 'Composite Resin Restoration - MOD (Tooth 16)', 2500.00);
  ```

#### 6. Resulting UI State
- Balance cell drops to `₱0.00`.
- Invoice generated and accessible under Billing tab.
- Top header banner balance chip decreases by `₱2,500.00`.
- Modal prompts: `[View / Print Official Receipt]`.

#### 7. Validation and Error Behavior
- Payment amount cannot be negative.
- Payment amount cannot exceed outstanding balance for that procedure (prevents negative balance).
- If payment exceeds balance, frontend clamps to balance and shows warning badge.

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Cashier authorization to accept and enter payments.
- **Doctor:** View payment status; can enter payment only if configured with cashier privileges.

---

### Workflow 16: Review Outstanding Balances

#### 1. Starting State
- Patient Workspace open. Multiple treatments and/or packages exist with varying payment states.

#### 2. User Action
- User inspects financial balances across the workspace:
  - Header Banner balance chip.
  - Overview tab financial KPI summary cards.
  - Treatment Ledger footer totals.
  - Billing tab invoice summary.

#### 3. Frontend Behavior
- Real-time client aggregation synchronizes with backend calculation:
  - `Treatment Balance`: `SUM(treatment_plan_items.balance)`
  - `Package Balance`: `SUM(patient_packages.remaining_balance)`
  - `Total Outstanding`: `Treatment Balance + Package Balance`
- If Total Outstanding > 0: styled with amber/red warning badges (`.badge-balance-due`).
- If Total Outstanding == 0: styled with green success badge: `Paid in Full` (`.badge-paid-in-full`).

#### 4. Backend Request
- **Endpoint:** `GET /api/treatment_ledger.php?action=get_financial_summary&patient_id=108`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  SELECT 
    COALESCE((SELECT SUM(balance) FROM treatment_plan_items WHERE patient_id = 108 AND is_deleted = 0), 0) AS treatment_outstanding,
    COALESCE((SELECT SUM(remaining_balance) FROM patient_packages WHERE patient_id = 108 AND status = 'ACTIVE'), 0) AS package_outstanding;
  ```

#### 6. Resulting UI State
- Header Banner displays `₱ Outstanding: 0.00` (or current balance).
- All workspace tabs present consistent balance figures.

#### 7. Validation and Error Behavior
- Server-side `bcadd()` or `round($val, 2)` prevents floating point arithmetic display discrepancies (e.g., `₱0.0000001`).

#### 8. Permission Requirements (by Role)
- **Admin, Staff, Doctor:** All roles can review financial balances.

---

### Workflow 17: Review Invoices

#### 1. Starting State
- Patient Workspace open.

#### 2. User Action
- User clicks `Billing` tab (`#tab-billing`).

#### 3. Frontend Behavior
- Tab pane `#content-billing` renders:
  - Invoices summary table `#invoicesTableList`.
  - Filter bar: `All Invoices`, `Paid`, `Unpaid / Partial`.
  - Columns: `Invoice #`, `Date & Time`, `Description / Items`, `Amount (₱)`, `Paid (₱)`, `Balance (₱)`, `Payment Method`, `Status`, `Actions`.
  - Package payment transactions are deduplicated from treatment invoices to avoid double-counting.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108&tab=billing`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  SELECT i.*, u.first_name AS cashier_first, u.last_name AS cashier_last,
         GROUP_CONCAT(ii.description SEPARATOR '; ') AS items_summary
  FROM invoices i
  LEFT JOIN invoice_items ii ON i.id = ii.invoice_id
  LEFT JOIN users u ON i.cashier_id = u.id
  WHERE i.patient_id = 108 AND i.is_deleted = 0
  GROUP BY i.id
  ORDER BY i.created_at DESC;
  ```

#### 6. Resulting UI State
- Clean, itemized list of invoices.
- Status badges: `PAID` (green), `PARTIAL` (amber), `UNPAID` (red).
- Each invoice row features action buttons: `[View Receipt]`, `[Print Thermal]`, `[Send Email]`.

#### 7. Validation and Error Behavior
- Deduplication logic ensures standalone package payments recorded via `package_payments` and standard procedure invoices do not duplicate totals in billing overview.

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Full review and invoice management.
- **Doctor:** Read-only access to invoice history.

---

### Workflow 18: Generate and View Receipts

#### 1. Starting State
- In Billing tab `#content-billing`, invoice `#INV-00108-01` displayed.

#### 2. User Action
- User clicks `[View Receipt]` or `[Print]` button on invoice row.

#### 3. Frontend Behavior
- Modal `#officialReceiptModal` opens.
- Renders Official Receipt template (`receipt_modal.php`):
  - Clinic branding logo and header.
  - BIR registered TIN / Business Name.
  - Official Receipt Number: `OR-2026-00084`.
  - Date & Time: `November 20, 2026 15:30`.
  - Patient Name & ID: `Dela Cruz, Juan (P-00108)`.
  - Attending Doctor: `Dr. Mark Taylor`.
  - Itemized table with descriptions, quantities, and amounts.
  - Subtotal, Discounts, Net Total (`₱2,500.00`), Amount Paid (`₱2,500.00`), Change (`₱0.00`).
  - Cashier name and signature line.
- Action Buttons in Modal Header:
  - `[Print 80mm Thermal Receipt]` (`#btnPrintThermalReceipt`)
  - `[Print Standard A4 / Letter]` (`#btnPrintStandardReceipt`)
  - `[Send via Email]` (`#btnSendReceiptEmail`)

#### 4. Backend Request
- **Fetch Details:** `GET /get_receipt_details.php?invoice_id=84`
- **Email Action:** `POST /send_receipt_email.php`
  - Payload: `invoice_id=84&email=juan.delacruz.new@example.com&csrf_token=...`

#### 5. Database Mutation
- **Mutations (Email Log):**
  ```sql
  UPDATE invoices SET receipt_emailed_at = NOW() WHERE id = 84;
  INSERT INTO email_notification_logs (recipient_email, subject, template, status, sent_at)
  VALUES ('juan.delacruz.new@example.com', 'Official Receipt - DENTRA Clinic', 'receipt_template', 'SENT', NOW());
  ```

#### 6. Resulting UI State
- Thermal Print: Invokes `window.printDccThermalReceipt()` triggering browser print preview formatted for 80mm roll paper (`@page { size: 80mm auto; margin: 0; }`).
- Email Send: Toast notification confirms: `Receipt sent to juan.delacruz.new@example.com`.

#### 7. Validation and Error Behavior
- Validates recipient email address before dispatch.
- If SMTP server fails, displays clear toast without terminating page flow: `Failed to send email receipt. Please verify SMTP settings.`

#### 8. Permission Requirements (by Role)
- **Admin / Staff:** Full receipt generation, printing, and email dispatch.
- **Doctor:** Can view and print receipts for their patients.

---

### Workflow 19: Open & Manage Patient Documents

#### 1. Starting State
- Patient Workspace open, Treatment tab or Clinical Attachments gallery active.

#### 2. User Action
- **View:** User clicks on an attachment thumbnail (e.g., Periapical X-Ray Tooth 16).
- **Upload:** User clicks `[Upload Attachment]` button -> File selector opens. Selects `xray_tooth16.jpg`, chooses type `X-Ray / Imaging`, enters description `Pre-op periapical x-ray tooth 16`, clicks `[Upload File]`.

#### 3. Frontend Behavior
- **Viewer:** Lightbox modal `#cwLightboxModal` opens with dark backdrop.
  - Displays high-resolution image preview.
  - Controls: Zoom In (`#btnZoomIn`), Zoom Out (`#btnZoomOut`), Rotate 90° (`#btnRotateLightbox`), Download (`#btnDownloadDoc`).
- **Upload:** File input checks size (<10MB) and MIME type. Progress bar indicates upload progress.

#### 4. Backend Request
- **Endpoint:** `POST /ajax_patient_clinical_intake.php`
- **Method:** `POST` (multipart/form-data)
- **Payload:**
  ```http
  action=upload_attachment
  &patient_id=108
  &attachment_type=xray
  &description=Pre-op+periapical+x-ray+tooth+16
  &file=[Binary JPEG Stream]
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  INSERT INTO visit_attachments (
    patient_id, file_path, file_name, file_type, file_size, description, uploaded_by, created_at
  ) VALUES (
    108, 
    'uploads/attachments/108_xray_tooth16_a7f9.jpg', 
    'xray_tooth16.jpg', 
    'image/jpeg', 
    2048576, 
    'Pre-op periapical x-ray tooth 16', 
    $_SESSION['user']['id'], 
    NOW()
  );
  ```

#### 6. Resulting UI State
- Lightbox opens cleanly with rotation controls functioning.
- Newly uploaded file appears instantly in the attachments gallery grid. Attachment counter increments.

#### 7. Validation and Error Behavior
- Rejects dangerous file extensions (`.php`, `.phtml`, `.exe`, `.sh`). Allowed: `.jpg`, `.jpeg`, `.png`, `.pdf`.
- Enforces 10MB maximum file size limit with client and server rejection.

#### 8. Permission Requirements (by Role)
- **Doctor:** Full access to view, upload, and manage clinical attachments.
- **Admin / Staff:** Can view attachments and upload administrative/intake documents.

---

### Workflow 20: Add and Edit Clinical Notes where Authorized

#### 1. Starting State
- Patient Workspace open on `#content-treatment`, or Doctor Command Center (DCC) consultation view open.
- User is logged in as Doctor (or Admin).

#### 2. User Action
- Doctor navigates to SOAP Notes card (`soap_notes.php`).
- Doctor clicks into textarea `#dccSoapTextarea`.
- Doctor clicks quick chip templates: `[+ Complaint]`, `[+ Findings]`, `[+ Assessment]`, `[+ Plan]`.
- Doctor enters clinical narrative:
  ```
  SUBJECTIVE: Patient complains of moderate sensitivity on upper right molar when drinking cold liquids.
  OBJECTIVE: Tooth 16 exhibits defective amalgam restoration with recurrent marginal caries. No periapical tenderness.
  ASSESSMENT: Recurrent dental caries, Tooth 16.
  PLAN: Composite resin restoration under local anesthesia. Follow up in 6 months.
  ```

#### 3. Frontend Behavior
- Textarea automatically inserts structured SOAP headings.
- Debounced (800ms) autosave triggers on keyup/input:
  - Indicator text shows: `Saving...` (with yellow dot).
  - Switches to: `All changes saved at 15:42` (with green check).
- Clicking `[Notes History]` opens modal `#clinicalNotesHistoryModal` displaying past visit consultation notes chronologically.

#### 4. Backend Request
- **Endpoint:** `POST /ajax_patient_clinical_intake.php` or `POST /api/v1/doctor_command_center.php?action=save_soap`
- **Method:** `POST`
- **Payload:**
  ```http
  patient_id=108
  &soap_notes=SUBJECTIVE%3A+Patient+complains...
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  UPDATE patient_visits 
  SET soap_notes = 'SUBJECTIVE: Patient complains...',
      updated_at = NOW()
  WHERE patient_id = 108 AND status = 'IN_SERVICE';
  -- Or updates active visit record
  ```

#### 6. Resulting UI State
- Autosave status indicator turns green.
- Notes are persistently stored. Notes history log records authoring doctor and timestamp.

#### 7. Validation and Error Behavior
- **Role Guard:** If Staff user attempts to submit SOAP notes, backend rejects with HTTP 403: `{ "status": "error", "message": "Unauthorized. Only licensed medical/dental personnel can author clinical SOAP notes." }`.
- On Staff UI, the SOAP textarea is rendered `readonly` or hidden.

#### 8. Permission Requirements (by Role)
- **Doctor:** Full authoring and editing permissions.
- **Admin:** Full administrative override.
- **Staff:** Read-only access or restricted.

---

### Workflow 21: Review Timeline and Activity

#### 1. Starting State
- Patient Workspace open.

#### 2. User Action
- User clicks `Timeline` tab (`#tab-timeline`), OR clicks `[Activity Feed]` button.

#### 3. Frontend Behavior
- Tab pane `#content-timeline` loads vertical chronological stream.
- Event icons coded by type:
  - Blue Calendar: Appointment scheduled / completed.
  - Green Stethoscope: Clinical visit / SOAP note authored.
  - Cyan Tooth: Procedure added or updated in Treatment Ledger.
  - Emerald Currency: Payment received / Invoice issued.
  - Purple Box: Package availed / installment logged.
  - Amber User: Doctor assigned / transferred / released.
- Relative timestamps displayed ("10 minutes ago", "Yesterday at 2:30 PM", "Nov 12, 2026").

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108&tab=timeline`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.
- **Queries Executed:**
  ```sql
  -- Unified chronological activity query using UNION ALL
  SELECT 'APPOINTMENT' AS event_type, created_at, notes AS description, 'system' AS author FROM appointments WHERE patient_id = 108
  UNION ALL
  SELECT 'TREATMENT' AS event_type, created_at, procedure_name AS description, 'doctor' AS author FROM treatment_plan_items WHERE patient_id = 108
  UNION ALL
  SELECT 'PAYMENT' AS event_type, created_at, CONCAT('Payment: ₱', amount_paid, ' via ', payment_method) AS description, 'cashier' AS author FROM package_payments WHERE patient_id = 108
  UNION ALL
  SELECT 'ASSIGNMENT' AS event_type, assigned_at AS created_at, CONCAT('Assigned to doctor ID ', doctor_id) AS description, 'staff' AS author FROM patient_assignments WHERE patient_id = 108
  ORDER BY created_at DESC
  LIMIT 50;
  ```

#### 6. Resulting UI State
- Rich, scrollable audit feed displaying full lifecycle of the patient's interactions with the clinic.

#### 7. Validation and Error Behavior
- Handles empty activity logs gracefully with placeholder: `No activity recorded yet for this patient.`

#### 8. Permission Requirements (by Role)
- **Admin, Staff, Doctor:** All authorized roles can review the timeline.

---

### Workflow 22: Review & Edit Medical and Allergy Alerts

#### 1. Starting State
- Patient Workspace open.
- Header Banner displays alert chip: `⚠️ Medical Alerts: Penicillin Allergy, Hypertension`.

#### 2. User Action
- User clicks alert badge in Header Banner, or clicks `[Edit Alerts]` in Overview tab -> Modal `#medicalAlertsModal` opens.
- User checks allergy checkboxes: `Penicillin`, `Latex`.
- User adds medical condition: `Type 2 Diabetes Mellitus (Controlled)`.
- User enters current medications: `Metformin 500mg BID`.
- User clicks `[Save Alerts]`.

#### 3. Frontend Behavior
- Modal `#medicalAlertsModal` validates fields.
- Submits form via AJAX to update patient medical profile.

#### 4. Backend Request
- **Endpoint:** `POST /ajax_patient_clinical_intake.php`
- **Method:** `POST`
- **Payload:**
  ```http
  action=save_medical_alerts
  &patient_id=108
  &allergies=Penicillin%2C+Latex
  &medical_conditions=Type+2+Diabetes+Mellitus+%28Controlled%29%2C+Hypertension
  &medications=Metformin+500mg+BID
  &csrf_token=...
  ```

#### 5. Database Mutation
- **Mutations:**
  ```sql
  UPDATE users 
  SET medical_alerts = 'Penicillin, Latex',
      medical_history = 'Type 2 Diabetes Mellitus (Controlled), Hypertension; Meds: Metformin 500mg BID',
      updated_at = NOW()
  WHERE id = 108;
  ```

#### 6. Resulting UI State
- Modal closes.
- Header Banner alert banner turns high-visibility red with pulsating icon: `⚠️ Medical Alert: Penicillin, Latex | Hypertension, Diabetes`.
- In Doctor Command Center (DCC), opening this patient triggers high-priority alert modal/banner before procedure execution.

#### 7. Validation and Error Behavior
- Strips any HTML tags from user inputs (`strip_tags()`) to prevent stored cross-site scripting (XSS).

#### 8. Permission Requirements (by Role)
- **Doctor:** Full authoring and modification.
- **Admin / Staff:** Can update medical intake alerts during patient registration.

---

### Workflow 23: Save Changes

#### 1. Starting State
- User has performed modifications in Treatment Ledger (added procedures, edited fees, discounts, or row statuses).
- `DigitalIndexCard.isDirty === true`.
- Floating dock button `#dockBtnSave` is active and pulsating.

#### 2. User Action
- User clicks `[Save Sheet]` in the DIC sticky toolbar, OR clicks `[Save]` in the Floating Action Dock (`#dockBtnSave`).

#### 3. Frontend Behavior
- Save button transitions to loading state:
  - Text: `Saving Sheet...`
  - Disabled with spinner icon.
- `DigitalIndexCard.saveSheet(wrapperId, patientId)` serializes all rows from `#dicTable_108 tbody tr`:
  ```javascript
  const rows = [];
  document.querySelectorAll('#dicTable_108 tbody tr').forEach(tr => {
    rows.push({
      id: tr.dataset.id, // contains temp_... or real ID
      tooth_number: tr.querySelector('.dic-tooth-input').value,
      procedure_name: tr.querySelector('.dic-procedure-input').value,
      fee: parseFloat(tr.querySelector('.dic-fee-input').value) || 0,
      discount: parseFloat(tr.querySelector('.dic-discount-input').value) || 0,
      total: parseFloat(tr.querySelector('.dic-total-cell').textContent.replace(/[^0-9.-]+/g, "")) || 0,
      paid: parseFloat(tr.querySelector('.dic-paid-input').value) || 0,
      balance: parseFloat(tr.querySelector('.dic-balance-cell').textContent.replace(/[^0-9.-]+/g, "")) || 0,
      status: tr.querySelector('.dic-status-select').value,
      doctor_id: tr.querySelector('.dic-doctor-select').value
    });
  });
  ```
- Dispatches AJAX request to backend.

#### 4. Backend Request
- **Endpoint:** `POST /api/treatment_ledger.php?action=save_sheet`
- **Method:** `POST`
- **Payload (`application/json` or URL-encoded JSON):**
  ```json
  {
    "patient_id": 108,
    "csrf_token": "9a8b7c6d5e4f...",
    "rows": [
      {
        "id": "84",
        "tooth_number": "16",
        "procedure_name": "Composite Resin Restoration - MOD (Tooth 16)",
        "fee": 2500.00,
        "discount": 0.00,
        "total": 2500.00,
        "paid": 2500.00,
        "balance": 0.00,
        "status": "COMPLETED",
        "doctor_id": 8
      },
      {
        "id": "temp_1732104567890",
        "tooth_number": "17",
        "procedure_name": "Pit and Fissure Sealant",
        "fee": 800.00,
        "discount": 0.00,
        "total": 800.00,
        "paid": 0.00,
        "balance": 800.00,
        "status": "PENDING",
        "doctor_id": 8
      }
    ]
  }
  ```

#### 5. Database Mutation
- **Mutations (Executed inside DB Transaction):**
  ```sql
  START TRANSACTION;

  -- Update existing row
  UPDATE treatment_plan_items 
  SET tooth_number = '16',
      procedure_name = 'Composite Resin Restoration - MOD (Tooth 16)',
      fee = 2500.00,
      discount = 0.00,
      total = 2500.00,
      paid = 2500.00,
      balance = 0.00,
      status = 'COMPLETED',
      doctor_id = 8,
      updated_at = NOW()
  WHERE id = 84 AND patient_id = 108;

  -- Insert new row (replacing temp_1732104567890)
  INSERT INTO treatment_plan_items (
    patient_id, doctor_id, tooth_number, procedure_name, fee, discount, total, paid, balance, status, created_at
  ) VALUES (
    108, 8, '17', 'Pit and Fissure Sealant', 800.00, 0.00, 800.00, 0.00, 800.00, 'PENDING', NOW()
  );

  COMMIT;
  ```

#### 6. Resulting UI State
- Backend returns JSON `{ "status": "success", "message": "Treatment sheet saved successfully", "id_mappings": { "temp_1732104567890": 85 } }`.
- Frontend replaces `data-id="temp_1732104567890"` with permanent ID `data-id="85"`.
- `DigitalIndexCard.setDirty(false)` clears dirty flag and removes unsaved changes warning.
- Save button displays green checkmark: `Saved`.
- Toast notification appears: `Treatment ledger saved successfully.`

#### 7. Validation and Error Behavior
- If database transaction fails (e.g., deadlock, database connection drop), transaction rolls back (`ROLLBACK;`).
- Backend returns HTTP 500 with JSON error message.
- Frontend retains dirty state, re-enables Save button, and displays red error banner: `Failed to save changes. Your data is preserved locally. Please check your network and retry.`

#### 8. Permission Requirements (by Role)
- **Admin / Doctor / Staff:** Authorized according to their ledger editing permissions.

---

### Workflow 24: Reopen the Patient Workspace

#### 1. Starting State
- User navigates away from Patient Workspace (e.g., visits Clinic Calendar, DCC, or closes browser tab).

#### 2. User Action
- User navigates back to the patient:
  - Clicks a direct bookmark: `http://localhost/patient_records_list.php?patient_id=108&tab=treatment`.
  - OR searches patient "Dela Cruz" in directory and clicks `[Open Record]`.

#### 3. Frontend Behavior
- Page controller parses URL search params:
  ```javascript
  const urlParams = new URLSearchParams(window.location.search);
  const activeTab = urlParams.get('tab') || 'overview';
  ```
- Automatically activates `#tab-treatment` and shows `#content-treatment` pane without defaulting to Overview.
- Header Banner, Floating Action Dock, and Digital Index Card initialize cleanly.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108&tab=treatment`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None.

#### 6. Resulting UI State
- Treatment tab reopens immediately with exact state restored.
- Tab URL state is preserved in browser history via `history.replaceState`.

#### 7. Validation and Error Behavior
- If invalid tab parameter is provided (e.g., `tab=invalid_tab_name`), script falls back gracefully to `overview`.

#### 8. Permission Requirements (by Role)
- **Admin, Staff, Doctor:** All authorized roles.

---

### Workflow 25: Verify Persisted Changes

#### 1. Starting State
- Patient Workspace reopened after saving modifications in previous steps.

#### 2. User Action
- User inspects the workspace to verify persistence of all edited fields:
  1. Overview: checks occupation (`Lead Software Engineer`), address, and contact numbers.
  2. Treatment Ledger: checks Row `84` (`COMPLETED`, Paid ₱2,500.00, Balance ₱0.00) and Row `85` (`Pit and Fissure Sealant`, Tooth 17, Balance ₱800.00).
  3. Header Banner: verifies outstanding balance equals exactly ₱800.00.
  4. Billing Tab: verifies invoice exists for ₱2,500.00.

#### 3. Frontend Behavior
- Evaluates freshly rendered DOM values against database response.
- Background SSE listener (`sse_server.php`) or queue refresh detects no desynchronization.

#### 4. Backend Request
- **Endpoint:** `GET /patient_records_list.php?patient_id=108&tab=treatment`
- **Method:** `GET`

#### 5. Database Mutation
- **Mutations:** None (Verification reads).

#### 6. Resulting UI State
- All saved data points are completely and accurately rendered from the database without any client cache stale values.
- Row `85` displays permanent database ID `85` in table attributes.

#### 7. Validation and Error Behavior
- If any data discrepancies occur (e.g. browser cache collision), hard reload (`Ctrl+F5`) retrieves the canonical database record.

#### 8. Permission Requirements (by Role)
- **Admin, Staff, Doctor:** Verification view available to all roles.

---

### Workflow 26: Verify that DCC Sees the Same Updated Information (and Vice Versa)

#### 1. Starting State
- Procedures, payments, and medical alerts updated in Patient Records Workspace for Patient `108`.
- Assigned Doctor Dr. Mark Taylor logs into Doctor Command Center (`doctor_command_center.php`).

#### 2. User Action
- **Step 1 (DCC Reads Patient Records):** Dr. Taylor opens DCC. Patient `108` is called into consultation from queue or patient roster.
- **Step 2 (DCC Modifies Data):** In DCC, Dr. Taylor completes consultation:
  - Authors SOAP note: `Restoration completed uneventfully.`
  - Adds procedure: `Bitewing X-Ray (Right)` (Fee: ₱500.00).
  - Clicks `[Complete Visit]` (`#btnCompleteVisit`).
- **Step 3 (Patient Records Reads DCC):** Receptionist/Staff re-checks Patient Records Workspace for Patient `108`.

#### 3. Frontend Behavior
- **In DCC:**
  - DCC displays identical Medical Alert badge (`Penicillin, Latex | Hypertension, Diabetes`).
  - Treatment history reflects all procedures entered in Patient Records.
- **Queue-Aware Dock Interlock (`patient_is_currently_in_service`):**
  - While Dr. Taylor has Patient `108` open in DCC, the floating dock in Patient Records displays:
    `<div class="badge badge-warning">In Consultation (DCC)</div>`
  - Staff checkout button is disabled to prevent concurrent billing collision.
- **When Doctor Clicks Complete Visit in DCC:**
  - DCC sends completion request.
  - In Patient Records, when staff refreshes or receives SSE push, the consultation status chip reverts to normal, and the new procedure and SOAP note appear immediately.

#### 4. Backend Request
- **DCC Complete Visit:** `POST /doctor_complete_visit.php`
  - Payload:
    ```http
    patient_id=108
    &visit_id=92
    &soap_notes=Restoration+completed+uneventfully.
    &completed_procedures=[84,85]
    &new_procedures=[{"tooth":"16","procedure_name":"Bitewing+X-Ray","fee":500}]
    &csrf_token=...
    ```
- **Patient Records Refresh:** `GET /patient_records_list.php?patient_id=108`

#### 5. Database Mutation
- **Mutations (Executed by DCC in Shared Tables):**
  ```sql
  -- Update Visit status
  UPDATE patient_visits 
  SET status = 'COMPLETED',
      completed_at = NOW(),
      soap_notes = 'Restoration completed uneventfully.'
  WHERE id = 92 AND patient_id = 108;

  -- Insert procedure created in DCC into treatment_plan_items
  INSERT INTO treatment_plan_items (patient_id, doctor_id, tooth_number, procedure_name, fee, total, balance, status, is_locked, created_at)
  VALUES (108, 8, '16', 'Bitewing X-Ray', 500.00, 500.00, 500.00, 'COMPLETED', 1, NOW());

  -- Update queue ticket status
  UPDATE queue_tickets SET status = 'SERVED', served_at = NOW() WHERE patient_id = 108 AND status = 'CALLING';
  ```

#### 6. Resulting UI State
- **Bidirectional Parity Achieved:**
  - Both DCC and Patient Records share the identical database source of truth (`treatment_plan_items`, `users`, `patient_visits`, `invoices`, `queue_tickets`).
  - The newly added `Bitewing X-Ray` procedure appears in Patient Records Treatment Ledger and Billing tab immediately.
  - The SOAP note authored in DCC appears in Patient Records notes history.
  - No data desynchronization or orphaned records exist between the workspaces.

#### 7. Validation and Error Behavior
- **Concurrency Collision Guard:**
  - If staff attempts to checkout or release patient while `patient_is_currently_in_service(108)` is active, system returns error:
    `Patient is currently in consultation with Dr. Mark Taylor. Please coordinate with the attending doctor before closing the record.`

#### 8. Permission Requirements (by Role)
- **Doctor:** Operates in Doctor Command Center (`doctor_command_center.php`).
- **Staff / Receptionist:** Operates in Patient Records Workspace (`patient_records_list.php`).
- **Admin:** Can oversee and intervene in both workspaces simultaneously.

---

## Comprehensive Database Mutation & Schema Reference

| Table Name | Primary Key | Foreign Keys | Key Columns Mutated by Patient Records Workflows |
| :--- | :--- | :--- | :--- |
| `users` | `id` | None | `first_name`, `middle_name`, `last_name`, `suffix`, `phone`, `email`, `birthday`, `gender`, `civil_status`, `occupation`, `address`, `medical_alerts`, `medical_history`, `updated_at` |
| `patient_assignments` | `id` | `patient_id` -> `users.id`<br>`doctor_id` -> `users.id` | `is_active`, `assigned_at`, `released_at`, `release_reason`, `assigned_by` |
| `treatment_plan_items` | `id` | `patient_id` -> `users.id`<br>`doctor_id` -> `users.id`<br>`service_id` -> `services.id` | `tooth_number`, `procedure_name`, `fee`, `discount`, `total`, `paid`, `balance`, `status`, `is_locked`, `completed_at`, `is_deleted`, `updated_at` |
| `patient_packages` | `id` | `patient_id` -> `users.id`<br>`package_id` -> `clinic_packages.id` | `total_price`, `remaining_balance`, `status`, `start_date`, `end_date`, `updated_at` |
| `package_payments` | `id` | `patient_package_id` -> `patient_packages.id`<br>`patient_id` -> `users.id` | `amount_paid`, `payment_method`, `reference_number`, `month_covered`, `payment_date`, `created_at` |
| `invoices` | `id` | `patient_id` -> `users.id`<br>`cashier_id` -> `users.id` | `total_amount`, `paid_amount`, `balance_amount`, `status`, `payment_method`, `receipt_emailed_at`, `created_at` |
| `invoice_items` | `id` | `invoice_id` -> `invoices.id`<br>`treatment_plan_item_id` -> `treatment_plan_items.id` | `description`, `amount` |
| `appointments` | `id` | `patient_id` -> `users.id`<br>`doctor_id` -> `users.id` | `appointment_date`, `appointment_time`, `service_id`, `notes`, `status`, `cancellation_reason`, `updated_at` |
| `patient_visits` | `id` | `patient_id` -> `users.id`<br>`doctor_id` -> `users.id` | `status`, `soap_notes`, `completed_at`, `updated_at` |
| `visit_attachments` | `id` | `patient_id` -> `users.id`<br>`visit_id` -> `patient_visits.id` | `file_path`, `file_name`, `file_type`, `file_size`, `description`, `uploaded_by`, `created_at` |
| `patient_release_logs` | `id` | `patient_id` -> `users.id`<br>`doctor_id` -> `users.id` | `released_by`, `reason`, `created_at` |
| `patient_transfer_requests` | `id` | `patient_id` -> `users.id`<br>`previous_doctor_id` -> `users.id`<br>`requested_doctor_id` -> `users.id` | `status`, `reason`, `requested_by`, `created_at` |

---

## Role-Based Permission Matrix

| Workflow Area | Administrator | Staff / Receptionist | Doctor |
| :--- | :---: | :---: | :---: |
| **Directory Search & Filter** | Full (All / Assigned / Unassigned / Doctor) | Full (All / Assigned / Unassigned / Doctor) | Scoped (Default: My Patients; can toggle All/Unassigned) |
| **Open Patient Workspace** | Full Access | Full Access | Full Access |
| **Edit Demographics / Contact** | Full Access | Full Access | Read-Only (Core demographics) |
| **Assign / Transfer / Release Doctor** | Direct Execution | Direct Execution | Request Transfer / Release Assigned Only |
| **Schedule / Manage Appointments** | Full Access | Full Access | View & Book for Own Schedule |
| **Avail / Manage Packages** | Full Access | Full Access | View Only (Sessions & Progress) |
| **Treatment Ledger View** | Full Access | Full Access | Full Access |
| **Add / Edit Procedures** | Full Access | Full (per doctor order / intake) | Full Access |
| **Status & Procedure Locking** | Can Lock & Unlock | Can update status; Cannot unlock locked | Can update status to Completed & Lock |
| **Enter Payments & Billing** | Full Access (Cashier) | Full Access (Cashier) | View Only (unless designated cashier) |
| **Generate Receipts (Print/Email)** | Full Access | Full Access | View & Print Receipts |
| **Manage Attachments / Documents** | Full Access | Upload & View Documents | Full Access (X-Rays, Lab Photos, Lightbox) |
| **SOAP Notes Authoring** | Override Access | View Only / Hidden | Full Authoring & Editing Access |
| **Medical & Allergy Alerts** | Full Access | Intake Registration | Full Clinical Editing Access |
| **Doctor Command Center Parity** | Oversee All | Coordinate Queue / Locked Dock | Full Consultation Workflow in DCC |

---

## Quality Control Sign-Off Criteria for DENTRA V2 Parity

To satisfy the **Definition of Done (DoD)** and achieve 100% legacy parity in DENTRA V2:
1. **Zero Data Loss**: Every field present in legacy `users`, `treatment_plan_items`, `patient_packages`, `invoices`, and `patient_assignments` must map cleanly without loss of historical entries.
2. **Dynamic Spreadsheet Parity**: The Treatment Ledger in DENTRA V2 must support client-side live row calculations (`Fee - Discount = Net Total`, `Net Total - Paid = Balance`), auto-aggregation of summary totals, dirty-tracking with unsaved changes guards, and transaction-safe backend batch saving.
3. **Queue-Aware Dock Protection**: The floating action dock must respect real-time consultation states to prevent concurrent modification collisions between DCC and front-desk staff.
4. **Deduplicated Billing**: Invoices and standalone package payments must never double-count balances in patient billing statements.
5. **Role-Enforced Permissions**: Front-desk staff must never have authorization to edit doctor clinical SOAP notes, while doctors must always have streamlined one-click access between DCC and the full Patient Records Workspace.
