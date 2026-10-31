# S1-07.1D Gate B — Real SSE Disconnection Recovery & Last-Event-ID Cursor Protocol

## 1. Context & Architectural Problem

Prior verification relied on a lightweight `GET /app/calendar/stream/status` probe. While sufficient to verify endpoint availability, it did not prove the central distributed systems invariant:

> **When a client loses network connectivity, changes committed during the outage must be delivered upon reconnection via `Last-Event-ID` cursor playback or a resynchronization directive, updating the calendar display automatically with zero duplicate event cards and zero phantom rows.**

---

## 2. Recovery Mechanism Architecture

1. **Native Browser EventSource Resume**:
   - The browser automatically stores the latest received `id:` from the SSE stream.
   - Upon connection loss, native `EventSource` executes backoff reconnection (hinted by server `retry: 1500`).
   - Reconnection automatically transmits the HTTP request header:
     ```http
     Last-Event-ID: 42
     ```
2. **Hook-Level Bounded Reconnect**:
   - `useRealtimeCalendar.ts` tracks `lastEventIdRef.current`.
   - When manual reconnection or component re-instantiation occurs, the cursor is transmitted via query param fallback:
     ```http
     GET /app/calendar/stream?cursor=42
     ```
3. **Transactional Outbox Catch-up**:
   - `CalendarStreamController::runStream()` queries `calendar_change_events` for rows where `id > cursor` for the authorized `(tenant_id, branch_id)`.
   - Missed events are immediately replayed in chronological order with their native `id:` header.
4. **Client-Side Deduplication & Range Invalidation**:
   - `useRealtimeCalendar` records event IDs in a bounded sliding window (`seenEventIdsRef`).
   - Repeated events are dropped before dispatching to FullCalendar.
   - For novel events, `Calendar.tsx` checks if `previousDate` or `changeDate` intersects `[activeRange.start, activeRange.end]`, refetching events seamlessly without a full-page reload.

---

## 3. End-to-End Playwright Verification (Test 5)

Implemented in `tests/e2e/calendar-realtime-multiclient.spec.ts` under test scenario:
`5. Gate B: Real SSE Disconnection Recovery — Reconnecting client receives missed updates with Last-Event-ID`

### Verification Journey Execution
1. **Context Initialization**:
   - Receptionist A (Context A) and Receptionist B (Context B) open the calendar in Day view for the same target date.
   - Both indicators display `data-status="live"`.
   - Event chip for synthetic patient `RecoveryPatient` is verified absent on Browser B (`count === 0`).
2. **Simulated Outage**:
   - Browser B network connection is severed (`contextB.setOffline(true)` + `window.dispatchEvent(new Event('offline'))`).
   - Browser B connection indicator immediately transitions to `reconnecting` / `offline`.
3. **Concurrent Mutation While Disconnected**:
   - Receptionist A books an appointment for `RecoveryPatient` at 10:00 AM on the target date.
   - Receptionist A receives success confirmation banner.
   - Browser B remains disconnected and does NOT receive immediate notification (`count === 0`).
4. **Network Restoration & Cursor Recovery**:
   - Network connectivity is restored (`contextB.setOffline(false)` + `window.dispatchEvent(new Event('online'))`).
   - Browser B reconnects to `/app/calendar/stream` transmitting the last known event ID cursor.
   - Indicator transitions back to `live`.
   - The missed appointment update is delivered, triggering background refetch of the active day range.
   - Event chip for `RecoveryPatient` renders on Browser B automatically without full-page reload.
   - Assertion verifies:
     ```typescript
     await expect(eventOnB).toBeVisible({ timeout: 20000 });
     await expect(eventOnB).toHaveCount(1); // EXACTLY ONE, NO DUPLICATE CARDS
     ```
5. **Artifact Captured**:
   - Screenshot: `s1-07-1d-gate-b-disconnected-client-recovered.png`

**Verdict**: **PASS (11.5s real Chromium execution)**.
