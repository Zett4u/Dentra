# S1-07.3 Plan — Appointment Status Lifecycle Management

## 1. Architectural Strategy
Adopt a domain-driven design pattern where status state transitions are strictly governed by an isolated domain service (`AppointmentLifecycleService.php`), rather than distributed controller logic.

```mermaid
flowchart TD
    Req[HTTP Request: Confirm / Cancel / No-Show] --> Auth[Authorization & Capability Guard]
    Auth --> Trans[DB Transaction: SELECT FOR UPDATE]
    Trans --> Sub[Subscription Enforcement: Active Write Guard]
    Sub --> Tenant[Tenant & Branch Context Isolation]
    Tenant --> Rev[Optimistic Lock Check: expected_revision]
    Rev --> SM[Finite State Machine: canTransition]
    SM --> Mutate[Status Mutation & Revision Increment]
    Mutate --> Audit[Audit Ledger: appointment_status_histories]
    Audit --> Commit[DB Commit]
    Commit --> SSE[CalendarChangePublisher: Zero PHI Event]
    Commit --> Resp[HTTP 200 OK / Inertia Response]
```

## 2. Work Breakdown
1. **Database Layer**:
   - `database/migrations/2026_01_01_000040_create_appointment_status_histories_table.php`
   - Model `App\Models\AppointmentStatusHistory.php`
   - Relationship `Appointment::statusHistories()`
2. **Domain Service & Capability**:
   - Capabilities: `appointments.manage_status`, `appointments.cancel` registered in `CapabilityResolverService.php`
   - Service: `App\Domains\Appointment\Services\AppointmentLifecycleService.php`
   - Real-time events: `CalendarChangePublisher::CONFIRMED`, `CANCELLED`, `NO_SHOW`
3. **HTTP & API Layer**:
   - Requests: `ConfirmAppointmentRequest`, `CancelAppointmentRequest`, `MarkNoShowRequest`
   - Controller: `AppointmentLifecycleController.php` (`confirm`, `cancel`, `markNoShow`)
   - Routes: Registered under `/app/appointments/{id}/...` with auth, tenant, and branch middleware
4. **UI Integration**:
   - Event chip styling in `AppointmentEvent.tsx` (amber indicator for pending confirmation)
   - Quick View drawer in `AppointmentQuickView.tsx` with confirm, cancel, and no-show actions
   - Structured cancellation reason modal with options and contextual notes
   - Dynamic past-appointment check for time-gated no-show button
5. **Testing & QA**:
   - Unit & Feature test suite (`tests/Feature/Appointment/AppointmentLifecycleTest.php`)
   - Frontend unit test battery (`AppointmentCalendar.test.tsx`)
   - Playwright end-to-end battery (`tests/e2e/appointment_lifecycle.spec.ts`)
