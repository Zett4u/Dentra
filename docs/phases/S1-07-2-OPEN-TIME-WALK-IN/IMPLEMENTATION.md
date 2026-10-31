# S1-07.2 Open-Time Appointments & Walk-In Intake — Implementation Details

## 1. Architectural Overview

Phase S1-07.2 extends the DENTRA V2 appointment intake subsystem to support both non-hourly scheduled appointments ("Open-Time") and unscheduled physical clinic arrivals ("Walk-In").

---

## 2. Component Deliverables

### 2.1 Database Migration
File: [`database/migrations/2026_01_01_000039_create_walk_in_intakes_table.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000039_create_walk_in_intakes_table.php)
```php
Schema::create('walk_in_intakes', function (Blueprint $table) {
    $table->id();
    $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
    $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
    $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
    $table->foreignId('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
    $table->foreignId('preferred_dentist_user_id')->nullable()->constrained('users')->nullOnDelete();
    $table->foreignId('registered_by_user_id')->constrained('users')->cascadeOnDelete();
    $table->date('arrival_day');
    $table->timestamp('arrived_at');
    $table->string('intake_status', 32)->default('pending_intake');
    $table->string('source', 32)->default('reception_walk_in');
    $table->text('notes')->nullable();
    $table->string('idempotency_key', 64)->nullable();
    $table->timestamps();
    $table->softDeletes();

    $table->index(['tenant_id', 'branch_id', 'arrival_day'], 'idx_walkin_tenant_branch_day');
    $table->index(['tenant_id', 'patient_id', 'arrival_day'], 'idx_walkin_patient_day');
    $table->unique(['tenant_id', 'idempotency_key'], 'idx_walkin_tenant_idempotency');
});
```

### 2.2 Domain Actions
1. **`CreateOpenTimeAppointmentAction`**:
   - Path: [`app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php`](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php)
   - Enforces multi-tenant context, branch isolation, verified doctor status, and duplicate patient-day booking invariants.
   - Sets `scheduled_start_at = null` and `scheduled_end_at = null`.
   - Records outbox change event (`appointment.created`) and scrubs audit logs.

2. **`RegisterWalkInArrivalAction`**:
   - Path: [`app/Domains/Appointment/Actions/RegisterWalkInArrivalAction.php`](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Actions/RegisterWalkInArrivalAction.php)
   - Checks idempotency key to prevent double submissions.
   - Automatically detects and links today's active appointment for the patient.
   - Rejects duplicate walk-in arrivals on the same calendar day (409 Conflict).
   - Emits `walk_in.registered` event to the `calendar_change_events` outbox.

3. **`CalendarChangePublisher`**:
   - Added constant `WALK_IN_REGISTERED = 'walk_in.registered'`.
   - Dispatches zero-PHI change events for SSE distribution.

### 2.3 Web Layer
1. **`WalkInIntakeController`**:
   - Path: [`app/Http/Controllers/Web/WalkInIntakeController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/WalkInIntakeController.php)
   - Handles `POST /app/walk-ins` and `GET /app/walk-ins/today`.
2. **`AppointmentCalendarController`**:
   - Path: [`app/Http/Controllers/Web/AppointmentCalendarController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AppointmentCalendarController.php)
   - Updated queries to query `open_time` appointments via `whereBetween('appointment_day', ...)` in both `index` and `events` feed.
   - Formats `allDay = true` for FullCalendar Standard v7 rendering.
   - Supplies `walkInsTodayCount` to the React AppShell.

### 2.4 Frontend Integration
File: [`resources/js/Pages/Appointments/CreateAppointmentModal.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/CreateAppointmentModal.tsx)
- Enabled `open_time` segmented control tab.
- Added `walk_in` segmented control tab (hidden during reschedule).
- Integrated patient quick-search filter and "+ Register New Patient" link to `/app/patients-shell`.
- Conditioned date selection: locked to "Today" with "Live Intake" badge for walk-in; date input for fixed/open-time.
- Conditioned dentist selection: optional ("Any available / Unassigned") for walk-in; required for scheduled visits.
