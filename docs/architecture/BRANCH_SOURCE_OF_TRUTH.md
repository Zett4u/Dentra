# Architectural Decision Record: Multi-Tenant Branch Source of Truth & Dynamic Clinic Identity

**Status:** Approved & Implemented  
**Date:** 2026-11-21  
**Scope:** DENTRA V2 Core Architecture (Multi-Tenant & Multi-Branch)  
**Authoritative Management Route:** `/app/admin/branches`  

---

## 1. Executive Summary & Context

DENTRA V2 is a multi-tenant, multi-branch clinic management platform. A single clinic organization (tenant) may operate multiple physical branches (e.g., Makati Flagship, BGC Satellite), each having:
- Its own distinct physical address, contact telephone, and dedicated reply-to mailbox.
- Its own authoritative 7-day operating schedule, shift windows, break periods, and closed days (such as Sunday closures).
- Its own authoritative IANA timezone (e.g., `Asia/Manila`, `UTC`, `America/New_York`).
- Its own operational workforce allocations and appointment bookable windows.

### Problem Addressed
Previously, individual modules (billing, email templates, notification resolvers, and appointment schedulers) risked falling back to generic tenant defaults, browser timezones, hardcoded UTC+8 assumptions, or static clinic strings ("Dentra Manila Dental Center"). This created branch identity leakage, inconsistent appointment times across timezones, and scheduling conflicts where appointments could be booked when a physical branch was closed.

### Architectural Principle
**Operational Branch Management (`/app/admin/branches`) is the single canonical source of truth for each operational branch across DENTRA V2.** No secondary module may store or duplicate branch operational identity, schedules, or timezones.

---

## 2. Canonical Branch Configuration Schema

Each branch record (`branches` table) enforces the following canonical schema:

| Column / Attribute | Type | Requirement | Purpose |
|---|---|---|---|
| `name` | string | Required | Display name of the branch (e.g., "Makati Flagship Branch"). Used in dynamic clinic branding. |
| `address` | string | Required | Physical branch location. Rendered in patient receipts, email footers, and appointment summaries. |
| `phone` | string | Required | Official telephone contact. Injected into transactional SMS and email notifications. |
| `reply_to_email` | string | Required | Dedicated branch email mailbox for routing patient replies. |
| `timezone` | string(64) | Optional / Validated | Dedicated authoritative IANA timezone (e.g. `Asia/Manila`). Fallback: tenant timezone or `config('app.timezone')`. |
| `operating_hours` | JSON | Required | 7-day schedule matrix (`monday` through `sunday`) with `is_open`, `start`, `end`, `break_start`, and `break_end`. |
| `is_active` | boolean | Required | Operational status flag. Inactive branches cannot receive bookings or active queue operations. |

### Seven-Day Operating Matrix & Presets
Administrators configure schedules via `/app/admin/branches` using standard presets or customized daily hours:
- **Mon–Sat (9–6):** Monday–Saturday open 09:00–18:00 (break 12:00–13:00); Sunday closed all day.
- **Mon–Fri (9–5):** Monday–Friday open 09:00–17:00 (break 12:00–13:00); Saturday and Sunday closed all day.
- **All 7 Days (9–6):** Monday–Sunday open 09:00–18:00 (break 12:00–13:00).
- **Custom Day Overrides:** Each day independently supports opening time, closing time, break interval, or full-day closure (`is_open: false`).

---

## 3. Tenant & Branch Context Resolution

Every branch-dependent request or background job resolves its context through a secure, fail-closed pipeline:

```mermaid
flowchart TD
    Req[Incoming Request / Queued Job] --> AuthTenant[Resolve Authenticated TenantContext]
    AuthTenant --> BranchCheck{Branch Belongs to Tenant?}
    BranchCheck -- No --> Reject403[403 Cross-Tenant Forbidden / Security Audit Log]
    BranchCheck -- Yes --> SetBranch[Activate BranchContext]
    SetBranch --> ResolveConfig[Resolve Canonical Branch Config]
    ResolveConfig --> Ops[Execute Operation with Authoritative Timezone & Schedule]
```

### Security & Cross-Tenant Isolation Rules
1. **No Arbitrary Branch ID Acceptance:** Requests providing `branch_id` must have tenant ownership verified before binding. Cross-tenant access attempts immediately fail-closed and log security violations.
2. **Context Persistence in Background Jobs:** Queued jobs (such as reminder dispatchers or statement generators) must serialize `tenant_id` and `branch_id` explicitly. Jobs reconstitute `TenantContext` and `BranchContext` before processing, guaranteeing they never execute under generic or foreign tenant parameters.
3. **Historical Integrity:** When an invoice, clinical visit, or appointment belongs to Branch A, reports and receipts for that record continue to resolve Branch A even if the acting user currently has Branch B selected in their UI dropdown.

---

## 4. Authoritative Branch Timezone Architecture

To eliminate timezone inconsistencies and hardcoded offsets, DENTRA V2 enforces the following hierarchy:

1. **Active Branch Timezone:** `$branch->getTimezone()` returns `$branch->timezone` (validated IANA identifier).
2. **Tenant Timezone Fallback:** If the branch has no specific timezone, `$branch->tenant->timezone` is resolved.
3. **System Fallback:** If neither is present, `config('app.timezone', 'Asia/Manila')` is applied.

