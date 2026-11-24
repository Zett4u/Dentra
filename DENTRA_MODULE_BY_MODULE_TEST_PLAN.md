# DENTRA V2 — Module-by-Module Sequential QA Test Plan

**Date**: 2026-11-24  
**Scope**: Complete sequential end-to-end validation across Stages A through E, 6 viewports (`360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900`), and Flows 1–8 of the DENTRA <-> Xoftware X integration contract.

---

## 1. Execution Order & Dependency Graph

Modules are tested sequentially in strict dependency order so that upstream identity, entitlement, and clinical records feed downstream billing, receipt, and follow-up modules:

```
Stage A (Identity, OIDC PKCE S256, Tenant/Branch Context, RBAC, Dentist Verification, Subscription Entitlements)
   │
   ▼
Stage B (Organization Operations: Home Dashboards, Workforce Management, Staff/Invitations/Matrix/Roles, Branches, Settings)
   │
   ▼
Stage C (Clinical Operations: Patient Directory & Profile, Dentist Assignment, Calendar & Appointments, Reception & Queue, Walk-Ins, DCC, Clinical Encounter, SOAP Notes, Odontogram, Treatment Ledger)
   │
   ▼
Stage D (Financial Operations: Billing Hub, Formal Invoicing, Package Enrollment & Installments, Payment Collection, Receipt Generation/Print/Email, Void & Refund)
   │
   ▼
Stage E (Follow-Up Center, Reminders/Notifications, Reports & Analytics, Data Export, Audit Trail, Platform Administration)
```

---

## 2. Standard 10-Dimension Inspection Protocol Per Module

Every module is evaluated across all 10 required dimensions:

1. **Access & Authorization**: Unauthenticated -> login redirect; wrong role -> 403/hidden action; unverified dentist -> blocked from clinical execution in `team_based` mode; All-in-One Admin (`solo_practice`) -> full clinical + admin execution; wrong subscription tier -> upgrade gate (`clinic_billing` on Starter vs Pro); cross-tenant/cross-branch -> 403/404 isolation.
2. **Routing & Navigation**: Direct URL load, sidebar navigation, mobile bottom nav / More menu, breadcrumbs, back navigation, refresh stability.
3. **Interactive Elements**: Every primary CTA, filter chip, search input, tab switch, modal/drawer trigger, dropdown menu, and confirmation dialog.
4. **Form & Input Behavior**: Required field validation, invalid format rejection, double-submit prevention, keyboard navigation (`Escape` closes modals), focus visibility.
5. **CRUD & State Persistence**: Create, read, update, archive/void/cancel, and hard page refresh persistence against MySQL.
6. **Workflow Hand-Offs**: End-to-end state propagation (e.g., Walk-In Intake -> Queue Ticket -> DCC Call Next -> Clinical Encounter -> Treatment Ledger -> Complete Visit -> Billing Invoice -> Payment Receipt -> Follow-Up Center).
7. **Financial & Clinical Integrity**:
   - **Invariant 1**: $\text{Amount Paid} = \sum \text{Verified Payment Transactions} - \sum \text{Refund/Void Transactions}$.
   - **Invariant 2**: Completing a visit or enrolling in an installment package NEVER automatically records a payment without explicit user opt-in.
   - **Invariant 3**: Signed SOAP notes and completed ledger procedures lock against silent edits and require audited amendments.
8. **Responsive Layout Matrix**:
   - `360x800` (Small Android)
   - `390x844` (iPhone 13/14/15)
   - `430x932` (Large Mobile / Pro Max)
   - `768x1024` (Tablet Portrait)
   - `1024x768` (Tablet Landscape / Compact Laptop)
   - `1440x900` (Standard Desktop)
   - Checks: Zero horizontal page overflow (`scrollWidth <= clientWidth`), touch targets $\ge 44\text{px}$ on mobile, mobile card layouts where specified (e.g., Workforce Directory).
9. **UX/UI Design System Compliance**: Brand navy `#122a50`, clinical teal `#0d9488`, emerald `#059669`, tabular numerals for financial figures, clear status badges.
10. **Runtime & Accessibility Hygiene**: Zero uncaught `pageerror` exceptions, zero unexpected `500` server errors, accessible dialog roles (`role="dialog"`, `aria-modal="true"`), and labeled controls.

---

## 3. Module-by-Module Test Cases

### Stage A — Identity & Access Foundations
- **TC-A1**: Unauthenticated access to `/app/*` redirects to `/login`; `/login` renders clean OIDC gateway and local dev session entry without console errors.
- **TC-A2**: OAuth PKCE S256 redirect (`/auth/xoftware-redirect`) generates `code_challenge_method=S256` and state; callback provisions/updates user, tenant, branch, and subscription.
- **TC-A3**: Subscription Plan Resolution (`DatabaseEntitlementResolver` + `CentralEntitlementClient`):
  - `starter` / `clinic-starter`: Enables clinical workspace, appointments, queue, patients, odontogram, ledger; gates `clinic_billing` (`/app/billing` returns 403 `PLAN_UPGRADE_REQUIRED`).
  - `pro` / `clinic-pro`: Unlocks `clinic_billing`, `multi_branch`, `advanced_analytics`, `audit_trail`, `staff_matrix`, `packages`.
