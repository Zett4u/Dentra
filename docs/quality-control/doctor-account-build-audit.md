# DENTRA V2 — DOCTOR ACCOUNT BUILD AUDIT & SPECIFICATION
**Date:** 2026-11-20  
**Workstream:** WS1 (DENTRA V2 Clinical Operations)  
**Status:** In Progress — Build First, Test After  
**Reference Document:** `part 2.docx` (Attachments & Clinical Screenshots)  

---

## 1. Executive Summary

This document establishes the audit findings, source file inventory, API contracts, integration touchpoints, and remediation specifications for the Doctor Account experience in DENTRA V2. The Reception account and workflow have already been verified and accepted; all changes in this phase focus strictly on the Doctor experience and its bidirectional synchronization with Reception without disturbing accepted Reception interfaces.

---

## 2. Source File Inventory & Architecture Mapping

| Layer | Source File | Responsibilities | Changes Required |
|---|---|---|---|
| **Navigation** | `resources/js/Components/ui/SidebarNav.tsx`<br>`resources/js/Components/ui/AppShellLayout.tsx`<br>`resources/js/lib/mobileNav.ts` | Role-based navigation rendering and route authorization | Hide `Reception` (`/app/staff/dashboard`) when active role is `doctor`. Retain clinical navigation (`Doctor Command Center`, `Calendar`, `Follow-Up Center`, `Patient Records`, `Clinic Packages`, `Billing`). |
| **Backend DCC** | `app/Http/Controllers/Web/DoctorCommandCenterController.php` | Serves `/app/dcc` Inertia data and AJAX summary | Ensure appointment date boundaries strictly match branch timezone. Optimize query payload by removing/pruning redundant panels (`incompleteClinicalNotes`, `pendingTreatmentPlans`, `followUpCases`). |
| **Frontend DCC** | `resources/js/Pages/DCC/CommandCenter.tsx` | Doctor chairside console, queue caller, daily roster | 1. Remove redundant top header title/subtitle, "Open Public TV Display" button, and giant practitioner card.<br>2. Remove the 3 bottom cards (`Incomplete Clinical Notes`, `Pending Treatment Plans`, `Follow-Up Cases`).<br>3. Enforce 3-tier appointment sort order (Serving -> Waiting/Upcoming -> Done) with highlighted styling on Serving.<br>4. Align patient search with `Full Modal List` and `Full Schedule Calendar` in `TableToolbar` actions.<br>5. Enhance `Reschedule` modal into an interactive slide-over drawer / calendar sidebar. |
| **Clinical Encounter Backend** | `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php` | Assembles encounter payload for chairside workspace | Include patient's active package summary (`active_package`) to power chairside package and installment payment actions. |
| **Clinical Workspace** | `resources/js/Pages/Clinical/Workspace.tsx` | Chairside charting, odontogram, SOAP notes, ledger | 1. Rename `Legacy Digital Index Card` to `Digital Index Card`.<br>2. Ensure clinic owner default view (`split`, `odontogram`, `digital_index_card`) is respected.<br>3. Integrate `Add Package` (if no package) and `Add Payment` (if active package) into workspace header and persistent floating action dock.<br>4. Maintain persistent sticky floating action bar (`sticky bottom-4 z-40`). |
| **Digital Index Card** | `resources/js/Components/Clinical/TreatmentLedger.tsx`<br>`resources/js/Pages/Admin/Preferences.tsx` | Digital Index Card treatment ledger & settings | Rename `Legacy Digital Index Card` label to `Digital Index Card`. Preserve all legacy tooth markings, surface selections, and ledger rows. |

---

## 3. Detailed Gap Analysis & Requirements Traceability

### 3.1 Doctor Navigation (Sidebar)
- **Current State:** Doctors who have broad permissions or queue visibility had `Reception` visible in their sidebar.
- **Specification:** The Doctor account is a dedicated clinical workspace. `Reception` (`/app/staff/dashboard`) must be hidden for `doctor` role in desktop and mobile sidebars.
- **Correction:** Filter out `reception` in `AppShellLayout.tsx` and `mobileNav.ts` when `isDoctor && !isAdmin`.

