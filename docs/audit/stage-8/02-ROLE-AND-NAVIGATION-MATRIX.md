# 02 — Stage 8 Role, Capability, Entitlement & Navigation Matrix

- **Author:** `s8-arch-discovery` (Stage 8 Phase 0 & Phase 1 Mobile Architecture, Role/Navigation Matrix, Design System & Motion Framework Discovery Engineer)
- **Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinical Platform)
- **Date:** `2026-11-19` (UTC+8)
- **Governance Standard:** WS1 Obsidian Command Center Rules & Owner Policy Decisions (`DEC-01`..`DEC-09`)

---

## 1. System Role Taxonomy & Definitions

DENTRA V2 models user authority through a multi-tier security framework combining **Identity Roles**, **Tenant Memberships**, **Branch Memberships**, **Operational Presets**, and **Professional License Verification**.

### 1.1 Verified Primary Roles in DENTRA V2

| System Role | Canonical Identifier | Operational Scope | Clinical Access Authority | Primary Workspace |
| :--- | :--- | :--- | :--- | :--- |
| **Platform Super Admin** | `system` (`is_platform_operator: true`) | Central multi-tenant SaaS control plane, tenant provisioning, system monitoring | **Zero PHI Access** (Strictly forbidden from clinical records, odontograms, EMR) | Platform Control Center (`/app/platform`) |
| **Organization Owner** | `org_owner` | Full legal & administrative control over tenant organization, subscriptions, all branches | Administrative; Clinical access **only if holding a verified DentistProfile** (`DEC-09`) | Admin Workspace (`/app/foundation`) or DCC |
| **Clinic Administrator** | `admin` / `branch_admin` | Clinic operations, staff scheduling, branch configurations, reports, billing voids | Administrative; Clinical access **only if holding a verified DentistProfile** (`DEC-09`) | Admin Workspace (`/app/foundation`) or Reception |
| **Verified Doctor** | `doctor` (`is_verified_dentist: true`) | Full chairside clinical practice, odontograms, SOAP authoring, treatment completion | **Full Clinical Authority** (Restricted to assigned branch & clinical encounters) | Doctor Command Center (`/app/dcc`) |
| **Unverified Doctor** | `doctor` (`is_verified_dentist: false`) | Clinician onboarded but pending PRC license credential verification by Owner/Admin | **Restricted / Read-Only** (Blocked from opening new encounters or signing off) | DCC in Restricted Mode |
| **Clinic Staff / Reception** | `staff` (`staff_category: 'receptionist' \| 'administrative_staff'`) | Patient intake, appointment booking, queue management, POS payment collection | **Zero Clinical Encounter Access** (Encounter workspace returns `403` per `DEC-01`) | Reception Dashboard (`/app/staff/dashboard`) |
| **Dental Assistant** | `staff` (`staff_category: 'dental_assistant'`) | Chairside assistance, operatory queue monitoring, patient staging | **Read-Limited Clinical** (Can view odontogram/charting; writes require clinician) | Reception Queue Assist (`/app/staff/dashboard`) |

---

## 2. Exhaustive Role × Mobile Navigation Matrix

The table below outlines how each role experiences the **5-Tab Mobile Navigation** (`Home`, `Calendar`, `Workspace`, `Patients`, `More`) and what actions are authorized.

