# S1-07.3 Scope — Appointment Status Lifecycle Management

## 1. Objective
Establish an authoritative, multi-tenant, concurrency-safe appointment lifecycle management system for DENTRA V2. The system supports explicit confirmation, cancellation with structured reason taxonomy, no-show marking for past elapsed appointments, and full status transition tracking.

## 2. In Scope
- Database schema migration for `appointment_status_histories` audit table.
- Centralized domain finite state machine (`AppointmentLifecycleService.php`) governing all appointment status mutations.
- Strict multi-tenant isolation (`tenant_id`) and physical branch authorization (`branch_id`).
- Subscription state enforcement (active subscription required for write mutations; read-only subscription blocks lifecycle mutations with 403).
- Optimistic locking using sequential `revision` counter (prevents race conditions and dirty overwrites with 409 Conflict).
- Idempotency support for network retries and duplicate prevention (`appointment_idempotency_keys`).
- Structured cancellation taxonomy with mandatory clinical reason code and operational notes.
- Time-gated No-Show policy: appointments scheduled in the future or arriving patients (`checked_in`) cannot be marked as no-show (422 Unprocessable Content).
- Immediate dentist availability slot release upon appointment cancellation.
- Real-time SSE synchronization via `CalendarChangePublisher` with zero Protected Health Information (PHI).
- Quick View drawer UI integration (`AppointmentQuickView.tsx`) with Legacy V1 navy/gold branding, responsive modals for cancellation reason selection and no-show confirmation.

## 3. Explicitly Out of Scope
- Reception arrival queue and waiting room management (Scheduled in S1-08).
- Dental chair allocation and operatory triage (Scheduled in S1-08).
- Treatment charting, clinical encounter notes, and procedure billing (Scheduled in S1-09).
- Patient portal self-service cancellation (Scheduled in separate patient portal sprint).
- Calendar visual layout redesign (frozen under Legacy V1 FullCalendar Standard visual specifications).
