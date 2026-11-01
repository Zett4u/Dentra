# S1-07.3 Offline and Resilience Engineering

## 1. Network Disconnect Handling & Mutation Protocol
- **Transient Network Drops**:
  - If a client connection drops during an in-flight status mutation (e.g. tablet experiencing transient Wi-Fi packet loss), the client application maintains the generated `Idempotency-Key`.
  - On immediate reconnect, the client replays the exact same request.
  - The server recognizes the idempotency key, returns the previously committed state transition (200), and avoids double mutations or duplicate audit entries.
- **No Blind Replay After Extended Disconnect**:
  - If the client has been disconnected for longer than an immediate transient window (e.g. > 10 seconds), the client **MUST NOT blindly replay pending state mutations**.
  - During an extended disconnection, another receptionist or dentist may have rescheduled, confirmed, or cancelled the appointment.
  - The client must first execute a server-authoritative refresh (`fetchRangeEvents()` or `GET /app/appointments/{id}`).
  - If an out-of-date mutation is submitted, the server enforces optimistic locking and rejects the mutation with `409 Conflict` (`OPTIMISTIC_LOCK_CONFLICT`). The UI alerts the user of the conflicting server update, discards the stale mutation, and displays authoritative server state.

## 2. Server-Sent Events (SSE) Reconnection & Invalidation
- The frontend hook `useRealtimeCalendar.ts` tracks connection state (`live`, `synchronizing`, `reconnecting`, `offline`).
- Streaming endpoint: `GET /app/calendar/stream`.
- Heartbeat comments every 15 seconds prevent connection drops.
- Upon reconnection from an offline period, `fetchRangeEvents()` performs an immediate full range synchronization, bringing the local calendar view into sync with server state.

## 3. Database Resilience & Transaction Atomicity
- Exclusive row locking (`SELECT ... FOR UPDATE`) prevents deadlocks and race conditions during concurrent status transitions or concurrent cancellations vs rescheduling.
- Failed transactions roll back completely, ensuring no partial audit entries are ever recorded in `appointment_status_histories`.
