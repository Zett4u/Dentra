# DENTRA V2 Follow-Up Center: Gap Analysis & Implementation Architecture Plan

**Document Reference:** `docs/quality-control/followup-finalization/04-v2-gap-analysis-and-implementation-plan.md`  
**Author:** DENTRA Implementation Architect (`followup-v2-arch`)  
**Scope:** Comprehensive inspection of the DENTRA V2 Follow-Up Center (`/home/zendrick/projects/Clinic`), gap identification against the Legacy Clinic codebase (`/home/zendrick/projects/ProjectClinic - Copy`) and specification documents (`01-legacy-codebase-analysis.md`, `02-legacy-e2e-workflow.md`), exhaustive parity matrix, target data architecture, and phased implementation blueprint.  
**Date:** November 20, 2026  
**Status:** Approved Architectural Blueprint & Action Plan  

---

## 1. Executive Summary & Architectural Positioning

The **Follow-Up Center** is the central operational command hub for clinic front-desk staff, practice administrators, and attending dental practitioners. Its mission is to drive patient lifecycle retention, secure upcoming appointments, eliminate no-shows through timely multi-channel re-engagement, accelerate clinic cash flow via outstanding balance tracking, and streamline post-treatment clinical recall.

In the legacy PHP application (`ProjectClinic - Copy`), the Follow-Up Center (historically *Pending Confirmations Suite*) evolved into a robust 6-tab operational engine with:
1. Strict contextual row action menus and buttons that morph according to patient status;
2. An asymmetric Apple/iOS grouped table sheet (**Availability Review Drawer**) coupled to an appointment booking drawer;
3. Secure, stateless 64-character SHA-256 hashed public token flows for patient availability and confirmation;
4. 300ms-debounced real-time Server-Sent Events (SSE) synchronization.

In **DENTRA V2** (`/home/zendrick/projects/Clinic`), the Follow-Up Center was restructured in Phase 2 / Slice 6 into a tri-part dashboard:
- **Part A (Legacy Appointment & Patient Follow-Up Queue)**: Mirrors the 6 legacy tabs (`all`, `pending_confirmation`, `confirmed`, `inactive`, `with_balance`, `ready_to_schedule`).
- **Part B (Clinical Follow-Ups & Recalls)**: Enterprise clinical recall queue (`clinical_follow_ups`) managing post-treatment care, procedure recalls, and overdue intervals with doctor assignment and activity logs.
- **Part C (Transactional Email & Notification Delivery History)**: Tenant/branch-isolated audit log of all outbound transactional emails (`notification_deliveries`).

### 1.1 Key Architectural Findings & Deficiencies
While DENTRA V2 establishes a clean multi-tenant, multi-branch, HIPAA/DPA-compliant foundation with strong practitioner isolation (`DEF-S6-01`, `SEC-S6-05`, `SEC-S7-P1-07`) and subscription read-only mode protections, our architectural inspection reveals **critical functional and UI gaps in Part A**:
1. **Complete Absence of Patient Availability Infrastructure**: The legacy database table `patient_availability_invitations` and its associated public token submission endpoints (`patient_availability.php`, `patient_submit_availability.php`, `api/send_availability_invite.php`, `api/get_availability_request.php`) do not exist in DENTRA V2.
2. **Synthetic Fallback for `ready_to_schedule`**: Because the availability table is missing, V2's `FollowUpCenterController` synthetically populates `ready_to_schedule` with appointments having status `needs_reschedule` or `no_show`, failing to reflect actual patient availability submissions.
3. **Missing Availability Review Drawer**: Clicking "Review Availability" in V2 opens a generic inline modal with date pickers rather than the legacy Apple/iOS grouped table sheet that renders patient-submitted time preferences (Today Morning/Afternoon/Evening, Future Dates, Patient Notes) and locks the appointment creator to the selected slot.
4. **Action Button Miswiring in Frontend**:
   - In Confirmed rows, clicking **Remind** erroneously calls `handleResendConfirmation` (which posts to `/app/appointments/{id}/resend-confirmation`), dispatching a *confirmation* token email instead of an *appointment reminder* (`/app/appointments/{id}/remind`).
   - In With Balance rows, clicking **Send** also calls `handleResendConfirmation` rather than a dedicated payment reminder endpoint.
   - For debtor patients without appointments (synthetic negative ID `id = -patient_id`), the frontend condition `row.id > 0` disables all action buttons, preventing staff from taking any action.
5. **Missing Payment Reminder Backend Service**: DENTRA V2 lacks a payment reminder transactional email service, queue job, and API endpoint for notifying patients of outstanding ledger and package balances.
6. **Bulk Action Limitation**: V2 only implements bulk confirmation resend; bulk appointment reminders, bulk availability invites, and bulk payment reminders are missing.
7. **Secondary Filter Display Mismatch**: Legacy hides date filters on `inactive_missed` and `with_balance` tabs (which are patient-centric, not date-bound); V2 shows date filters unconditionally, causing debtor rows (`No Upcoming Appt`) to be filtered out when date filters are active.

---

