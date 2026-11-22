# Operations Mode Implementation (Phase 3)

**Milestone:** DENTRA V2 — Mobile UI Finalization, Admin Overview & Clinic Operations Mode Integration  
**Date:** 2026-11-22  
**Status:** IMPLEMENTED & TESTED  

---

## 1. Architectural Overview

DENTRA V2 provides three native operating modes persisted in the database via `tenants.operations_mode` (`enum('solo_practice', 'team_based', 'custom')`) and `branches.operations_mode` (`enum('inherited', 'solo_practice', 'team_based', 'custom')`):

1. **Solo Practice / All-in-One (`solo_practice`)**: Designed for solo practitioners where the doctor-owner manages reception, queue intake, patient care, clinical notes, and billing from a unified console.
2. **Team-Based Practice (`team_based`)**: Designed for clinics with clear role partitioning between administrative leadership and operational/clinical staff.
3. **Custom / Hybrid Mode (`custom`)**: Allows per-branch operational specialization where a practitioner or staff member holds distinct capabilities depending on the active branch context.

---

## 2. Mode-Specific Specifications & Behaviors

### 2.1 Mode A: Solo Practice / All-in-One
- **Target Persona:** Dr. Owner / Solo Practitioner handling all clinic touchpoints.
- **Administrator Experience:**
  - **Bottom Navigation (5 tabs):**
    1. `Home` (`/app/admin`): High-level clinic health, revenue, appointment volumes, and operational shortcuts.
    2. `Calendar` (`/app/calendar`): Full scheduling and appointment management.
    3. `Workspace` (`/app/dcc`): Canonical Digital Index Card (DCC) clinical encounter workspace.
    4. `Patients` (`/app/patients`): Patient chart directory and records.
    5. `More` (`/app/more`): Practice Operations (Billing, Packages, Follow-ups, Audit Logs) and Administration (Workforce, Branches, Reports, Settings).
  - **Administrative Override Access:**
    - Admins are automatically authorized to enter DCC (`DoctorCommandCenterController@index`) without requiring a separate doctor user account.
    - Admins can manage Live Queue (`StaffDashboardController@index`) and process POS invoices (`BillingController@index`).

### 2.2 Mode B: Team-Based Practice
- **Target Persona:** Clinic Administrator / Practice Manager in a multi-provider dental center.
- **Administrator Experience:**
  - **Bottom Navigation (2 tabs):**
    1. `Home` (`/app/admin`): Admin Overview command center.
    2. `More` (`/app/more`): Administrative modules (Workforce, Doctors & Verification, Schedules, Branches, Reports, Settings, Exports, Audit Logs).
  - **Operational Tab Suppression:**
    - `Calendar`, `Workspace`, and `Patients` are completely omitted from the administrator's bottom navigation bar, eliminating clutter and misdirection.
  - **Operational Staff Experience:**
    - Doctors receive 5 tabs: `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/dcc`), `Patients` (`/app/patients`), `More`.
    - Receptionists receive 5 tabs: `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/staff/dashboard`), `Patients` (`/app/patients`), `More`.

### 2.3 Mode C: Custom / Hybrid Mode
- **Target Persona:** Multi-branch organizations with cross-functional branch staffing.
- **Dynamic Capability Evaluation:**
  - Evaluated against active branch context: `BranchContext::current()`.
  - If the active branch assigns clinical capabilities (`clinical_records.read`, `visits.open`, or `is_verified_dentist`), the administrator receives the 5-tab unified navigation.
  - If the administrator holds a purely managerial role at the active branch, navigation gracefully collapses to the 2-tab administrative layout (`Home`, `More`).
  - Switching active branches via the More sheet immediately triggers recalculation and re-rendering of the bottom dock.

---

## 3. Effective Mode Resolution Precedence

```php
$branchMode = $branchContext?->getOperationsMode();
$effectiveMode = ($branchMode && $branchMode !== 'inherited')
    ? $branchMode
    : ($tenantContext?->getOperationsMode() ?? 'team_based');
```

1. **Branch Override:** If the active branch explicitly defines `operations_mode !== 'inherited'`, the branch setting takes strict precedence.
2. **Tenant Default:** If the branch setting is `inherited` or unassigned, the tenant's global `operations_mode` applies.
3. **System Fallback:** If neither is defined, the system defaults securely to `team_based`.

---

## 4. Verification & Automated Test Coverage
- Verified in `resources/js/__tests__/MobileOperationsModeNavigation.test.tsx`:
  - `Team-Based Administrator receives exactly 2 tabs (Home, More)`: PASS.
  - `Team-Based Operational staff retain full 5 operational tabs`: PASS.
  - `Solo Practice Administrator receives 5 tabs with DCC workspace`: PASS.
  - `Custom Mode dynamically reflects active branch clinical assignment`: PASS.
  - `Branch mode overrides tenant mode when not inherited`: PASS.