| Feature / Tab / Action | Platform Super Admin (`system`) | Org Owner (`org_owner`) | Clinic Admin (`admin`) | Verified Doctor (`doctor`) | Unverified Doctor (`doctor`) | Clinic Staff (`staff`) | Dental Assistant (`staff_category: dental_assistant`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Navigation Shell Mode** | **Platform 5-Tab Bar** | **Clinic 5-Tab Bar** | **Clinic 5-Tab Bar** | **Clinic 5-Tab Bar** | **Clinic 5-Tab Bar** | **Clinic 5-Tab Bar** | **Clinic 5-Tab Bar** |
| **Tab 1: Home** | `/app/platform` (Platform Overview) | `/app/home` (Executive Clinic Snapshot) | `/app/home` (Operational Branch Snapshot) | `/app/home` (Doctor Chair & Queue Snapshot) | `/app/home` (PRC Verification Notice) | `/app/home` (Front-Desk & Queue Snapshot) | `/app/home` (Chairside Assist Snapshot) |
| **Tab 2: Calendar** | **Hidden / N/A** | `/app/calendar` (Full Multi-Doc View) | `/app/calendar` (Branch View + Create) | `/app/calendar` (My Appointments + Branch) | `/app/calendar` (View Only) | `/app/calendar` (Intake & Reschedule) | `/app/calendar` (View Today's Agenda) |
| **Tab 3: Workspace Destination** | `/app/platform/clinics` | `/app/staff/dashboard` (or `/app/dcc` if verified doc) | `/app/staff/dashboard` (or `/app/dcc` if verified doc) | **`/app/dcc`** (Doctor Command Center) | **`/app/dcc`** (Restricted Mode) | **`/app/staff/dashboard`** (Reception & Queue) | **`/app/staff/dashboard`** (Queue Assist) |
| **Tab 4: Patients** | **Hidden / N/A** | `/app/patients` (Full Registry + Export) | `/app/patients` (Full Registry) | `/app/patients` (Clinical Directory) | `/app/patients` (View Demographics) | `/app/patients` (Intake & Balances) | `/app/patients` (View Demographics) |
| **Tab 5: More Menu** | `/app/platform/settings` (Support/Settings) | Full Admin Hub (Staff, Branches, Billing, Packages) | Branch Admin Hub (Staff, Schedules, Billing, Packages) | Clinical More (Packages, Billing, Follow-Ups) | Restricted More (Profile, Help) | Staff More (Billing, Packages, Follow-Ups) | Assist More (Follow-Ups View, Profile) |
| **Clinical Encounter Workspace** (`/app/clinical/encounters/{visit}`) | **403 DENIED** | **403 DENIED** (Unless Verified Doc `DEC-09`) | **403 DENIED** (Unless Verified Doc `DEC-09`) | **200 AUTHORIZED** (Full SOAP & Ledger) | **403 DENIED** (PRC Required) | **403 DENIED** (`DEC-01` Strict) | **403 DENIED** (`DEC-01` Strict) |
| **Medical Attachments** (`ClinicalAttachmentController`) | **403 DENIED** | **403 DENIED** (Unless Verified Doc `DEC-07`) | **403 DENIED** (Unless Verified Doc `DEC-07`) | **200 AUTHORIZED** (Upload & View) | **403 DENIED** | **403 DENIED** (`DEC-07` Strict) | **403 DENIED** (`DEC-07` Strict) |
| **Billing: Void Invoice** (`voidInvoice`) | **403 DENIED** | **200 AUTHORIZED** (`DEC-08`) | **200 AUTHORIZED** (`DEC-08`) | **403 DENIED** | **403 DENIED** | **403 DENIED** | **403 DENIED** |
| **Billing: Record Payment** (`recordPayment`) | **403 DENIED** | **200 AUTHORIZED** | **200 AUTHORIZED** | **200 AUTHORIZED** (If All-in-One Preset) | **403 DENIED** | **200 AUTHORIZED** (POS Multi-Tender) | **403 DENIED** (Unless Explicit Delegated Grant) |
| **Queue: Call Patient** (`queue.manage`) | **403 DENIED** | **200 AUTHORIZED** | **200 AUTHORIZED** | **200 AUTHORIZED** (Chair Call) | **403 DENIED** | **200 AUTHORIZED** (Reception Call) | **200 AUTHORIZED** (Assist Call) |
| **Doctor PRC Verification** (`verifyDentist`) | **403 DENIED** | **200 AUTHORIZED** | **200 AUTHORIZED** | **403 DENIED** (No Self-Verification) | **403 DENIED** | **403 DENIED** | **403 DENIED** |
| **Organization Switcher** | **N/A** | **Visible** (Multi-tenant) | **Visible** (If multi-tenant) | **Visible** (If multi-tenant) | **Visible** (If multi-tenant) | **Visible** (If multi-tenant) | **Visible** (If multi-tenant) |
| **Branch Switcher** | **N/A** | **All Tenant Branches** | **Assigned Branches** | **Assigned Branches** | **Assigned Branch** | **Assigned Branches** | **Assigned Branch** |

---

## 3. Operational Presets & Clinical Access Rules (`DEC-09`)

### 3.1 Doctor Operational Presets
DENTRA V2 supports two operational presets for dentists:
1. **`team_based` (Default Multi-Operatory Clinic):**
   - Front desk staff handles walk-in intake, appointment check-ins, queue triage, and cashier billing.
   - Doctor focuses exclusively on chairside clinical diagnosis, treatment procedures, odontogram charting, and SOAP clinical documentation.
   - Doctor's Tab 3 maps directly to `/app/dcc`.
2. **`all_in_one` (Solo Practitioner / Flexible Branch Mode):**
   - Doctor performs front-to-back operations: patient intake, queue calling, clinical treatment, and POS payment collection.
   - Doctor's capabilities dynamically include `queue.manage`, `billing.write`, and `billing.process_payment`.
   - Doctor's Tab 3 maps to `/app/dcc` with embedded intake and billing quick actions.

### 3.2 Dual-Hat Owner/Admin Clinical Access (`DEC-09`)
Per Owner Policy Decision `DEC-09`:
- Clinic Owners and Administrators are non-clinical by default. Attempting to access `/app/dcc` or open a clinical encounter returns `403 FORBIDDEN`.
- **Exception Rule:** If an `org_owner` or `admin` user is granted a verified `DentistProfile` (with valid PRC license verified in the database), the backend recognizes dual-hat clinical authority:
  - Tab 3 gives priority to `/app/dcc` (or provides a seamless toggle between Admin Workspace and DCC).
  - Clinical encounters and medical attachments are fully accessible.

---

## 4. Subscription Plan Entitlements & Lifecycle State Gating

The application dynamically enforces plan limits and lifecycle constraints resolved via `EntitlementResolver` and `NavigationCapabilityModel`:

### 4.1 Plan Entitlement Tiers

| Plan Code | Display Name | Mobile Navigation Impact | Module Enforcements |
| :--- | :--- | :--- | :--- |
| **`clinic-starter`** | Starter Plan | Single-chair / basic clinic. Real-time queue module may be disabled. | If `queue` entitlement is absent, Tab 3 deterministically falls back to `/app/calendar`. |
| **`clinic-professional`** | Professional Plan | Multi-operatory, full queue management, follow-up recall tracking, multi-tender billing. | All 5 clinic tabs fully operational; queue tickets, appointments, packages enabled. |
| **`clinic-enterprise`** | Enterprise Plan | Multi-branch operations, cryptographic exports, custom roles, advanced analytics. | Full access to branch switching, centralized reporting, and management exports in Tab 5. |

### 4.2 Subscription Lifecycle States

| Subscription State | Operational Mode | Mobile Tab Behavior & UI Banners | Write Operations |
| :--- | :---: | :--- | :---: |
| **`active`** | **Full Operational** | Standard 5-Tab mobile navigation with zero restrictive banners | All authorized writes enabled |
| **`trial`** | **Full Operational** | Topbar displays subtle informational badge (`Free Trial Active`); full 5-tab access | All authorized writes enabled |
| **`grace_period`** | **Warning Operational** | Topbar displays amber warning banner (`Subscription in Grace Period`); full 5-tab access | Operational writes remain active |
| **`expiring`** | **Notice Operational** | Topbar displays notice banner (`Subscription expiring soon`); full 5-tab access | Operational writes remain active |
| **`expired`** | **STRICT READ-ONLY** | Topbar displays persistent red alert banner (`Subscription Expired — System in Read-Only Mode`). Mobile tabs remain navigable for historical review. | **ALL WRITES BLOCKED (`403`)**<br>Add/Edit/Delete buttons hidden or disabled |
| **`suspended`** | **STRICT READ-ONLY** | Topbar displays red banner (`Subscription Suspended`). Full read-only historical review. | **ALL WRITES BLOCKED (`403`)** |
| **`cancelled`** | **LOCKED** | System locks operational views; redirects to subscription reactivation gateway. | **ALL WRITES BLOCKED (`403`)** |

---

## 5. Owner Decisions (`DEC-01`..`DEC-09`) & Exception Register Compliance

The mobile navigation architecture strictly maintains all canonical Owner Policy Decisions:

1. **`DEC-01` (Staff Encounter Boundary):** Staff/receptionists can view the `Paid` status column on Tab 4 (Patient Profile), but tapping into a clinical encounter workspace remains strictly blocked with `403 FORBIDDEN`.
2. **`DEC-02` (Walk-In Demographics):** Mobile walk-in check-in requires `gender`, while `email` remains strictly nullable for elderly or quick walk-in patients.
3. **`DEC-03` (Patient Release Reason):** Releasing an assigned patient from a doctor's care requires a mandatory audit `reason` regardless of role.
4. **`DEC-04` (Zero-PHI Display & Tokens):** The Public Queue TV Display (`/display/*`) never renders patient full names or diagnosis data, and reminder links use cryptographically random SHA-256 tokens.
5. **`DEC-05` (Historical Data Exceptions):** Legacy migrated records (`EX-01` through `EX-13`) retain historical audit flags without breaking mobile search or billing ledgers.
6. **`DEC-06` (Package Payment Remarks):** Mobile installment payment collection on clinic packages requires non-empty `remarks`.
7. **`DEC-07` (Clinician-Only Medical Attachments):** Medical X-rays, lab photos, and clinical attachments remain strictly restricted to verified doctors (`403` for staff).
8. **`DEC-08` (Admin-Only Invoice Voiding):** The `Void Invoice` action in mobile billing is rendered only for `org_owner` and `admin` roles.
9. **`DEC-09` (Dual-Hat Owner/Admin Clinical Access):** Dual-hat access is permitted only when backed by an active, verified `DentistProfile`.