## 2. Exhaustive Parity Matrix: Legacy vs DENTRA V2

The table below provides a comprehensive comparison between the legacy PHP implementation and current DENTRA V2 across all dimensions.

| Feature / Dimension | Legacy PHP Implementation (`ProjectClinic - Copy`) | Current DENTRA V2 (`Clinic`) | Parity Status | Required Architectural Action |
| :--- | :--- | :--- | :--- | :--- |
| **URL & Navigation** | `admin_pending_confirmations.php` / `staff_pending_confirmations.php` | `/app/follow-ups` (`FollowUpCenterController@index`) | **Full Parity** | URL and role routing are clean. |
| **Layout Paradigm** | Bootstrap 5 + custom CSS table & mobile agenda cards | Inertia React + Tailwind CSS + `DataTable` + `AppShellLayout` | **Full Parity** | Modern responsive design achieved. |
| **Tri-Part Architecture** | Single integrated queue (Appointments + Balance + Inactive + Availability) | Part A (Appointments), Part B (Clinical Recalls), Part C (Email History) | **Superior in V2** | Preserved & enhanced. |
| **Tab 1: All (`all`)** | Upcoming appointments with status `pending_confirmation`, `confirmed`, `transferred` | Upcoming appointments with status `pending_confirmation`, `confirmed`, `completed` | **Parity** | Filter logic matches. |
| **Tab 2: Pending (`pending`)** | Appointments with `status = 'pending_confirmation'`, `needs_confirmation_by = 'patient'` | Appointments with `status = 'pending_confirmation'` | **Full Parity** | Tab ID in V2 is `pending_confirmation`. |
| **Tab 3: Confirmed (`confirmed`)** | Appointments with `status = 'confirmed'` | Appointments with `status = 'confirmed'` | **Full Parity** | Query matches. |
| **Tab 4: Inactive / Missed (`inactive_missed`)** | Distinct patients with past `no_show` and **NO** upcoming active appointment. Joined with `patient_availability_invitations` | Appointments with status `no_show`, `cancelled`, `needs_reschedule`, or past pending | **Partial Gap** | Group by distinct patient; join with availability invite status. |
| **Tab 5: With Balance (`with_balance`)** | Patients with ledger balance > 0 (`treatment_plan_items`) or package balance > 0 (`patient_packages`) | Invoices with `balance_due > 0` + `patient_packages.remaining_balance > 0`, including debtor-only rows | **Substantial Parity** | Calculation is sound; debtor negative ID frontend handling is broken. |
| **Tab 6: Ready to Schedule (`ready_to_schedule`)** | Patients with `patient_availability_invitations.status IN ('submitted', 'reviewed')` and **NO** upcoming appointment | Synthetic fallback: any appointment with `status IN ('needs_reschedule', 'no_show')` | **CRITICAL GAP** | Implement `patient_availability_invitations` table & query. |
| **Tab Dynamic Counts** | `getFollowUpCounts()`: real-time counts across all 6 tabs in every response | `tabCounts`: calculated in controller across all 6 tabs | **Full Parity** | Real-time counts provided via Inertia props. |
| **Secondary Filter: Date** | `all`, `today`, `tomorrow`, `next_7_days`, `custom`. **Hidden on Inactive & Balance tabs** | `all`, `today`, `upcoming`, `overdue`, custom `date_from`/`date_to`. **Always visible** | **UI Gap** | Hide date filter when active tab is `inactive` or `with_balance`. |
| **Secondary Filter: Email Status** | `all`, `not_sent`, `sent`, `delivered`, `failed`, `pending` | `all`, `not_sent`, `sent`, `delivered`, `failed`, `bounced` | **Full Parity** | Preloads latest `NotificationDelivery`. |
| **Secondary Filter: Search** | Searches patient name, email, phone, chart number, doctor name | Searches patient name, chart number, doctor name, notes | **Full Parity** | Decrypts ciphertext post-filter. |
| **Secondary Filter: Doctor/Dentist** | Admin/Staff can filter by doctor; Doctor locked to self unless supervising | Practitioner selector; non-supervising doctor strictly locked (`SEC-S7-P1-07`) | **Full Parity** | Security compliance verified. |
| **Row Action: Confirm (Pending)** | Calls `api/appointment_confirm.php` (`action: 'confirm'`) | Calls `POST /app/appointments/{id}/confirm` | **Full Parity** | Works on desktop table & mobile chips. |
| **Row Action: Send (Pending)** | Calls `resend_appointment_confirmation.php` (creates token, queues email, 5s feedback) | Calls `POST /app/appointments/{id}/resend-confirmation` | **Full Parity** | Dispatches token & queues job. |
| **Row Action: Remind (Confirmed)** | Calls `api/send_appointment_reminder.php` | Calls `handleResendConfirmation` (BUG: sends confirmation token instead of reminder) | **CRITICAL BUG** | Wire to `POST /app/appointments/{id}/remind`. |
| **Row Action: Send (With Balance)** | Calls `api/send_payment_reminder.php` with `{patient_id}` | Calls `handleResendConfirmation` (BUG); fails on debtor rows (`id < 0`) | **CRITICAL BUG** | Implement `POST /app/follow-ups/payment-remind` and fix ID handling. |
| **Row Action: View Billing (Balance)** | Links to `patient_records_list.php?patient_id={id}&tab=billing` | Links to `/app/patients?patient_id={id}&tab=billing` | **Full Parity** | Deep link works. |
| **Row Action: Send Reminder / Invite (Inactive)** | Calls `api/send_availability_invite.php`; creates invitation record, emails link | Missing in V2; incorrectly calls `handleResendConfirmation` on appointment ID | **CRITICAL GAP** | Implement `POST /app/follow-ups/invite-patient`. |
| **Row Action: Review Availability (Ready/Inactive)** | Opens Apple/iOS grouped table sheet with slots, notes; opens locked editor | Opens generic inline modal with date inputs; no submitted preferences shown | **CRITICAL GAP** | Build `AvailabilityReviewDrawer` component. |
| **Row Action: Dismiss Availability (Ready)** | Calls `api/appointment_confirm.php` (`action: 'cancel_availability'`) | Missing in V2 | **Gap** | Implement `POST /app/follow-ups/availability/{id}/cancel`. |
| **Row Action: Reschedule** | Opens Reschedule Drawer with locked patient & doctor context | Opens Reschedule Modal with date/time pickers | **Full Parity** | Dispatches `PATCH /app/appointments/{id}/reschedule`. |
| **Row Action: Cancel** | Calls `api/appointment_confirm.php` (`action: 'cancel'`) | Opens Cancel Modal with reason textarea | **Full Parity** | Dispatches `POST /app/appointments/{id}/cancel`. |
| **Row Action: Patient Record** | Links to `patient_records_list.php?patient_id={id}` | Links to `/app/patients?patient_id={id}` | **Full Parity** | External link icon rendered. |
| **Bulk Action: Pending Confirmation** | Checkboxes + Floating bar -> `api/bulk_resend_confirmation.php` | Checkboxes + Floating bar -> `POST /app/follow-ups/bulk-resend` | **Full Parity** | Daily rate limit & 60s cooldown enforced. |
| **Bulk Action: Confirmed Reminders** | Floating bar -> iterates `api/send_appointment_reminder.php` | Missing in V2 | **Gap** | Implement bulk appointment reminder dispatch. |
| **Bulk Action: Inactive Invites** | Floating bar -> iterates `api/send_availability_invite.php` | Missing in V2 | **Gap** | Implement bulk availability invite dispatch. |
| **Bulk Action: Payment Reminders** | Floating bar -> iterates `api/send_payment_reminder.php` | Missing in V2 | **Gap** | Implement bulk payment reminder dispatch. |
| **Public Portal: Confirmation** | `confirm_appointment.php` / `patient_confirm_appointment.php` | `GET /confirm/{token}` / `POST /confirm/{token}` via `AppointmentTokenService` | **Full Parity** | Single-use token flow verified. |
| **Public Portal: Reschedule Request** | `patient_reschedule.php` with anti-cancellation policy | Supported via interactive reminder token actions (`/api/v1/actions/{token}`) | **Full Parity** | Tokenized reschedule supported. |
| **Public Portal: Availability Form** | `patient_availability.php` (Morning/Afternoon/Evening + Future Dates) | Missing in DENTRA V2 | **CRITICAL GAP** | Implement `/portal/availability/{token}` public route & view. |
| **Real-Time Data Sync** | Server-Sent Events (`queue_sse.php`) listening to queue/calendar updates (300ms debounce) | Manual page reload or Inertia partial reload (`router.reload`) | **UI Gap** | Add Laravel Echo / SSE event listener for real-time refresh. |
| **Multi-Branch Isolation** | N/A (Single-tenant legacy) | Strict branch scoping, patient branch assignment checks (`API-02`, `DEF-S6-01`) | **Superior in V2** | Multi-branch architecture compliant. |
| **Read-Only Subscription Guard** | N/A | Blocks all mutations with `SUBSCRIPTION_EXPIRED_READ_ONLY` (403) | **Superior in V2** | Fully verified in Slice 6 tests. |

