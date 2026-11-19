# 01 — Stage 8 Mobile Application Architecture & Navigation Blueprint

- **Author:** `s8-arch-discovery` (Stage 8 Phase 0 & Phase 1 Mobile Architecture, Role/Navigation Matrix, Design System & Motion Framework Discovery Engineer)
- **Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinical Platform)
- **Date:** `2026-11-19` (UTC+8)
- **Status:** Master Architectural Discovery & Implementation Specification

---

## 1. Architectural Mission & Principles

Stage 8 elevates DENTRA V2 from an authenticated desktop-first administrative system into a **first-class, thumb-driven, high-velocity Mobile Healthcare Application**. 

Dental practices are inherently physical, mobile environments:
- Receptionists manage rapid front-desk intake, queue check-ins, and walk-in triage on tablets and phones.
- Dentists review chairside patient charts, odontograms, and treatment notes between procedures on mobile devices.
- Dental assistants monitor chair queues and prepare instruments while moving between operatories.
- Clinic owners and administrators monitor multi-branch volume, daily revenue, and provider attendance on the move.

### 1.1 Core Architectural Principles
1. **Zero Route Regressions:** Desktop routes, layouts, and test contracts must remain 100% operational. Existing tests asserting `/app/foundation`, `/app/staff/dashboard`, `/app/dcc`, and `/app/platform` must continue passing without breakage.
2. **Deterministic Role-Adaptive Navigation:** Every tab, workspace redirect, and quick-action is resolved server-authoritatively through `effectiveAccess` (`modules`, `capabilities`, `role`, and subscription plan entitlements).
3. **Strict Platform Super Admin Isolation:** Platform operators (`system` / `is_platform_operator`) have Zero PHI access and operate strictly in `/app/platform/*`. Clinic tabs and Platform tabs are 100% mutually exclusive.
4. **Collision-Free Ergonomics:** Clinical workflows with existing floating or sticky action toolbars (notably the 8-button sticky toolbar in Clinical Encounter `/app/clinical/encounters/{visit}`) must cleanly suppress or dock the mobile bottom navigation bar to prevent UI collisions.
5. **Data Honesty & Authenticity:** All counters, queue metrics, and follow-up badges displayed in mobile views must reflect real database queries. No synthetic mock numbers or non-existent modules (such as `Inventory`) may ever be displayed or routed.

---

## 2. 5-Tab Mobile Bottom Navigation Specification

On mobile viewports (`< 768px` for phones; adaptable up to `1024px` for portrait tablets), the desktop collapsible sidebar is augmented with a permanent, thumb-accessible **5-Tab Bottom Navigation Bar** docked at `bottom: 0`.

```
┌────────────────────────────────────────────────────────┐
│                        TOPBAR                          │
│  [Tenant / Branch Pill]                  [Account (U)] │
├────────────────────────────────────────────────────────┤
│                                                        │
│                    ACTIVE WORKSPACE                    │
│                 (Scrollable Viewport)                  │
│                                                        │
├────────────────────────────────────────────────────────┤
│                      BOTTOM NAV                        │
│   [Home]   [Calendar]  [Workspace]  [Patients]  [More] │
└────────────────────────────────────────────────────────┘
```

### 2.1 Tab Architecture & Route Mapping Matrix

| Tab # | Tab Name | Canonical Route | Target Icon | Role-Specific Routing & Fallbacks | Plan Gating / Visibility |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **Tab 1** | **Home** | `/app/home` | `bi-house-door-fill` | Unified Role-Aware Command Center (adapts content for Doctor, Staff, Admin, Assistant) | Available to all authenticated clinic roles; expired tenants view read-only snapshot |
| **Tab 2** | **Calendar** | `/app/calendar` | `bi-calendar2-week-fill` | Daily / Agenda view prioritized on mobile; FullCalendar grid preserved on desktop | Gated by `effectiveAccess.modules.calendar` (`appointments.view` or `appointments.create`) |
| **Tab 3** | **Workspace** | Dynamic | `bi-grid-fill` | **Role-Determined Destination:**<br>• Doctor -> `/app/dcc`<br>• Staff / Assistant -> `/app/staff/dashboard`<br>• Owner/Admin -> `/app/staff/dashboard` (or `/app/dcc` if verified doctor per `DEC-09`, or `/app/foundation`) | Gated by `effectiveAccess.modules.dcc` or `modules.reception`; respects `clinic-starter` plan gates |
| **Tab 4** | **Patients** | `/app/patients` | `bi-person-vcard-fill` | Mobile-optimized patient card list + sticky keyboard-friendly search + 7-tab profile | Gated by `effectiveAccess.modules.patients` (`patients.list` / `patients.view`) |
| **Tab 5** | **More** | `/app/more` | `bi-grid-3x3-gap-fill` | Centralized Hub or slide-up sheet organizing Follow-Ups, Billing, Packages, Audit, Admin tools & Context switchers | Dynamically filters items based on `effectiveAccess.modules` and user capabilities |

