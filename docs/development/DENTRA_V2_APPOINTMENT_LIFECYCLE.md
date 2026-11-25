# DENTRA V2 — Appointment Lifecycle & Queue State Machine (P5)

**Branch:** `development/module-3`  
**Baseline Release Reference:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Scope:** End-to-end appointment creation, confirmation, check-in, walk-in intake, calling, reverting, no-show, reassignment, rescheduling, and clinical completion.

## 1. Canonical Appointment States & Transitions

```
pending_confirmation ──(confirm)──────────────────► confirmed
        │                                               │
        ├──(reschedule)──► needs_reschedule ────────────┤
        │                                               ▼
        └──────────────────(check-in)──────────────► checked_in
                                                        │
                                            (call / claim next)
                                                        ▼
                                                     seated ──(complete encounter)──► completed
                                                        │
                                       (revert / idle / break)
                                                        ▼
                                                   checked_in

Terminal states: completed, cancelled, no_show
Non-terminal in-flight states (scopeOpenOrInFlight): pending_confirmation, confirmed, needs_reschedule, checked_in, seated
```

## 2. Root Causes & Corrections Applied in P5

1. **Duplicate Same-Day Booking Guard (`app/Models/Appointment.php`, `CreateAppointmentAction.php`, `CreateOpenTimeAppointmentAction.php`, `RegisterWalkInArrivalAction.php`, `RescheduleAppointmentAction.php`):**
   - Replaced `scopeActive()` in same-day duplicate checks with `scopeOpenOrInFlight()` (`whereNotIn('status', ['cancelled', 'no_show', 'completed'])`) so patients can rebook after a cancelled, no-show, or completed appointment, while blocking duplicate in-flight bookings. `scopeActive()` remains intact for calendar display.
2. **Schedule & Leave Enforcement (`CreateAppointmentAction.php`, `RescheduleAppointmentAction.php`):**
   - `CreateAppointmentAction` resolves `DentistSchedule.slot_duration_minutes`, validates working-day shift windows (`getDayStart`/`getDayEnd`), and blocks booking on `DentistProfile.leave_dates`.
   - `RescheduleAppointmentAction` enforces `NON_RESCHEDULABLE_STATUSES = ['completed', 'checked_in', 'seated']`, checks `DentistProfile.leave_dates`, populates `created_at` on `appointment_idempotency_keys`, and removes unreachable dead branches. `RescheduleAppointmentRequest` permits `'requires_confirmation'`.
3. **Confirmation & Check-In Guards (`PatientAppointmentConfirmationController.php`, `CheckInQueueTicketAction.php`):**
   - Confirmation blocks terminal/in-flight statuses (`completed`, `no_show`, `checked_in`, `seated`, `cancelled`) and past `appointment_day` for `open_time`.
   - Check-in blocks `completed`/`no_show`/`seated`/`cancelled` appointments and synchronizes `appointment->status = 'checked_in'` on `already_queued` retries.
4. **Queue Operations (`CallQueuePatientAction.php`, `ClaimNextQueuePatientAction.php`, `RevertQueueTicketAction.php`, `MarkQueueNoShowAction.php`, `CancelQueueTicketAction.php`, `AssignAlternateDentistAction.php`, `DoctorStatusService.php`, `QueueTicketController.php`):**
   - Calling/claiming prevents simultaneous multi-chair double-calls of the same patient, transitions the appointment to `seated` with `AppointmentStatusHistory('VISIT_STARTED')`, and cleanly closes auto-completed prior tickets (`QUEUE_TICKET_COMPLETED`, appointment `completed`, `WalkInIntake` `completed`).
   - `RevertQueueTicketAction` enforces `status === 'current'` (rejecting repeat reverts), clears `DentistChairSession.patient_id`, and restores `dentist_user_id` to `scheduled_dentist_user_id` (or `null` for walk-ins).
   - `QueueTicketController` enforces chair doctor ownership on `revert` and `noShow`.
   - `MarkQueueNoShowAction` captures `$fromStatus` prior to updating `appointment->status`, rejects repeat/cancelled/invoiced/signed-procedure no-shows, clears chair session, and marks `WalkInIntake` `cancelled`.
   - `CancelQueueTicketAction` reverts `checked_in` appointments back to `confirmed` and marks `WalkInIntake` `cancelled`.
   - `DoctorStatusService` preserves `$visit->notes` when reverting a seated patient to waiting on `idle`/`break_time`.
5. **Frontend Workflow Alignment (`CommandCenter.tsx`, `Staff/Dashboard.tsx`, `AppointmentsTab.tsx`, `FollowUp/Index.tsx`, `FollowUpCenterController.php`):**
   - Fixed `CommandCenter.tsx` reschedule payload (`fixed_one_hour`, `expected_revision`, `selected_slot`, `purpose`), SSE `completedQueue` refresh, `row_key` usage on walk-in rows, read-only gating across all queue actions, confirmation dialogs for `No Show`, `Call` over active consultation, and `Idle`/`Break Time` during active consultation, and guarded `?auto_call=1`.
   - Fixed `Staff/Dashboard.tsx` to render `pendingWalkIns.pendingIntakes` with `"Admit to Queue"`, keep walk-in modal open on validation error, and align check-in eligible statuses (`pending_confirmation | confirmed | needs_reschedule | scheduled`).
   - Fixed `FollowUp/Index.tsx` and `FollowUpCenterController.php` to preserve `open_time` vs `fixed_one_hour` and original `purpose`.