---

## 3. Deep-Dive Gap Analysis

### 3.1 GAP-01: Missing `patient_availability_invitations` Table & Lifecycle
**Severity:** CRITICAL (Blocks Core Legacy Parity)  
**Legacy Reference:** `database/migrations/migrate_availability_invitations.sql`, `api/send_availability_invite.php`, `patient_availability.php`, `patient_submit_availability.php`.  
**Root Cause:** The `patient_availability_invitations` table was never migrated into DENTRA V2. As a consequence, inactive patient re-engagement and patient self-scheduling cannot function.

**Legacy Schema Blueprint:**
```sql
CREATE TABLE `patient_availability_invitations` (
  `invitation_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `patient_id` bigint(20) unsigned NOT NULL,
  `invited_by` bigint(20) unsigned DEFAULT NULL,
  `token_hash` varchar(64) NOT NULL,
  `expires_at` datetime NOT NULL,
  `status` enum('pending','submitted','reviewed','expired','cancelled') NOT NULL DEFAULT 'pending',
  `today_morning` tinyint(1) NOT NULL DEFAULT 0,
  `today_afternoon` tinyint(1) NOT NULL DEFAULT 0,
  `today_evening` tinyint(1) NOT NULL DEFAULT 0,
  `preferred_dates` json DEFAULT NULL,
  `patient_notes` text DEFAULT NULL,
  `submitted_at` datetime DEFAULT NULL,
  `reviewed_by` bigint(20) unsigned DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `used_at` datetime DEFAULT NULL,
  `revoked_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`invitation_id`),
  UNIQUE KEY `idx_token_hash` (`token_hash`),
  KEY `idx_patient_status` (`patient_id`, `status`),
  KEY `idx_expires_at` (`expires_at`)
);
```

