# 03 — Stage 8 Home Command Center, More Route & Data Contract Specification

- **Author:** `s8-be-home-more` (Stage 8 Wave 2A Backend Home Command Center, More Route, Safe-Area Viewport & Manifest Engineer)
- **Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinical Platform)
- **Date:** `2026-11-19` (UTC+8)
- **Status:** Canonical Backend Contract & Architecture Specification

---

## 1. Executive Summary & Architecture Overview

Stage 8 Wave 2A establishes the backend foundation for DENTRA V2's mobile-first command navigation:
1. **Home Command Center (`GET /app/home`, named `app.home`):** Serves as Tab 1 in the 5-tab mobile bottom navigation bar. It is a strictly role-partitioned, real-database-backed operational hub providing zero-PHI summaries, actionable reminders, upcoming appointments, and queue status.
2. **More Menu Hub (`GET /app/more`, named `app.more`):** Serves as Tab 5 in the 5-tab mobile bottom navigation bar. It provides structured access to secondary practice modules (Follow-Up Center, Billing, Packages, Audit Logs) and administrative workspaces (Staff, Doctors, Schedules, Branches, Roles, Reports, Settings, Exports) strictly gated by `effectiveAccess.modules` and user capabilities.
3. **Safe-Area Viewport & Web Manifest (`QC-SEC-01`):**
   - Configured `resources/views/app.blade.php` with `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` to eliminate viewport letterboxing and respect mobile safe-area insets (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`).
   - Sanitized `public/manifest.json` setting `"start_url": "/"` (replacing the previous route `/app/calendar`), ensuring unauthenticated standalone web app launches route through the canonical gateway and authenticate properly.
4. **Desktop Preservation & Zero Regressions:** All existing desktop routes (`/app/foundation`, `/app/staff/dashboard`, `/app/dcc`, `/app/calendar`, `/app/patients`, `/app/platform`) remain completely untouched.

---

## 2. Route & Middleware Pipeline

Both endpoints are registered under the authenticated clinical application group in [`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php):

```php
Route::middleware(['auth', 'tenant.context', 'branch.context', 'operational.access'])
    ->prefix('app')
    ->group(function () {
        // Stage 8 Mobile Navigation & Command Center
        Route::get('/home', [MobileHomeController::class, 'index'])->name('app.home');
        Route::get('/more', [MobileHomeController::class, 'more'])->name('app.more');
        ...
    });
```

### Security & Context Invariants
1. **Authentication & Multi-Tenant Context:** Handled by `auth`, `tenant.context`, and `branch.context`. All data access queries are scoped by `tenant_id = $tenantId` and `branch_id = $branchId`.
2. **Platform Super Admin Isolation:** If an authenticated Platform Operator (`is_platform_operator: true` or `role === 'system'`) accesses `/app/home` or `/app/more`, they are immediately redirected to `route('app.platform.index')`. Zero PHI or tenant clinical records are ever exposed to platform operators.
3. **Non-Cacheable Response Headers:** Protected by `HandleInertiaRequests` middleware which injects:
   ```http
   Cache-Control: no-store, no-cache, must-revalidate, private
   Pragma: no-cache
   ```
4. **Sargable Database Indexing:** All date queries strictly utilize indexed date columns without wrapping functions:
   - `where('appointment_day', $today)` on `appointments` table
   - `where('queue_date', $today)` on `queue_tickets` table
   - `where('arrival_day', $today)` on `walk_in_intakes` table
   - `whereBetween('recorded_at', [$todayStartUtc, $todayEndUtc])` on `payment_transactions` table
   - `whereBetween('completed_at', [$todayStartUtc, $todayEndUtc])` on `patient_visits` table
   - **ZERO `whereDate()` calls are used**, eliminating full-table scans.

---

## 3. Home Command Center Contract (`/app/home`)

`MobileHomeController::index(Request $request)` passes a single prop `homeData` to `Inertia::render('Home/Index', ['homeData' => $homeData])`.