### Rules of Operation
- **No Client/Browser Timezone Truth:** Browser timezones are treated as presentation hints only. Scheduling validity, appointment slots, and operational hours are calculated exclusively in the branch's authoritative IANA timezone.
- **No Manual Offset Arithmetic:** Manual hour addition or subtraction (e.g. `subHours(6)`) is strictly forbidden. All operations utilize PHP `Carbon::setTimezone($branchTimezone)`.
- **Absolute UTC Database Storage:** Timestamps (`scheduled_at`, `occurred_at`, `created_at`) are persisted in standard UTC in the database, while user inputs (e.g. "2026-12-01 10:00") are parsed within the authoritative branch timezone before conversion to UTC.
- **Date-Only Separation:** Calendar dates (`visit_date`, `appointment_date` in `Y-m-d` format) are stored without timezone shifts to prevent date flipping across boundaries.

---

## 5. Dynamic Email Identity & Reply-To Routing

Patient-facing communications dynamically bind their identity to the originating operational branch:

```mermaid
flowchart LR
    Origin[Transaction / Booking Branch] --> Identity[ClinicEmailIdentityResolver]
    Identity --> SenderName["Sender Name: '{Clinic Name} — {Branch Name}'"]
    Identity --> FromAddr["From: config('mail.from.address') (Verified Provider)"]
    Identity --> ReplyTo["Reply-To: branch.reply_to_email"]
    Identity --> BranchDetails["Footer: Branch Address, Phone & Working Hours"]
```

### Identity Resolution Rules
1. **Dynamic Sender Name:** Formatted as `"{Clinic Name} — {Branch Name}"` (e.g. `Dentra Dental — BGC Satellite Branch`). This ensures patients recognize which physical clinic location is contacting them without exposing staff personal names.
2. **Verified Provider From Address:** The `From:` header always uses the domain-verified SES/Mailgun address (`config('mail.from.address')`) to guarantee SPF, DKIM, and DMARC alignment.
3. **Dedicated Reply-To Routing:** Replies are directed to the branch's `reply_to_email` (e.g. `bgc@dentra.ph`). If unconfigured, it safely falls back to the tenant's primary `reply_to_email`. Staff personal email addresses are never exposed.
4. **Authoritative Timestamp Formatting:** Email labels (e.g. `$appointment->scheduled_at`) are converted into the branch timezone before string formatting:
   ```php
   $tz = $appointment->branch?->getTimezone() ?? 'Asia/Manila';
   $dateLabel = $appointment->scheduled_at->copy()->setTimezone($tz)->format('F j, Y (l)');
   ```

---

## 6. Doctor & Branch Operating Hours Co-Validation

Appointments cannot be booked when a clinic branch is physically closed, regardless of doctor availability. 

DENTRA V2 co-validates doctor shifts against the physical branch schedule:

$$\text{Bookable Slots} = \big(\text{Branch Operating Window} \cap \text{Doctor Shift Window}\big) \setminus \big(\text{Branch Breaks} \cup \text{Doctor Lunch Breaks} \cup \text{Existing Appointments}\big)$$

### Availability Resolution Matrix (`DentistAvailabilityService`)
1. **Branch Closed Days:** If `$branch->isDayOpen($dayCode)` is `false`, the day is marked unbookable immediately (`is_working_day => false, reason => 'branch_closed', slots => []`).
2. **Window Intersection:**
   - Effective Opening = $\max(\text{Branch Open Time}, \text{Doctor Shift Start})$
   - Effective Closing = $\min(\text{Branch Close Time}, \text{Doctor Shift End})$
3. **Break Interval Exclusion:**
   - Both doctor lunch breaks and branch break periods are excluded from candidate appointment slots.
4. **Transactional Guardrails (`CreateAppointmentAction` & `RescheduleAppointmentAction`):**
   - Bookings on branch closed days are rejected with HTTP 409 `BRANCH_CLOSED_ON_DAY`.
   - Bookings outside branch operating hours are rejected with HTTP 409 `OUTSIDE_BRANCH_OPERATING_HOURS`.
   - Bookings during branch break periods are rejected with HTTP 409 `BRANCH_BREAK_CONFLICT`.

---

## 7. Verification & Automated Test Coverage

The multi-tenant branch architecture is verified by comprehensive feature test suites:

- **`tests/Feature/Admin/BranchSourceOfTruthTest.php`**
  - Multi-branch identity test (BGC Satellite vs Makati Flagship with independent addresses, phones, reply-to routing, operating schedules, and timezones).
  - Operating hours co-validation test (rejection of bookings on closed Sundays, outside operating hours, during break periods, and generation of intersected availability slots).
  - Tenant isolation and cross-tenant boundary security test.
  - Branch lifecycle CRUD test verifying IANA timezone persistence.
- **`tests/Feature/Admin/ClinicAdminConsolidationAndTimezoneTest.php`**
  - Verification of unified administrative routing and branch timezone serialization.
- **Frontend Verification:**
  - TypeScript compilation: 0 errors (`tsc --noEmit -p .`).
  - Unit & Integration Test Suite: 23 test suites, 174 tests passing (`npm test`).