**DENTRA V2 Target Schema (Multi-Tenant & Multi-Branch):**
In DENTRA V2, this table must include `tenant_id` and `branch_id` foreign keys, referencing `tenants(id)` and `branches(id)` with cascade/restrict semantics, and audit columns matching V2 standards.

---

### 3.2 GAP-02: `ready_to_schedule` Tab Query Mismatch
**Severity:** HIGH  
**V2 Code Reference:** `app/Http/Controllers/Web/FollowUpCenterController.php:123`
```php
'ready_to_schedule' => in_array($appt->status, ['needs_reschedule', 'no_show'], true),
```
**Root Cause:** Instead of querying patients who submitted availability, V2 erroneously marks any appointment with status `needs_reschedule` or `no_show` as `ready_to_schedule`.  
**Impact:** Patients who did not submit availability appear in the tab, while real patient availability submissions cannot be tracked or displayed.  
**Required Fix:** Replace the synthetic flag with a query on `patient_availability_invitations`:
```php
// Ready to Schedule: Active submitted/reviewed invitations where patient has NO upcoming active appointment
$readyToScheduleInvitations = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
    ->where('branch_id', $branchId)
    ->whereIn('status', ['submitted', 'reviewed'])
    ->whereNull('revoked_at')
    ->where('expires_at', '>', now())
    ->whereDoesntHave('patient.appointments', function ($q) use ($today) {
        $q->whereIn('status', ['pending_confirmation', 'confirmed'])
          ->where('appointment_day', '>=', $today);
    })
    ->with(['patient', 'invitedBy'])
    ->get();
```

---

### 3.3 GAP-03: Missing Availability Review Drawer & Appointment Pre-fill
**Severity:** HIGH  
**Legacy Reference:** `#availabilityReviewDrawer` in `includes/pending_confirmation_table.php`, `assets/js/appointment-followup.js:82000-111000`.  
**V2 Code Reference:** `resources/js/Pages/FollowUp/Index.tsx:636-680` (`openAvailabilityModal`).  
**Root Cause:** V2 implemented a simplistic modal with start/end time pickers that directly patches `/app/appointments/{id}/reschedule`. It completely lacks:
1. Retrieval of patient-submitted preferences (Today Morning 8AM-12PM, Afternoon 1PM-5PM, Evening 5PM-8PM, Future specific dates with time-of-day preferences, Patient notes).
2. The Apple/iOS grouped card interface with interactive slot selection.
3. Transitioning the availability invitation from `submitted` to `reviewed` with reviewer tracking.
4. Pre-filling and locking the Appointment Creator Drawer to the selected patient, attending doctor, and chosen date/time.

---

### 3.4 GAP-04: Button Wiring Bugs in Frontend (`Index.tsx`)
**Severity:** HIGH (Operational Failure)  
**V2 Code Reference:** `resources/js/Pages/FollowUp/Index.tsx:993-1014`, `1637-1666`.  
**Detailed Bug Tracing:**
```tsx
// Confirmed Row Action (Line 993-1002):
...(isRemindable ? [{
    key: 'remind',
    label: 'Remind',
    icon: <Send className="w-3.5 h-3.5" />,
    testId: `btn-remind-appt-${row.id}`,
    // BUG: Calls resend confirmation instead of appointment reminder!
    onSelect: () => handleResendConfirmation(row),
}] : []),

// With Balance Row Action (Line 1003-1014):
...(hasBalance && canSendBalance ? [{
    key: 'send_balance',
    label: 'Send',
    icon: <Send className="w-3.5 h-3.5" />,
    testId: `btn-send-balance-${row.id}`,
    // BUG: Calls resend confirmation instead of payment reminder!
    onSelect: () => handleResendConfirmation(row),
}] : []),
```
Furthermore, line 965 and line 1656 check:
```tsx
const canSendBalance = !isReadOnly && row.id > 0 && activeTab === 'with_balance';
```
For debtor patients who do not have an active appointment, the backend synthesizes `id = -((int) $debtor->id)`. Because `row.id < 0`, `canSendBalance` evaluates to **FALSE**, completely stripping the "Send" action button from all balance-only patients on desktop and mobile!

---