### 3.1 Greeting Context (`greetingContext`)

| Property | Type | Description | Example |
| :--- | :--- | :--- | :--- |
| `dateLabel` | `string` | Localized full date for active branch timezone | `"Thursday, November 19, 2026"` |
| `isoDate` | `string` | Sargable ISO date (`YYYY-MM-DD`) | `"2026-11-19"` |
| `timezone` | `string` | Active branch or tenant timezone | `"Asia/Manila"` |
| `role` | `string` | Effective operational role | `"doctor" \| "staff" \| "dental_assistant" \| "admin" \| "org_owner"` |
| `branchName` | `string` | Current branch location name | `"Downtown Dental Center"` |
| `tenantName` | `string` | Active clinic organization name | `"Apex Dental Group"` |
| `workspaceRoute` | `string` | Role-aware primary clinical workspace URL | `"/app/dcc"` or `"/app/staff/dashboard"` or `"/app/foundation"` |
| `workspaceLabel` | `string` | Human-readable label for workspace | `"Doctor Command Center"` or `"Reception & Queue"` |

### 3.2 Role-Partitioned Summary Metrics & Cards

Data is strictly role-partitioned at the database layer. No user receives metrics outside their authorization boundary:

#### A. Doctor (Verified/Unverified, Non-Admin)
- **`todayAppointments` (`my_appointments`):** Total active appointments assigned to the logged-in doctor today (`dentist_user_id = $userId`).
- **`myQueue` (`my_queue`):** Doctor's own queue tickets in `waiting` or `current` state today.
- **`openVisits` (`open_encounters`):** Active or incomplete clinical encounters where the logged-in doctor is the treating physician today.
- **`pendingConfirmations` (`pending_confirmations`):** Own upcoming appointments requiring patient response (`pending_confirmation` or `needs_reschedule`).
- **Invariant:** **ZERO revenue, payments, or clinic financial figures are included.**

#### B. Staff & Dental Assistant
- **`todayAppointments` (`branch_appointments`):** Total branch appointments scheduled today.
- **`waitingQueue` (`waiting_queue`):** Total patients currently checked in and waiting in the branch queue.
- **`todayWalkIns` (`today_walkins`):** Total walk-in intakes recorded in the branch today.
- **`pendingConfirmations` (`pending_confirmations`):** Total upcoming branch appointments pending confirmation (if `appointments.view` or `reminders.view` is granted; `0` otherwise).
- **Invariant:** **ZERO clinical SOAP notes, diagnosis codes, or confidential doctor charts are exposed.**

#### C. Clinic Owner & Clinic Administrator (`org_owner`, `admin`, `branch_admin`)
- **`todayAppointments` (`branch_appointments`):** Total branch appointments scheduled today.
- **`waitingQueue` (`waiting_queue`):** Total patients waiting in branch lobby.
- **`completedVisits` (`completed_visits`):** Total clinical encounters marked completed today in the active branch.
- **`pendingConfirmations` (`pending_confirmations`):** Total branch appointments awaiting patient confirmation.
- **`todayCollected` (`today_collected`):** Total net settled payments recorded today from `payment_transactions` (clean numeric float, e.g. `14500.00`). Included **ONLY** if the clinic plan includes billing (`clinic_billing` or `billing`) and user has `billing.view` capability. `0.00` if no payments or unentitled.

### 3.3 Upcoming Appointments (`upcomingAppointments`)

Returns a maximum of `5` real upcoming appointments (`[]` if user lacks `appointments.view` capability):

| Property | Type | Description |
| :--- | :--- | :--- |
| `id` | `number` | Appointment ID |
| `patient_id` | `number` | Patient ID |
| `patient_name` | `string` | Safe patient full name (via `$patient->full_name`) |
| `scheduled_start_at` | `string \| null` | ISO 8601 start timestamp |
| `time_label` | `string` | Formatted local time e.g. `"10:30 AM"` or `"Open Time"` |
| `status` | `string` | Appointment status (`"confirmed"`, `"pending_confirmation"`, `"checked_in"`) |
| `dentist_name` | `string` | Formatted doctor name e.g. `"Dr. John Doe, DMD"` |
| `scheduling_type` | `string` | `"fixed_time"` or `"open_time"` |

