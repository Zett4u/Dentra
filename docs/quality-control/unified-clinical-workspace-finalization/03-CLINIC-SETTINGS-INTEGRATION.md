# 03 — CLINIC SETTINGS INTEGRATION & DEFAULT CHART VIEW
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Default Clinical Chart View Persistence, Tenant Isolation, and Mode Matrix  
**Date:** November 21, 2026  

---

## 1. Clinic Setting Specification

Under **Clinic Settings & Preferences** (`/app/admin/preferences`), the section **DEFAULT CLINICAL CHART VIEW** governs how a newly opened clinical workspace renders:

| Option ID | Setting Label | Description | Workspace Display | Add Row in Action Bar |
| :--- | :--- | :--- | :--- | :--- |
| `digital_index_card` | Digital Index Card | Opens chronological Philippines dental index card ledger first. | DIC table visible; Odontogram hidden | Visible |
| `odontogram` | Interactive 5-Surface Odontogram | Opens anatomical FDI 5-surface permanent and primary dental chart first. | Odontogram visible; DIC table hidden | **Hidden** (Zero duplicate ledger controls) |
| `split` | Split View (Odontogram + Index Card) | Displays both interactive odontogram and Digital Index Card in one unified workspace. | Both Odontogram and DIC visible | Visible |

---

## 2. Persistence & Architecture Contract

1. **Storage Location:** Column `tenants.default_clinical_chart` (string, max 30, default `'split'`).
2. **Server-Side Validation:**
   ```php
   $validated = $request->validate([
       'default_clinical_chart' => ['required', 'string', 'in:digital_index_card,odontogram,split'],
   ]);
   ```
3. **Tenant Boundary & Role Authorization:** Only authenticated administrators (`admin`, `org_owner`, `branch_admin`) may mutate this clinic-level default.
4. **Universal Inertia Availability:**
   - In `HandleInertiaRequests.php`, `tenant.default_clinical_chart` is shared with all authenticated Inertia requests.
   - In `InitializeClinicalEncounterAction.php`, `encounter.default_clinical_chart` is passed into `Clinical/Workspace.tsx`.
   - In `PatientProfileService.php` / `PatientDirectoryController.php`, `default_clinical_chart` is provided to `Patients/Workspace.tsx`.
5. **Session & Reload Persistence:** Because this configuration is stored in the database per-tenant, reloading the browser or logging in on any device preserves the selected default without reverting to a hardcoded view.
6. **Dynamic View Switching:** Clinicians retain the flexibility to toggle between `[ Split View ]`, `[ Odontogram ]`, and `[ Digital Index Card ]` during a consultation; however, opening a new workspace starts on the clinic-configured default.