---

## 3. Deep Dive: Tab 1 — Home Command Center (`/app/home`)

### 3.1 Route & Controller Strategy
Direct codebase analysis revealed that **no route currently exists at `/app/dashboard` or `/app/home`**:
- Authenticated root `GET /` redirects to `/app/dcc` for doctors, `/app/staff/dashboard` for staff, and `/app/foundation` for admins.
- Existing tests assert `/app/foundation` (100+ tests), `/app/staff/dashboard`, and `/app/dcc`.
- Modifying `/app/foundation` into a universal mobile landing page would introduce high risk of breaking existing desktop admin tests.

**Architectural Decision:**
Introduce a dedicated, lightweight, role-aware route:
```php
Route::get('/home', [HomeController::class, 'index'])->name('app.home');
```
- **Desktop Behavior:** Accessible via direct URL or header/sidebar brand link; provides a clean daily operational summary.
- **Mobile Behavior:** Serves as the primary landing page (Tab 1) for all clinic users.
- **Backward Compatibility:** All existing desktop routes (`/app/foundation`, `/app/admin`, `/app/staff/dashboard`, `/app/dcc`, `/app/platform`) remain completely untouched, ensuring **zero regressions in existing PHPUnit, Vitest, and Playwright suites**.

### 3.2 Real Backend Payload Architecture for Home

The backend payload returned by `/app/home` is strictly tenant-isolated, branch-scoped, and capability-filtered. **Zero mock metrics, zero fake stats, zero cross-role PHI leakage**:

```typescript
export interface HomeCommandCenterProps {
    roleContext: 'doctor' | 'staff' | 'admin' | 'dental_assistant';
    summaryMetrics: {
        todayAppointmentsCount: number;
        queueWaitingCount: number;
        queueInChairCount: number;
        pendingFollowUpsCount: number;
        activeWorkforceCount?: number; // Admin / Owner only
    };
    activeQueueAlert?: {
        ticketNumber: string;
        patientName: string;
        serviceName: string;
        chairName?: string;
        calledAt: string;
    } | null;
    quickActions: Array<{
        id: string;
        label: string;
        icon: string;
        href?: string;
        actionType?: 'route' | 'modal' | 'post';
        variant?: 'primary' | 'secondary' | 'teal';
    }>;
    dailyAgendaPreview: Array<{
        id: number;
        scheduledTime: string;
        patientName: string;
        doctorName: string;
        status: string;
        serviceName: string;
    }>;
}
```

#### Role-Specific Home Screen Content:
1. **For Doctor (Verified):**
   - **Metrics:** Today's Assigned Patients, In-Queue Waiting for You, Completed Today, Unsigned SOAP notes.
   - **Current Patient Card:** Displays currently called or seated patient with one-tap "Open Encounter Workspace" (`/app/clinical/encounters/{visit}`).
   - **Quick Actions:** Call Next Queue Patient, Update Duty Status (Available / In Procedure / Break), View Today's Agenda.
2. **For Staff / Receptionist:**
   - **Metrics:** Total Clinic Arrivals Today, Waiting in Reception, In Operatories, Unconfirmed Appointments.
   - **Queue Intake Bar:** Quick entry for Walk-In ticket generation and appointment check-in.
   - **Quick Actions:** Check In Appointment, Issue Walk-in Ticket, Call Next Patient, Register New Patient.
3. **For Clinic Owner / Administrator:**
   - **Metrics:** Total Active Staff on Duty, Today's Clinic Volume, Open Clinical Visits, Today's Invoices Settled.
   - **Operations Overview:** Branch capacity status, unassigned walk-ins alert.
   - **Quick Actions:** Jump to Admin Workspace, Manage Staff, Add Appointment, View Billing.
4. **For Dental Assistant:**
   - **Metrics:** Active Operatory Queue, Doctors on Duty, Waiting Patients.
   - **Quick Actions:** Assist Queue Check-in, View Doctor Agenda, Staging Alerts.

---

## 4. Deep Dive: Tab 2 — Calendar (`/app/calendar`)

### 4.1 Mobile Ergonomics vs Desktop Preservation
Desktop DENTRA V2 leverages `@fullcalendar/react` (`Month`, `Week`, `Day`, `Resource` grids). On a `390px` or `360px` mobile screen, a full multi-column week or month grid creates severe horizontal compression and unreadable chips.