- **Scope:** Filtered by `dentist_user_id = $userId` for doctors; branch-scoped for staff/admin.
- **Privacy Guarantee:** Never includes clinical SOAP notes, medical conditions, or diagnosis fields.

### 3.4 Actionable Real Reminders (`reminders`)

Provides a list of real actionable alerts based directly on live database state:
1. `unconfirmed_appointments`: Raised when pending confirmations exist. Routes to `/app/follow-ups`.
2. `queue_waiting`: Raised when patients are waiting in the queue. Routes to `/app/dcc` (for doctors) or `/app/staff/dashboard` (for staff).
3. `pending_invitations`: Raised for owners/admins when workforce invitations remain pending. Routes to `/app/admin/invitations`.
4. `unverified_credentials`: Raised for doctors whose PRC dental license is pending administrative verification.

### 3.5 Safe Recent Activity (`recentActivity`)

Returns a maximum of `5` safe, non-PHI operational events from `queue_tickets` or `appointment_status_histories`:

| Property | Type | Example |
| :--- | :--- | :--- |
| `id` | `string` | `"qt-42"` or `"ash-108"` |
| `label` | `string` | `"Called to Chair"`, `"Visit Completed"`, `"Checked In"`, `"Confirmed"` |
| `detail` | `string` | `"Queue Ticket #A01"` or `"Appointment #108"` (No patient names, no medical details) |
| `time` | `string` | `"02:15 PM"` |
| `timestamp` | `string` | ISO 8601 string |
| `statusBadge` | `string` | `"success" \| "primary" \| "warning" \| "info" \| "neutral"` |

---

## 4. More Route Contract (`/app/more`)

`MobileHomeController::more(Request $request)` passes `moreSummary` to `Inertia::render('More/Index', ['moreSummary' => $moreSummary])`.

### 4.1 Summary Counts (`counts`)
- `pendingFollowUpsCount` (`number`): Real count of open clinical follow-ups in the branch (responsible doctor scoped for doctors).
- `pendingInvitationsCount` (`number`): Real count of pending workforce invitations (admin/owner only; 0 for others).

### 4.2 Grouped Navigation Sections (`sections`)

Sections and items are strictly generated based on `effectiveAccess.modules` and user capabilities:

1. **`clinical_practice` (Clinical & Practice Operations):**
   - **Follow-Up Center:** Gated by `follow_up` feature + `reminders.view`. Displays dynamic `badge` with `pendingFollowUpsCount`.
   - **Billing & Invoices:** Gated by `billing` feature + `billing.view`.
   - **Clinic Packages:** Gated by `billing` feature + `billing.view`.
   - **Security & Audit Logs:** Gated by `reports.view` or admin status.
2. **`clinic_admin` (Clinic Administration — Admin / Owner Only):**
   - **Team & Workforce (`/app/admin/staff`):** Displays dynamic `badge` with `pendingInvitationsCount`.
   - **Doctors & Verification (`/app/admin/doctors`)**
   - **Workforce Schedules (`/app/admin/schedules`)**
   - **Branch Management (`/app/admin/branches`)**
   - **Roles & Permissions (`/app/admin/roles`)**
   - **Practice Reports (`/app/admin/reports`)**
   - **Clinic Settings (`/app/admin/settings`)**
   - **Cryptographic Data Export (`/app/admin/exports`):** Included only if `effectiveAccess->canExport()` is true.

### 4.3 Strict Exclusion Rules
- **Platform Super Admin routes (`/app/platform/*`) ARE STRICTLY BARRED.**
- **Non-existent modules (Inventory, Payroll, Insurance claims) ARE STRICTLY EXCLUDED.**

---