### 3.5 GAP-05: Missing Payment Reminder Service & Endpoints
**Severity:** HIGH  
**Legacy Reference:** `api/send_payment_reminder.php`.  
**Root Cause:** DENTRA V2's `TransactionalEmailService` handles appointment confirmations, appointment cancellations, appointment reminders, and clinical follow-up recalls, but has **no method** for sending payment reminders for outstanding invoice and package balances.  
**Required Fix:**
1. Add `dispatchPaymentReminderEmail(Patient $patient, float $balance, int $actorUserId)` in `TransactionalEmailService`.
2. Add route `POST /app/follow-ups/payment-remind` handled by `FollowUpCenterController::sendPaymentReminder`.
3. Support both appointment-linked patients and standalone debtor patients.
4. Enforce 24-hour rate limiting and idempotency key per patient per day.

---

### 3.6 GAP-06: Inactive / Missed Patient Cohort & Invitation Flow
**Severity:** MEDIUM-HIGH  
**Legacy Reference:** `api/fetch_pending_confirmations.php:7600-11400`, `api/send_availability_invite.php`.  
**Root Cause:**
1. In legacy, the Inactive tab groups distinct patients whose latest visit was a `no_show` and who have no future scheduled visits. In V2, `inactive` lists individual appointment rows.
2. In legacy, the button dynamically shows:
   - **Send Reminder** (or Invite): when no active invitation exists;
   - **Invite Sent** (Pending): when an invitation was dispatched and is awaiting patient action;
   - **Review Availability**: when the patient has submitted availability.
3. In V2, the action button is wired to `handleResendConfirmation`, which will fail on missed appointments because `resendConfirmation` checks for pending confirmation status.

---

### 3.7 GAP-07: Incomplete Bulk Actions
**Severity:** MEDIUM  
**Legacy Reference:** `assets/js/appointment-followup.js:62000-66000`, `112000-115000`.  
**Root Cause:** DENTRA V2 only has `bulkResendPendingConfirmations`. When users select checkboxes on other tabs, the bulk bar either offers no action or tries to execute confirmation resends.  
**Required Fix:**
- Tab `pending_confirmation` & `all`: Bulk Send Confirmations (`POST /app/follow-ups/bulk-resend`).
- Tab `confirmed`: Bulk Send Appointment Reminders (`POST /app/follow-ups/bulk-remind`).
- Tab `inactive`: Bulk Send Availability Invites (`POST /app/follow-ups/bulk-invite`).
- Tab `with_balance`: Bulk Send Payment Reminders (`POST /app/follow-ups/bulk-payment-reminders`).

---

### 3.8 GAP-08: Secondary Date Filter Display on Patient-Centric Tabs
**Severity:** MEDIUM (UI Mismatch)  
**Legacy Reference:** `assets/js/appointment-followup.js:9000-9500`.  
```javascript
// Toggle date filter visibility (not relevant for inactive/with_balance)
const dateFilterCol = document.getElementById('dateFilterCol');
if (dateFilterCol) {
    dateFilterCol.style.display = ['inactive_missed', 'with_balance'].includes(currentTab) ? 'none' : '';
}
```
**V2 Reality:** In `FollowUp/Index.tsx`, the `TableToolbar` renders the Date Filter dropdown unconditionally across all tabs. When a user selects "Today" or "Upcoming", debtor rows with `appointment_day = 'No Upcoming Appt'` fail the date match and vanish from the table.  
**Required Fix:** Dynamically suppress the date filter select in `TableToolbar` when `activeTab === 'with_balance'` or `activeTab === 'inactive'`.

---

### 3.9 GAP-09: Real-Time Synchronization via SSE / Broadcast
**Severity:** LOW-MEDIUM  
**Legacy Reference:** `assets/js/appointment-followup.js:115000-118000` (`queue_sse.php`, 300ms debounce).  
**V2 Reality:** DENTRA V2 has WebSocket / Broadcast infrastructure in place for appointments and queues, but `FollowUp/Index.tsx` does not subscribe to channel events. If a patient confirms their appointment or an admin reschedules in another tab, the Follow-Up Center remains stale until manual reload.

---

## 4. Target DENTRA V2 Technical Architecture & Database Design

### 4.1 Database Migration: `patient_availability_invitations`
Create migration `database/migrations/2026_01_01_000065_create_patient_availability_invitations_table.php`:

```php
<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_availability_invitations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('invited_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            
            // Secure 64-character SHA-256 token hash (never store raw token)
            $table->string('token_hash', 64)->unique();
            $table->timestamp('expires_at');
            
            $table->enum('status', ['pending', 'submitted', 'reviewed', 'expired', 'cancelled'])
                ->default('pending');
                
            // Today's immediate availability choices
            $table->boolean('today_morning')->default(false);
            $table->boolean('today_afternoon')->default(false);
            $table->boolean('today_evening')->default(false);
            
            // Future date availability preferences JSON array:
            // [{"date": "2026-11-25", "time_of_day": "morning"|"afternoon"|"evening"|"any"}]
            $table->json('preferred_dates')->nullable();
            
            $table->text('patient_notes')->nullable();
            $table->timestamp('submitted_at')->nullable();
            
            $table->foreignId('reviewed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            
            $table->timestamp('used_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            
            $table->timestamps();
            
            $table->index(['tenant_id', 'branch_id', 'status']);
            $table->index(['tenant_id', 'patient_id', 'status']);
            $table->index(['expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patient_availability_invitations');
    }
};
```

