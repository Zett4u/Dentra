# S1-07.1C Architecture & Runtime Specification

## 1. System Context & Component Interaction

```mermaid
flowchart TD
    subgraph ClientA["Browser A (Receptionist A)"]
        UI_A["FullCalendar v7 UI"]
        Hook_A["useRealtimeCalendar Hook"]
        Modal_A["Drag Reschedule Modal"]
    end

    subgraph ClientB["Browser B (Receptionist B)"]
        UI_B["FullCalendar v7 UI"]
        Hook_B["useRealtimeCalendar Hook"]
        Badge_B["Live Status Badge"]
    end

    subgraph Laravel["Laravel 12 Backend"]
        StreamCtrl["CalendarStreamController"]
        ReschedAction["RescheduleAppointmentAction"]
        Publisher["CalendarChangePublisher"]
        TenantCtx["TenantContext (Fail-Closed)"]
    end

    subgraph Storage["Persistence & Messaging"]
        MySQL_Outbox[("calendar_change_events")]
        MySQL_Appt[("appointments (with revision)")]
        Redis_Bus[("Redis Pub/Sub & Stream")]
    end

    UI_A -->|Drag & Drop Event| Modal_A
    Modal_A -->|PATCH /app/appointments/{id}/reschedule| ReschedAction
    ReschedAction -->|Verify Tenant & Auth| TenantCtx
    ReschedAction -->|FOR UPDATE Lock & Update| MySQL_Appt
    ReschedAction -->|Record Change in Tx| MySQL_Outbox
    ReschedAction -->|Publish Post-Commit| Publisher
    Publisher -->|Publish| Redis_Bus

    Redis_Bus -->|Read/Broadcast| StreamCtrl
    StreamCtrl -->|SSE Stream (Zero PHI)| Hook_B
    Hook_B -->|calendar.changed Event| UI_B
    UI_B -->|Fetch Updated Date Range| Laravel
```

## 2. Multi-Worker Concurrency Model
To eliminate PHP-FPM / CLI server worker starvation commonly associated with long-polling or indefinite SSE loops:
1. **Bounded Stream Duration**: SSE connections terminate gracefully after 25 seconds (`config('calendar_sse.max_execution_seconds', 25)`).
2. **Transparent Auto-Reconnection**: The client React hook (`useRealtimeCalendar.ts`) listens to `EventSource` lifecycle and immediately reconnects, sending the `Last-Event-ID` header.
3. **Stream Buffer Flushing**: Explicit calls to `ob_flush()` and `flush()` ensure proxy buffers (Nginx, Cloudflare) transmit chunks immediately.
4. **Multi-Worker Development Environment**: Local testing containers are configured with `PHP_CLI_SERVER_WORKERS=8` to support concurrent stream connections and mutation HTTP requests simultaneously.

## 3. Database Schema Extensions
Migration `database/migrations/2026_01_01_000037_s1_07_1c_realtime_calendar_support.php` implements:
1. **`appointments` Table Modifications**:
   - `revision`: `UNSIGNED INT DEFAULT 1` for optimistic locking.
2. **`calendar_change_events` Table**:
   - `id`: `BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY` (serves as monotonic cursor).
   - `tenant_id`, `branch_id`: Foreign keys for strict multi-tenant routing.
   - `event_type`: `VARCHAR(64)` (`appointment.created`, `appointment.rescheduled`, `appointment.cancelled`).
   - `appointment_id`: `BIGINT UNSIGNED` nullable reference.
   - `dentist_user_id`: `BIGINT UNSIGNED` for doctor filtering.
   - `change_date`: `DATE` of the affected appointment.
   - `revision`: `UNSIGNED INT` revision at event creation.
   - `created_at`: Indexed timestamp.
3. **`appointment_idempotency_keys` Table**:
   - `idempotency_key`: `VARCHAR(128) PRIMARY KEY`.
   - `tenant_id`, `branch_id`, `user_id`: Scoping context.
   - `response_code`: `INT` cached HTTP status code.
   - `response_body`: `LONGTEXT` cached response.
   - `expires_at`: Expiry boundary.