## 5. TypeScript Contract for Wave 2B Frontend Workers

Wave 2B engineers implementing `resources/js/Pages/Home/Index.tsx` and `resources/js/Pages/More/Index.tsx` must consume these exact TypeScript definitions:

```typescript
// =============================================================================
// Home Command Center Types (Tab 1 — /app/home)
// =============================================================================

export interface GreetingContext {
    dateLabel: string;
    isoDate: string;
    timezone: string;
    role: 'doctor' | 'staff' | 'dental_assistant' | 'admin' | 'org_owner';
    branchName: string;
    tenantName: string;
    workspaceRoute: string;
    workspaceLabel: string;
}

export interface SummaryCard {
    id: 'my_appointments' | 'my_queue' | 'open_encounters' | 'pending_confirmations' 
        | 'branch_appointments' | 'waiting_queue' | 'today_walkins' 
        | 'completed_visits' | 'today_collected';
    label: string;
    value: number;
    formattedValue?: string;
    unit?: string;
    icon: string;
    color: 'blue' | 'teal' | 'amber' | 'emerald' | 'indigo';
    route: string;
}

export interface UpcomingAppointment {
    id: number;
    patient_id: number;
    patient_name: string;
    scheduled_start_at: string | null;
    time_label: string;
    status: string;
    dentist_name: string;
    scheduling_type: 'fixed_time' | 'open_time';
}

export interface HomeReminder {
    id: 'unconfirmed_appointments' | 'queue_waiting' | 'pending_invitations' | 'unverified_credentials';
    title: string;
    description: string;
    count: number;
    severity: 'info' | 'warning' | 'urgent';
    actionLabel: string;
    actionRoute: string;
}

export interface RecentActivityItem {
    id: string;
    label: string;
    detail: string;
    time: string;
    timestamp: string;
    statusBadge: 'success' | 'primary' | 'warning' | 'info' | 'neutral';
}

export interface HomeData {
    greetingContext: GreetingContext;
    summaryCards: SummaryCard[];
    metrics: Record<string, number>;
    upcomingAppointments: UpcomingAppointment[];
    reminders: HomeReminder[];
    recentActivity: RecentActivityItem[];
}

export interface HomePageProps {
    homeData: HomeData;
}

// =============================================================================
// More Hub Types (Tab 5 — /app/more)
// =============================================================================

export interface MoreNavigationItem {
    id: string;
    label: string;
    href: string;
    icon: string;
    badge?: number | string | null;
    description?: string;
}

export interface MoreNavigationSection {
    id: 'clinical_practice' | 'clinic_admin';
    title: string;
    items: MoreNavigationItem[];
}

export interface MoreSummary {
    role: string;
    branchName: string;
    tenantName: string;
    counts: {
        pendingFollowUpsCount: number;
        pendingInvitationsCount: number;
    };
    sections: MoreNavigationSection[];
}

export interface MorePageProps {
    moreSummary: MoreSummary;
}
```

---

## 6. Implementation Verification Record

| Verification Item | Command / Check | Result | Standard |
| :--- | :--- | :---: | :--- |
| **PHP Syntax Check (Controller)** | `docker exec dentra-web php -l app/Http/Controllers/Web/MobileHomeController.php` | `PASS` (Exit 0) | Clean PHP 8.2 |
| **PHP Syntax Check (Routes)** | `docker exec dentra-web php -l routes/web.php` | `PASS` (Exit 0) | Clean PHP 8.2 |
| **Route Registration** | `docker exec dentra-web php artisan route:list \| grep -E "app/home\|app/more"` | `PASS` | `app.home` & `app.more` registered |
| **Safe-Area Viewport** | `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` | `PASS` | Mobile safe-area enabled |
| **Manifest Sanitization** | `public/manifest.json` `"start_url": "/"` | `PASS` | `QC-SEC-01` compliant |
| **Zero Regressions** | No existing routes, names, middleware, or desktop pages modified | `PASS` | Strict disjoint ownership |