---

### 4.2 Eloquent Model: `PatientAvailabilityInvitation`
Location: `app/Models/PatientAvailabilityInvitation.php`
- Scopes: `scopeActive()`, `scopeSubmitted()`, `scopePending()`.
- Relations: `belongsTo(Tenant::class)`, `belongsTo(Branch::class)`, `belongsTo(Patient::class)`, `belongsTo(User::class, 'invited_by_user_id')`, `belongsTo(User::class, 'reviewed_by_user_id')`.
- Methods: `isExpired(): bool`, `markSubmitted(...)`, `markReviewed(...)`, `revoke(...)`.

---

### 4.3 Domain Service: `PatientAvailabilityService`
Location: `app/Domains/Appointment/Services/PatientAvailabilityService.php`
Responsibilities:
1. `createInvitation(Patient $patient, int $invitedByUserId, int $tenantId, int $branchId): array`:
   - Revokes any pending unexpired invitations for this patient.
   - Generates 32 random bytes -> 64-character hex raw token.
   - Computes `hash('sha256', $rawToken)`.
   - Sets 7-day expiration (`now()->addDays(7)`).
   - Returns `['invitation' => $invitation, 'raw_token' => $rawToken, 'url' => $publicUrl]`.
2. `verifyToken(string $rawToken): ?PatientAvailabilityInvitation`:
   - Validates SHA-256 hash against database.
   - Checks expiry and revocation.
3. `submitAvailability(PatientAvailabilityInvitation $invitation, array $preferences, ?string $notes): PatientAvailabilityInvitation`:
   - Validates slot payloads.
   - Sets `status = 'submitted'`, `submitted_at = now()`.
   - Triggers internal notification to clinic staff/doctor.
4. `markReviewed(PatientAvailabilityInvitation $invitation, int $reviewerUserId): void`.

---

### 4.4 Payment Reminder Method in `TransactionalEmailService`
Location: `app/Domains/Notification/Services/TransactionalEmailService.php`
Add:
```php
public function dispatchPaymentReminderEmail(
    Patient $patient,
    float $balanceDue,
    float $ledgerDue,
    float $packageDue,
    int $actorUserId
): NotificationDelivery
```
- Deduplication: Key `payment_reminder:{patient_id}:{YYYY-MM-DD}` prevents sending more than one payment reminder per 24 hours.
- Templates: Formats peso amount `formatPeso($balanceDue)`, itemizes ledger vs package breakdown, and provides clinic contact details.
- Audit & Security: Logs security event `notification.payment_reminder.dispatched`.

---

### 4.5 Controller Route Endpoints to Add / Update

In `routes/web.php`:
```php
// Follow-Up Center Action Endpoints
Route::prefix('app/follow-ups')->name('app.follow-ups.')->middleware(['auth', 'verified'])->group(function () {
    Route::get('/', [FollowUpCenterController::class, 'index'])->name('index');
    Route::post('/', [FollowUpCenterController::class, 'store'])->name('store');
    Route::patch('/{id}/status', [FollowUpCenterController::class, 'updateStatus'])->name('update-status');
    Route::post('/{id}/remind', [FollowUpCenterController::class, 'sendReminder'])->name('remind');
    Route::post('/email-deliveries/{deliveryId}/retry', [FollowUpCenterController::class, 'retryEmailDelivery'])->name('email-retry');
    
    // Legacy Parity Action Endpoints (GAP Fixes)
    Route::post('/invite-patient', [FollowUpCenterController::class, 'sendAvailabilityInvite'])->name('invite-patient');
    Route::post('/payment-remind', [FollowUpCenterController::class, 'sendPaymentReminder'])->name('payment-remind');
    Route::get('/availability/{patientId}', [FollowUpCenterController::class, 'getAvailabilityRequest'])->name('get-availability');
    Route::post('/availability/{invitationId}/cancel', [FollowUpCenterController::class, 'cancelAvailabilityRequest'])->name('cancel-availability');
    
    // Bulk Operations
    Route::post('/bulk-resend', [FollowUpCenterController::class, 'bulkResendPendingConfirmations'])->name('bulk-resend');
    Route::post('/bulk-remind', [FollowUpCenterController::class, 'bulkSendAppointmentReminders'])->name('bulk-remind');
    Route::post('/bulk-invite', [FollowUpCenterController::class, 'bulkSendAvailabilityInvites'])->name('bulk-invite');
    Route::post('/bulk-payment-reminders', [FollowUpCenterController::class, 'bulkSendPaymentReminders'])->name('bulk-payment-reminders');
});
```

Public Patient Availability Routes (in `routes/web.php` or `routes/portal.php`):
```php
// Public Patient Self-Service Availability Portal (Unauthenticated, Token-Guarded)
Route::prefix('portal/availability')->name('portal.availability.')->group(function () {
    Route::get('/{token}', [PublicAvailabilityController::class, 'show'])->name('show');
    Route::post('/{token}', [PublicAvailabilityController::class, 'submit'])->middleware('throttle:10,1')->name('submit');
});
```