**Mobile Calendar Architecture:**
- **Default Mobile View:** Auto-switches to **Agenda / List-Day View** when viewport is `< 768px`.
  - Displays chronological cards grouped by hour.
  - Large tap targets (`min-h-[56px]`) displaying Patient Name, Time, Service, Doctor Badge, and Status Pill.
  - Sticky Day-Selector Bar (compact horizontal date-picker allowing 1-tap jumping across days of the week).
- **Desktop Preservation:** Viewports `>= 768px` retain the full `@fullcalendar/react` monthly/weekly operational grid with zero disruption.
- **Appointment Quick Actions via Bottom Sheet:**
  - Tapping an appointment card on mobile slides up an accessible `BottomSheet` (`AppointmentQuickViewBottomSheet`) from the bottom rather than an intrusive desktop popover.
  - Offers immediate touch actions: *Check In to Queue*, *Reschedule*, *Confirm*, *Start Visit*, *Call Patient*.

---

## 5. Deep Dive: Tab 3 — Workspace (Role-Aware Dispatcher)

Tab 3 is labeled **Workspace** and provides a single-tap gateway to the user's primary clinical or operational workstation. Its destination is resolved dynamically using `effectiveAccess`:

```mermaid
flowchart TD
    Tab3[Tap Tab 3: Workspace] --> RoleCheck{Examine effectiveRole & Capabilities}
    RoleCheck -->|role == 'doctor' & verified| DCC["/app/dcc (Doctor Command Center)"]
    RoleCheck -->|role == 'staff' or 'reception'| Reception["/app/staff/dashboard (Queue & Intake)"]
    RoleCheck -->|role == 'dental_assistant'| DA["/app/staff/dashboard (Queue Assist)"]
    RoleCheck -->|role in ['admin', 'org_owner']| AdminCheck{Is Verified Doctor per DEC-09?}
    AdminCheck -->|Yes Dual-Hat| DCC
    AdminCheck -->|No| ReceptionOrAdmin["/app/staff/dashboard OR /app/foundation"]
    RoleCheck -->|clinic-starter & queue gated| StarterFallback["/app/calendar"]
```

### 5.1 Plan Gating Safety (`clinic-starter`)
If a clinic is subscribed to `clinic-starter` where real-time queue management is gated by plan entitlements:
- `effectiveAccess.modules.reception` is `false`.
- Tab 3 deterministically falls back to `/app/calendar` or `/app/patients`, preventing any `403 FORBIDDEN` or unhandled routing errors.

---

## 6. Deep Dive: Tab 4 — Patients (`/app/patients`)

### 6.1 Mobile Patient Registry & Search Ergonomics
The desktop patient table (`RegistryShell.tsx`) is transformed for mobile viewports:
- **Sticky Search Header:** Fixed search bar at `top: 56px` with debounced input (`300ms`), keyboard-friendly clear button (`✕`), and filter pills (*All*, *Active*, *VIP*, *With Balance*).
- **Touch-Friendly Patient Cards:** Replaces horizontal table rows with structured cards:
  - Patient Full Name + Age / Gender + Patient Code (`#PT-XXXX`).
  - Next / Last Visit timestamp.
  - Outstanding Balance indicator (formatted in Philippine Peso `₱`).
  - 1-tap call/SMS action trigger.
- **7-Tab Patient Profile Preservation:**
  - Preserves all 7 canonical tabs: *Overview*, *Clinical Notes / History*, *Odontogram*, *Treatments & Ledger*, *Appointments*, *Billing & Invoices*, *Packages*.
  - On mobile, tabs render as a smooth horizontally scrollable chip rail with touch snap (`scroll-snap-type: x mandatory`).
  - Strictly preserves `DEC-01` (Staff cannot access Clinical Encounter Workspace; encounters remain `403`) and `DEC-07` (Medical attachments clinician-only `403`).

---

## 7. Deep Dive: Tab 5 — More (`/app/more`) & Permission Hub

Tab 5 opens the **More Menu** (implemented either as a dedicated page `/app/more` or a high-velocity full-height Bottom Sheet):

### 7.1 Grouped Navigation Hierarchy (Filtered by `effectiveAccess.modules`)
1. **Clinical & Practice Operations:**
   - Follow-Up Center (`/app/follow-ups`) — Gated by `modules.follow_up`
   - Clinic Packages & Installments (`/app/billing/packages`) — Gated by `modules.packages`
   - Billing, Invoices & POS (`/app/billing`) — Gated by `modules.billing`
   - Security Audit & Activity Logs (`/app/audit-logs`) — Gated by `modules.audit`
