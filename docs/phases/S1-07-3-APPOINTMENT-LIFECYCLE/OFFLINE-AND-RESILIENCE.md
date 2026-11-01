# S1-07.3 Offline and Resilience Engineering

## 1. Network Disconnect Handling
- If a client connection drops during a status mutation (e.g. tablet losing Wi-Fi signal), the client application maintains the generated `Idempotency-Key`.
- When connectivity resumes, the client replays the exact same request.
- The server recognizes the idempotency key, returns the committed state transition, and prevents double-decrementing dental slots or generating duplicate audit entries.

## 2. SSE Reconnection & Invalidation
- The frontend hook `useRealtimeCalendar.ts` tracks connection state (`live`, `synchronizing`, `reconnecting`, `offline`).
- Upon reconnection, `fetchRangeEvents()` performs an immediate full range synchronization, bringing the local calendar view into sync with server state.

## 3. Database Resilience
- Database transactions wrap all status changes in atomic units.
- Row-level locking (`SELECT ... FOR UPDATE`) prevents deadlocks during concurrent status transitions.
- Failed transactions roll back completely, ensuring no partial audit entries are ever recorded in `appointment_status_histories`.