- **TC-A4**: Dentist Verification & All-in-One Access Mode (`solo_practice` vs `team_based`):
  - Verified Dentist in `team_based`: Full access to DCC, Clinical Workspace, Odontogram, SOAP Notes, Treatment Ledger, Appointments, Patients, Follow-Up.
  - Unverified Dentist in `team_based`: Restricted from clinical execution (`CompleteClinicalEncounterAction`, `SaveToothConditionAction`).
  - Admin/Owner in `solo_practice` (All-in-One Mode): Full clinical + administrative execution without role errors.

### Stage B — Organization Operations
- **TC-B1**: Home Dashboard (`/app/home`) & Mobile More Menu (`/app/more`) across all 6 viewports.
- **TC-B2**: Workforce Management (`/app/admin/workforce`):
  - Mobile (`360x800`, `390x844`, `430x932`): Card layout (no horizontal table overflow), compact tab bar (`Staff`, `Invitations`, `Matrix`, `Roles`), `Profile` button + `...` menu (`Configure Shifts / Schedule`, `Doctor Credentials & Verification`, no duplicate `Edit Profile` item, no redundant yellow `Owner` badge under name).
  - Invitations tab: Search bar and status filter in the same row; mobile shows `All`, `Pending`, `More` (opens Preference Sheet); desktop shows inline filter buttons (`All`, `Pending`, `Accepted`, `Revoked`, `Expired`).
  - Roles tab: `Download Role Guide PDF` generates a 1-page landscape PDF Print view.
- **TC-B3**: Branches (`/app/admin/branches`), Settings/Preferences (`/app/admin/preferences`), and Packages & Service Catalog (`/app/admin/packages-services`).

### Stage C — Clinical Operations
- **TC-C1**: Patient Directory (`/app/patients`), Registration (`POST /app/patients`), and Patient Profile Workspace (`/app/patients/{id}`) across all 7 tabs (`Overview`, `Appointments`, `Index Card / Ledger`, `Billing`, `Packages`, `Documents`, `Timeline`).
- **TC-C2**: Appointment Calendar (`/app/calendar`), Slot Availability, Fixed-Hour & Open-Time Booking, Reschedule, Confirmation, and Start Visit.
- **TC-C3**: Reception Dashboard (`/app/reception`), Walk-In Intake (`POST /app/walk-ins`), Queue Ticket Lifecycle, and Doctor Command Center (`/app/dcc`) — verifying the duplicate inline `+ Walk-In` button is removed from the Pending Walk-ins card header while the floating `+` action button works.
- **TC-C4**: Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`):
  - SOAP Notes auto-save, optimistic locking, and clinical sign & lock.
  - Odontogram tooth condition charting and history.
  - Digital Index Card (Treatment Ledger) procedure authoring, net fee calculation, and role-based fee-tampering protection.
  - Complete Visit Modal (`CompleteVisitModal.tsx`): Verify `Collect Treatment Fee Payment` and `Collect Package / Subscription Payment` checkboxes are **unchecked by default** and completing a visit without checking them records **`₱0.00` paid** and **`show_receipt = false`**.

### Stage D — Financial Operations
- **TC-D1**: Financial Incident Suite (Tests A through J) verifying `INV-20261124-0001` root cause elimination.
- **TC-D2**: Billing Hub (`/app/billing`) KPI strip, status/source filtering, CSV export, and Package Enrollment / Installment tracking.
- **TC-D3**: Formal Invoice View & BIR Official Receipt Document (`/app/billing/invoices/{id}`):
  - Unpaid `₱30.00` invoice displays `UNPAID`, `Paid: ₱0.00`, `Balance Due: ₱30.00`.
  - Partial `₱10.00` payment updates invoice to `PARTIALLY PAID`, `Paid: ₱10.00`, `Balance Due: ₱20.00`.
  - Remaining `₱20.00` payment updates invoice to `PAID`, `Paid: ₱30.00`, `Balance Due: ₱0.00`.
  - Void / Refund (`POST /app/billing/invoices/{id}/void`) marks invoice `VOIDED`, creates immutable refund `PaymentTransaction`, and restores linked ledger/package balance.

### Stage E — Follow-Up, Reporting, Exports, Audit & Platform Admin
- **TC-E1**: Follow-Up Center (`/app/follow-ups`) tabs, status updates, reminder dispatch, and availability invites.
- **TC-E2**: Admin Reports (`/app/admin/reports`), Data Portability Exports (`/app/admin/exports`), and Security Audit Logs (`/app/audit-logs`).
- **TC-E3**: Platform Operator Control Center (`/app/platform`, `/app/platform/clinics`, `/app/platform/accounts`, `/app/platform/monitoring`, `/app/platform/settings`) — verifying strict PHI boundary and accurate clinic subscription display.