---

## 5. Step-by-Step Implementation Plan

The implementation plan is structured into **5 sequential phases** designed to ensure zero regressions in existing tests while delivering complete legacy parity.

```mermaid
flowchart TD
    P1["Phase 1: Database & Core Models<br/>• Migration for availability invitations<br/>• Eloquent Model & scopes"] --> P2["Phase 2: Backend Services & APIs<br/>• PatientAvailabilityService<br/>• Payment reminder dispatch<br/>• Controller endpoints & validation"]
    P2 --> P3["Phase 3: Public Patient Availability Portal<br/>• Public token validation<br/>• Morning/Afternoon/Evening & Date Picker<br/>• Submission endpoint & anti-spam"]
    P2 --> P4["Phase 4: Frontend Follow-Up Overhaul<br/>• Fix Remind & Send button handlers<br/>• Debtor negative ID fix<br/>• AvailabilityReviewDrawer component<br/>• Conditional date filter display<br/>• Multi-mode bulk action bar"]
    P3 --> P5["Phase 5: Automated Testing & Verification<br/>• Feature tests for all 6 tabs<br/>• Availability invite & review test<br/>• Payment reminder test<br/>• Read-only mode & doctor isolation test"]
    P4 --> P5
```

---

### Phase 1: Database Migration & Core Domain Models
- **Task 1.1**: Author migration `database/migrations/2026_01_01_000065_create_patient_availability_invitations_table.php` with all required multi-tenant, multi-branch, and slot columns.
- **Task 1.2**: Run `php artisan migrate` in the `dentra-web` container and verify table creation.
- **Task 1.3**: Create model `app/Models/PatientAvailabilityInvitation.php` with fillables, casts (`preferred_dates => 'array'`), and relationships to `Tenant`, `Branch`, `Patient`, `User`.

---

### Phase 2: Backend Services, Notifications & Endpoints
- **Task 2.1**: Implement `App\Domains\Appointment\Services\PatientAvailabilityService` for token generation (SHA-256), invitation dispatch, expiration validation, and submission processing.
- **Task 2.2**: Extend `App\Domains\Notification\Services\TransactionalEmailService` to add `dispatchPaymentReminderEmail()` and `dispatchAvailabilityInvitationEmail()`, incorporating daily deduplication and security audit logging.
- **Task 2.3**: Extend `App\Http\Controllers\Web\FollowUpCenterController`:
  - Update `index()` to query real `PatientAvailabilityInvitation` records for the `ready_to_schedule` tab and join invitation statuses into the `inactive` tab.
  - Implement `sendAvailabilityInvite(Request $request)` (`POST /app/follow-ups/invite-patient`).
  - Implement `getAvailabilityRequest(int $patientId)` (`GET /app/follow-ups/availability/{patientId}`).
  - Implement `cancelAvailabilityRequest(int $invitationId)` (`POST /app/follow-ups/availability/{invitationId}/cancel`).
  - Implement `sendPaymentReminder(Request $request)` (`POST /app/follow-ups/payment-remind`).
  - Implement multi-tab bulk action endpoints (`bulkSendAppointmentReminders`, `bulkSendAvailabilityInvites`, `bulkSendPaymentReminders`).
- **Task 2.4**: Wire routes into `routes/web.php`.

---

### Phase 3: Public Patient Availability Portal
- **Task 3.1**: Create `App\Http\Controllers\Web\PublicAvailabilityController` with `show($token)` and `submit(Request $request, $token)`.
- **Task 3.2**: Create public Inertia or Blade view `resources/js/Pages/Portal/Availability.tsx` (or Blade view with Tailwind matching DENTRA V2 theme):
  - Today availability checkboxes: Morning (8:00 AM - 12:00 PM), Afternoon (1:00 PM - 5:00 PM), Evening (5:00 PM - 8:00 PM).
  - Dynamic future date picker with time-of-day radio buttons (Morning, Afternoon, Evening, Any Time).
  - Notes textarea for patient comments or chief complaints.
  - Success confirmation screen thanking the patient and indicating front desk will follow up.

---

### Phase 4: Frontend Follow-Up Center Overhaul (`FollowUp/Index.tsx`)
- **Task 4.1: Fix Button Wiring in Row Actions**:
  - `isRemindable`: Wire "Remind" action on confirmed appointments to call `/app/appointments/{id}/remind` with toast feedback.
  - `hasBalance`: Wire "Send" action on with-balance rows to call `/app/follow-ups/payment-remind` with `{patient_id}`.
  - Debtor rows: Fix `canSendBalance` condition so patients with negative synthesized IDs (`row.id < 0`) can still have their payment reminders sent via `row.patient_id`.
  - Inactive rows: Wire "Send Reminder" to call `/app/follow-ups/invite-patient` with `{patient_id}`.