### 3.2 Doctor Command Center (`/app/dcc`)
- **Current State:**
  - Header displays a redundant "Doctor Command Center" banner, "Open Public TV Display" button, and large practitioner summary strip card.
  - Appointments table shows a separate "Appointments" bar above the search toolbar, and the "Serving" row is not guaranteed to be at the top.
  - Page bottom displays 3 Reception-oriented panels: `Incomplete Clinical Notes`, `Pending Treatment Plans`, and `Follow-Up Cases`.
- **Specification:**
  - Remove redundant header presentation ("Open Public TV Display" belongs to Reception; practitioner card consumes excessive vertical space).
  - Remove the 3 bottom panels.
  - Integrate `Full Modal List` and `Full Schedule Calendar` directly into `TableToolbar.actions` prop alongside search and filter badges.
  - Strict 3-Tier Appointment Order:
    - **Tier 1 (First): SERVING** (`queue_status === 'current'` or `status === 'in_consultation'`). Distinctly styled with `bg-emerald-50/70 border-l-4 border-l-emerald-500 font-semibold text-emerald-950`.
    - **Tier 2 (Middle): WAITING & UPCOMING** (`waiting`, `checked_in`, `confirmed`, `walk_in`).
    - **Tier 3 (Last): COMPLETED** (`completed` or `queue_status === 'done'`).
  - Rescheduling Drawer: Convert popup modal into an interactive slide-over drawer / calendar sidebar with date picker, doctor availability preview, fixed/open time slots, and API submission.

### 3.3 Clinical Workspace & Digital Index Card (`/app/clinical/encounters/{id}`)
- **Current State:**
  - Tab toggle says `Legacy Digital Index Card`.
  - Clinic owner setting `default_clinical_chart` needs consistent honoring across views.
  - Floating action toolbar does not expose package actions (`Add Package` / `Add Payment`).
- **Specification:**
  - Rename all occurrences of `Legacy Digital Index Card` to `Digital Index Card`.
  - Provide `Add Package` action when patient has no active package; provide package details and `Add Payment` action when patient has an active package.
  - Persistent sticky floating action dock (`sticky bottom-4 z-40`) with `Add Row`, `Save`, `Docs`, `Notes`, `Package Action` (`Add Package` or `Add Payment`), `Revert`, `No Show`, `Complete`, `Close`.

---

## 4. API Contracts & Verification Points

1. **Appointments Reschedule:**  
   `PATCH /app/appointments/{id}/reschedule`  
   Payload: `{ scheduling_type, appointment_day, scheduled_start_at, scheduled_end_at, dentist_user_id, reason }`
2. **Patient Packages Index:**  
   `GET /app/patients/{patient}/packages`  
   Returns `{ patient_id, active_package, package_history, available_packages }`
3. **Patient Package Installment Payment:**  
   `POST /app/patient-packages/{id}/payments`  
   Payload: `{ amount, remarks, payment_method, visit_id }`
4. **SSE Real-Time Synchronization:**  
   `GET /app/calendar/stream`  
   Listens for `calendar.changed` and `queue.*` events to refresh appointments, queue state, and counters.

---

## 5. Execution Plan

1. **Milestone B:** Sidebar Nav & DCC Layout Clean-Up (`SidebarNav.tsx`, `AppShellLayout.tsx`, `mobileNav.ts`, `CommandCenter.tsx`, `DoctorCommandCenterController.php`).
2. **Milestone C:** Strict 3-Tier Appointment Ordering & Highlight Styling (`CommandCenter.tsx`).
3. **Milestone D:** Interactive Slide-over Reschedule Calendar Drawer (`CommandCenter.tsx`).
4. **Milestone E:** Digital Index Card Renaming & View Defaults (`Workspace.tsx`, `TreatmentLedger.tsx`, `Preferences.tsx`).
5. **Milestone F & G:** Treatment Packages & Persistent Floating Clinical Action Toolbar (`InitializeClinicalEncounterAction.php`, `Workspace.tsx`).
6. **Milestone H:** Developer Checks (`tsc`, `vite build`, `vitest`) and visual screenshot capture.