2. **Administration & Workforce Management (Admin / Owner Only):**
   - Staff & Team Management (`/app/admin/staff`)
   - Doctors & Verification (`/app/admin/doctors`)
   - Workforce Schedules (`/app/admin/schedules`)
   - Branch Management (`/app/admin/branches`)
   - Roles & Permissions Matrix (`/app/admin/roles`)
   - Management Reports (`/app/admin/reports`)
   - Clinic Settings & Preferences (`/app/admin/settings`, `/app/admin/preferences`)
   - Cryptographic Data Export (`/app/admin/exports`)
3. **Session & Context Management:**
   - Active Clinic Organization Switcher (if multi-tenant member)
   - Active Branch Switcher (if multi-branch access)
   - User Profile & Security Credentials
   - Single Canonical Log Out (`POST /logout`)
4. **Strict Module Exclusion Rules:**
   - **`Inventory` DOES NOT EXIST** in DENTRA V2 codebase (verified: only `PrivacyProcessingInventoryService` exists for DPA compliance). No fake inventory link will be rendered.
   - **Platform Super Admin Routes (`/app/platform/*`) ARE STRICTLY BARRED** from this menu.

---

## 8. Platform Super Admin Isolation (`system` / `is_platform_operator`)

Platform Super Admins govern system health, clinic provisioning, tenant subscriptions, and central OAuth integrations. They have **Zero PHI Access** and are completely isolated from clinic operational data.

### 8.1 Dedicated Platform Mobile Bottom Navigation
When `isPlatformOperator` is true, the clinic 5-tab bar is replaced with the **Platform 5-Tab Mobile Navigation**:
1. **Overview** (`/app/platform`) — System overview & tenant counts.
2. **Clinics** (`/app/platform/clinics`) — Clinic directory & branch status.
3. **Accounts** (`/app/platform/accounts`) — User account management & MFA resets.
4. **Monitoring** (`/app/platform/monitoring`) — Health probes, telemetry, and audit.
5. **More** (`/app/platform/settings`) — Support tickets, Xoftware X connection pairing, Platform settings, and sign-out.

**Isolation Invariant:** Clinic users never see Platform tabs; Platform operators never see Clinic tabs.

---

## 9. Full-Screen Workflows & UI Collision Avoidance

To prevent UI crowding and interactive collisions on mobile devices, certain workflows require **auto-hiding or docking the mobile bottom navigation bar**:

| Route / Viewport Context | Collision Risk | Bottom Nav State | Mitigation & Recovery |
| :--- | :--- | :---: | :--- |
| **Clinical Encounter Workspace**<br>(`/app/clinical/encounters/{visit}`) | **CRITICAL COLLISION:** Page has an existing 8-button floating sticky action toolbar (`#dccStickyToolbar` in `Workspace.tsx:1286`) | **AUTO-HIDDEN** (`hideBottomNav: true`) | Clinical Encounter displays a dedicated compact topbar with "Back to DCC" or "Complete Visit", giving full vertical space to charting and ledger |
| **Public Gateway & Auth Routes**<br>(`/login`, `/reset-password/*`) | Non-authenticated visitor pages | **HIDDEN** | Uses `PublicSiteLayout` (no bottom bar) |
| **Appointment Confirmation**<br>(`/confirm-appointment`) | Patient-facing public confirmation | **HIDDEN** | Minimal single-purpose layout |
| **Queue Public TV Display**<br>(`/display/{tenantSlug}/{branchSlug}`) | Full-screen kiosk display | **HIDDEN** | Kiosk display layout |
| **Modals, Drawers & Bottom Sheets**<br>(`Modal.tsx`, `Drawer.tsx`) | Layering conflict | **DOCKED UNDER** | Modals and Drawers render at `z-[1100]`, completely overlaying the `z-[1030]` bottom bar with backdrop dismissal |

---

## 10. Summary of Architectural Recommendations for Wave 2

1. **Implement `MobileBottomNav.tsx`:** Shared accessible component rendering either the Clinic 5-Tab Bar or Platform 5-Tab Bar based on `isPlatformOperator`.
2. **Introduce `/app/home` (`HomeController.php` + `Pages/Home/Index.tsx`):** Unified, role-aware mobile command center without modifying or risking existing desktop `/app/foundation` or `/app/staff/dashboard` test contracts.
3. **Enhance `AppShellLayout.tsx`:**
   - Integrate `MobileBottomNav` with safe-area padding (`pb-[calc(64px+env(safe-area-inset-bottom))]` on `<main>`).
   - Add `hideBottomNav?: boolean` prop for full-screen workflows.
4. **Preserve Desktop FullCalendar & Add Mobile Agenda View:** Mobile calendar defaults to Agenda/Day list with bottom sheet quick-view.
5. **Implement Native Pointer Gesture Bottom Sheet:** High-performance, zero-bundle-overhead sheet primitive for mobile interaction.
