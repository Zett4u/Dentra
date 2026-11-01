# DENTRA V2 — S1-08-1 LEGACY PARITY & S1-09 HANDOFF

## 1. Parity Audit vs Legacy V1

| Legacy V1 Component | Legacy Source File | DENTRA V2 Implementation | Parity Status | Safety / Architectural Improvement |
|---|---|---|---|---|
| **DCC Dashboard** | `doctor_dashboard.php` | `resources/js/Pages/DCC/CommandCenter.tsx`, `DoctorCommandCenterController.php` | **RECREATED** | Real-time SSE updates replace raw polling; multi-tenant fail-closed security. |
| **DCC Live Feeds** | `doctor_command_center_ajax.php` | `GET /app/dcc/summary` | **RECREATED** | Standardized JSON contract with tenant/branch scoping. |
| **Doctor Call Patient** | `doctor_call_patient.php` | `POST /app/queue/tickets/{ticket}/call`, `CallQueuePatientAction.php` | **RECREATED** | Concludes prior consultation cleanly; advances ticket to `current`. |
| **Doctor Availability FSM** | `update_doctor_status.php` | `POST /app/dentists/status`, `DoctorStatusService.php` | **RECREATED** | Never deletes active consultation records on break (fixing Legacy V1 data loss bug). |
| **Reception Dashboard** | `staff_dashboard.php` | `resources/js/Pages/Staff/Dashboard.tsx`, `StaffDashboardController.php` | **RECREATED** | Reactive Inertia component; unified queue & appointment handling. |
| **Check-In Ticket Creation** | `create_queue_ticket.php` | `POST /app/queue/tickets`, `CheckInQueueTicketAction.php` | **RECREATED** | Atomic MySQL row lock counter; idempotency deduplication. |
| **Ticket Cancellation** | `cancel_queue_ticket.php` | `POST /app/queue/tickets/{ticket}/cancel`, `CancelQueueTicketAction.php` | **RECREATED** | Blocks cancellation of tickets already in consultation; audit trail. |
| **Dentist Substitution** | `api/assign_walkin_doctor.php` | `PATCH /app/queue/tickets/{ticket}/assign`, `AssignAlternateDentistAction.php` | **RECREATED** | Preserves `scheduled_dentist_user_id`; logs reassignment audit. |
| **Pending Walk-Ins** | `api/fetch_pending_walkins.php` | Integrated into Reception & DCC summaries | **RECREATED** | Directly linked to `walk_in_intakes` without fabricating fake appointments. |

---

## 2. Confirmation of Deferred Items for S1-09

The following items were explicitly deferred and are scheduled for Sprint S1-09:
1. **Physical Dental Chair Hardware Allocation**:
   - Preparing chair-to-room and hardware device tracking.
2. **Clinical Encounter & Chart Documentation**:
   - Handoff from `current` queue ticket status directly to clinical chart authoring and procedure logging.
3. **Public Queue Signage / Display Monitor Mode**:
   - Anonymous full-screen TV view for waiting rooms.

---

## 3. Merge Readiness

- **Working Branch**: `feature/s1-08-1-legacy-dcc-reception-queue`
- **Parent Commit**: `0c23fb3`
- **Current Branch Status**: Clean working tree, fully verified, all tests passing.
- **Git Push / Merge / Deployment**: Not authorized. Pending owner gate review.