- **Task 4.2: Build `AvailabilityReviewDrawer` Component**:
  - Location: `resources/js/Pages/FollowUp/Components/AvailabilityReviewDrawer.tsx`.
  - Renders patient contact summary and submitted choices in an iOS-style grouped list.
  - Clicking a slot marks it active and activates the "Schedule Appointment" button.
  - Clicking "Schedule Appointment" launches the Appointment Drawer with pre-filled, locked patient, doctor, and chosen date/time.
- **Task 4.3: Conditional Filter Toolbar**:
  - Hide the Date Filter dropdown in `TableToolbar` whenever `activeTab === 'with_balance'` or `activeTab === 'inactive'`.
- **Task 4.4: Multi-Mode Bulk Action Bar**:
  - Dynamically alter bulk action button label and handler based on active tab:
    - `pending_confirmation` / `all`: "Send Confirmations" (`handleBulkResendConfirmations`)
    - `confirmed`: "Send Reminders" (`handleBulkSendReminders`)
    - `inactive`: "Send Availability Invites" (`handleBulkSendInvites`)
    - `with_balance`: "Send Payment Reminders" (`handleBulkSendPaymentReminders`)
- **Task 4.5: Real-Time SSE / Echo Sync**:
  - Add `useEffect` listener on tenant/branch Echo channel for `appointment.updated`, `queue.updated`, `availability.submitted`, debounced by 300ms, triggering `reloadFollowUpData()`.

---

### Phase 5: Automated Testing & Verification Suite
- **Task 5.1: Extend Feature Test Suite**:
  - Update `tests/Feature/Notification/Slice6FollowUpCenterParityTest.php` to verify:
    1. Availability invitation creation, SHA-256 token hashing, and expiration.
    2. Public availability form submission and transition to `submitted`.
    3. `ready_to_schedule` tab accurately displaying submitted availability and excluding patients with active appointments.
    4. Review endpoint marking invitation as `reviewed`.
    5. Confirmed appointment reminder dispatch via `/app/appointments/{id}/remind`.
    6. Payment reminder dispatch via `/app/follow-ups/payment-remind` with daily deduplication.
    7. Multi-mode bulk actions across all 4 operational tabs.
    8. Strict doctor practitioner isolation across all new endpoints (`SEC-S6-05`).
    9. Read-only subscription mode blocking all new mutations (`SUBSCRIPTION_EXPIRED_READ_ONLY`).
- **Task 5.2: Run Full Quality Control Suite**:
  ```bash
  docker exec -e APP_ENV=testing dentra-web php artisan test tests/Feature/Notification/Slice6FollowUpCenterParityTest.php
  ```

---

## 6. Definition of Done & Quality Assurance Checklist

To declare the Follow-Up Center complete and verified under WS1 governance:

- [ ] **Data Model & Migrations**:
  - `patient_availability_invitations` table created with tenant/branch scoping and SHA-256 token hashing.
  - Clean migration rollback and re-run tested.
- [ ] **Tab Parity**:
  - All 6 primary tabs (`all`, `pending_confirmation`, `confirmed`, `inactive`, `with_balance`, `ready_to_schedule`) render accurate data and counts.
  - `ready_to_schedule` queries real availability submissions instead of synthetic fallbacks.
  - `inactive` accurately displays invitation status badges ("Invite Sent", "Availability Submitted").
- [ ] **Action Button Parity**:
  - "Confirm" confirms pending appointments.
  - "Send" resends appointment confirmation emails.
  - "Remind" dispatches appointment reminders (NOT confirmation tokens).
  - "Send" on balance rows dispatches payment reminders (functional on debtor rows).
  - "Send Reminder" on inactive rows dispatches availability invitations.
  - "Review Availability" opens the Availability Review Drawer with slot selection.
- [ ] **Drawers & Modals**:
  - Availability Review Drawer displays Today preferences (Morning/Afternoon/Evening), Future dates, and Patient notes.
  - Slot selection transfers into the Appointment Drawer with patient, doctor, and date/time pre-filled.
  - Reschedule Drawer and Cancel Modal function without data corruption.
- [ ] **Public Patient Portal**:
  - `/portal/availability/{token}` renders clean, mobile-responsive availability form without login.
  - Expired, revoked, or used tokens fail closed with friendly error state.
  - Valid submission marks invitation `submitted` and immediately reflects in Follow-Up Center.
- [ ] **Security, Compliance & Multi-Tenancy**:
  - Zero cross-tenant and zero cross-branch data leakage (`DEF-S6-01`, `API-02`).
  - Non-supervising doctors strictly locked to their assigned patients (`SEC-S7-P1-07`).
  - Read-only subscription mode blocks all mutations with 403 (`SUBSCRIPTION_EXPIRED_READ_ONLY`).
  - Encrypted patient contact info decrypted strictly post-filter (`PERF-02`).
- [ ] **Automated Test Coverage**:
  - 100% passing tests in `tests/Feature/Notification/Slice6FollowUpCenterParityTest.php`.
  - Zero regressions across the wider test suite.

---

*Authored by DENTRA Implementation Architect (`followup-v2-arch`) for the XOFTWARE / DENTRA Engineering Team.*
