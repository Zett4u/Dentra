# S1-07.1C Server-Sent Events (SSE) Transport Specification

## 1. Endpoint Protocol & Headers

### Stream Route
- **Method**: `GET`
- **Path**: `/app/calendar/stream`
- **Controller**: `App\Http\Controllers\Web\CalendarStreamController@stream`
- **Authentication**: Authenticated Laravel session cookie (`web` middleware).
- **Authorization**: Staff capability check (`appointments.view` or `appointments.create`).

### Response Headers
```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache, no-transform, private
Connection: keep-alive
X-Accel-Buffering: no
Content-Encoding: none
```

## 2. Event Types & Wire Format
Payloads are strictly minimized and contain zero Protected Health Information (PHI).

### 2.1 Initial Connection Acknowledged (`calendar.connected`)
Dispatched immediately upon connection establishment:
```text
event: calendar.connected
data: {"message":"Connected to real-time calendar stream","last_event_id":1084}

```

### 2.2 Appointment Mutation Notification (`calendar.changed`)
Dispatched when an appointment is created, rescheduled, or modified:
```text
id: 1085
event: calendar.changed
data: {"event_id":1085,"change_type":"appointment.rescheduled","appointment_id":42,"dentist_user_id":106,"change_date":"2026-11-09","revision":2,"branch_id":1}

```

### 2.3 Resynchronization Directive (`calendar.resync_required`)
Dispatched if cursor history has been pruned or if an inconsistency is detected:
```text
event: calendar.resync_required
data: {"reason":"CURSOR_EXPIRED","message":"Please refresh active calendar window"}

```

### 2.4 Keepalive Heartbeat (`ping`)
Dispatched every 10 seconds during idle periods:
```text
event: ping
data: {"timestamp":1793380000}

```

## 3. Cursor Protocol & Last-Event-ID Handling
1. **Header Parsing**: The controller inspects `$_SERVER['HTTP_LAST_EVENT_ID']` or query parameter `last_event_id`.
2. **Backlog Replay**: If `last_event_id` is supplied, the server queries `calendar_change_events` for records where `id > last_event_id` matching tenant and branch.
3. **Replay Window**: If the cursor is older than the retention threshold (7 days) and changes were pruned, the server dispatches `calendar.resync_required`.
4. **Resilience**: The client hook stores the highest observed `id` in `lastEventIdRef` across reconnects, ensuring zero lost updates across stream restarts.

