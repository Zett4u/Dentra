# S1-UI-LEGACY-V1-MIRROR — SCOPE

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Feature Branch:** `feature/legacy-v1-exact-ui-mirror`  
**Base Commit:** `4e882cc` (`feature/s1-06-2-patient-directory`)  
**Authority:** Master UI Directive — Legacy V1 Exact Visual Mirror & React UI Reconstruction

---

## 1. Objective

Reconstruct Legacy V1's visual design inside DENTRA V2 with the highest possible fidelity using React 19, Inertia.js v2, TypeScript, and Tailwind CSS v4, while strictly preserving DENTRA V2's multi-tenant security architecture, encrypted patient database, and verified backend capabilities.

---

## 2. In-Scope Deliverables

1. **Legacy V1 Visual System Reverse-Engineering:**
   - Inspection of read-only reference repository `/home/zendrick/projects/ProjectClinic - Copy` (`staff_assigned_patients.php`, `staff_create_patient.php`, `includes/staff/patient_intake_modal.php`, `resources/views/components/sidebar.php`, `resources/css/app.css`, `assets/css/saas-brand.css`, `assets/design-system/v1/tokens/`).
   - Creation of centralized design tokens in `resources/css/legacy-theme.css`.
   - Integration of official Bootstrap Icons (`bootstrap-icons`) and Google Font Inter.
   - Brand assets: copied Dominguez Dental Aesthetics brand logos to `public/images/brand/`.

2. **Reconstruction of Application Shell:**
   - Implementation of Legacy V1 deep navy sidebar (`#0e2238`), border (`#1a3352`), gold active state (`#c5a059`), navy hover (`#16304d`), and gold "PC" logo box.
   - Header with clean page title, search toolbar, notification icon, avatar circle, and unobtrusive tenant/branch indicators.
   - Mobile responsive drawer with backdrop.

3. **Patient Registry & Directory Screen Mirroring:**
   - Clean white card layout (`rounded-2xl border border-[#dfe6e8] p-6 shadow-sm`).
   - Header toolbar with "Assigned Patients" title, description, pill-shaped search input, "Filter" button, "Clear" button, and "+ Add Patient" pill button.
   - Responsive table with `#f8fafc` light header, hover rows, formatted name, chart number badge, assigned branch, and masked contact info.
   - 5-button action group (`Patient Record`, `Workspace`, `Appt.`, `Transfer`, `Release`) with exact Legacy V1 pill geometry, icons, and heights (32px), with non-implemented actions cleanly disabled.

4. **Patient Intake Centered Modal Mirroring:**
   - Centered dialog modal replicating `includes/staff/patient_intake_modal.php`.
   - Complete grid form with first name, middle name, last name, suffix, email, phone, birthday, gender, intake source, address, and emergency contact.
   - Pill Cancel and "Save Patient Record" submit button.

5. **Patient Profile Demographics Modal Mirroring:**
   - Dialog modal replicating `patient_records_list.php` demographics panel.
   - Hero banner with initials avatar circle, display name, gender, and age.
   - 4-card metadata grid displaying branch, decrypted phone, decrypted email, address, and emergency contact.
   - RA 10173 SPI medical alert banner and section tabs.

6. **Removal of Development Labels:**
   - Removal of S1-05 "ACTIVE VIEWS", "REAL PERSISTENCE ACTIVE", and "UI State Preview" billboard toggles from normal operational interfaces.

---

## 3. Strict Out-of-Scope Boundaries

- **Reference Modification:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) remain strictly read-only.
- **Unfinished Clinical Modules:** S1-07 (Doctor Workspace), S1-08 (Odontograms & SOAP Notes), and S1-09 (Billing & Ledger) workflows were not simulated or implemented.
- **Mainline Merge:** `feature/legacy-v1-exact-ui-mirror` is preserved on its isolated branch; no merging into `sprint0/audit-and-foundation` without explicit authorization.
- **Remote Push:** Pushing to remote repositories and production deployment remain strictly prohibited.
