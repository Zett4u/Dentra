# Role and Branch Access Matrix (Phase 8)

**Milestone:** DENTRA V2 — Mobile UI Finalization, Admin Overview & Clinic Operations Mode Integration  
**Date:** 2026-11-22  
**Status:** COMPLETE & VERIFIED  

---

## 1. Multi-Role Enterprise Access Architecture

DENTRA V2 strictly enforces tenant isolation and capability-based authorization. Access rights are computed server-side via `CapabilityResolverService` and projected into the client session. The table below outlines effective navigation tabs and module access across roles and Operations Modes:

### 1.1 Mobile Bottom Navigation Tabs Matrix

| Role | Operations Mode | Tab 1 (Home) | Tab 2 | Tab 3 | Tab 4 | Tab 5 (More) |
|---|---|---|---|---|---|---|
| **Org Owner / Admin** | `team_based` | Home (`/app/admin`) | — | — | — | More (`/app/more`) |
| **Org Owner / Admin** | `solo_practice` | Home (`/app/admin`) | Calendar (`/app/calendar`) | Workspace (`/app/dcc`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Org Owner / Admin** | `custom` (clinical) | Home (`/app/admin`) | Calendar (`/app/calendar`) | Workspace (`/app/dcc`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Org Owner / Admin** | `custom` (admin only) | Home (`/app/admin`) | — | — | — | More (`/app/more`) |
| **Branch Admin** | `team_based` | Home (`/app/admin`) | — | — | — | More (`/app/more`) |
| **Branch Admin** | `solo_practice` | Home (`/app/admin`) | Calendar (`/app/calendar`) | Workspace (`/app/dcc`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Doctor (Verified)** | Any | Home (`/app/home`) | Calendar (`/app/calendar`) | Workspace (`/app/dcc`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Receptionist / Staff** | Any | Home (`/app/home`) | Calendar (`/app/calendar`) | Workspace (`/app/staff/dashboard`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Dental Assistant** | Any | Home (`/app/home`) | Calendar (`/app/calendar`) | Workspace (`/app/staff/dashboard`) | Patients (`/app/patients`) | More (`/app/more`) |
| **Platform Operator** | Platform Console | Overview (`/app/platform`) | Clinics (`/app/platform/clinics`) | Accounts (`/app/platform/accounts`) | Monitoring (`/app/platform/monitoring`) | More (`/app/platform/settings`) |

---

## 2. Module Capability Matrix

| Module / Route | Admin (`team_based`) | Admin (`solo_practice`) | Doctor (Verified) | Reception / Staff | Platform Operator |
|---|---|---|---|---|---|
| **Admin Overview (`/app/admin`)** | Full Access | Full Access | No Access (403) | No Access (403) | No Access (Dedicated `/app/platform`) |
| **Workforce Management (`/app/admin/workforce`)** | Full Access | Full Access | Read-Only Schedules | View Rosters | Dedicated Platform Accounts |
| **Branch Configuration (`/app/admin/branches`)** | Full Access | Full Access | No Access | No Access | Dedicated Platform Clinics |
| **Clinic Settings & Mode (`/app/admin/settings`)** | Full Access | Full Access | No Access | No Access | System Governance |
| **Doctor Command Center (`/app/dcc`)** | Read via Reports | Full Operational Override | Full Clinical Access | No Access | Zero PHI Access |
| **Live Queue & Intake (`/app/staff/dashboard`)** | View & Oversee | Full Operational Override | View Queue Status | Full Intake & Call Access | Zero PHI Access |
| **Patient Records (`/app/patients`)** | View & Audit | Full Access | Patient Encounter Chart | Demographic & Insurance Intake | Zero PHI Access |
| **Calendar Scheduling (`/app/calendar`)** | View & Reschedule | Full Booking & Override | Personal & Clinic Schedule | Book, Check-in, Reschedule | Zero PHI Access |
| **POS Billing & Invoicing (`/app/billing`)** | Full Management | Full Billing Access | Read Invoices | Collect Payments & Issue Slips | Zero Financial Records |
| **Audit Logs (`/app/audit-logs`)** | Full Access | Full Access | No Access | No Access | Platform Audit Log |

---

## 3. Branch Context Switching & Recomputation

1. When a user switches branch (`/app/context/switch-branch`):
   - The session updates `active_branch_id`.
   - `NavigationCapabilityModel` resolves the new branch's role, operational preset, and `operations_mode`.
   - The client receives updated `SharedInertiaProps.branch` and `effectiveAccess`.
   - `resolveMobileTabs()` re-evaluates the tab array instantaneously without full page reload.
   - Cache isolation prevents cross-branch entitlement leakage.
