# S1-07.1D Gate D — Range, Date & Doctor Granular Invalidation Protocol

## 1. Problem Statement & Invalidation Defect

In earlier implementations, moving an appointment from Date 1 (e.g. November 4) to Date 2 (e.g. November 6) only emitted a generic `appointment.rescheduled` change notification with the appointment ID. This introduced severe UI synchronization defects:
1. Receptionists viewing Date 1 (the source day) did not know the appointment had moved away, leaving a ghost appointment card on Date 1 until a manual page refresh.
2. Receptionists viewing completely unrelated date ranges (e.g. December 2026) were forced to refetch their entire visible calendar feed unnecessarily, wasting server CPU and database connections.
3. Receptionists filtered to a specific doctor (e.g. Dr. Santos) were refetching when an appointment for Dr. Cruz was moved.

---

## 2. Schema and Notification Protocol Extensions

To eliminate stale displays and unnecessary network traffic, three fields were added to the transactional `calendar_change_events` outbox:

| Column | Type | Nullable | Description | Index |
| :--- | :--- | :--- | :--- | :--- |
| `previous_date` | `DATE` | Yes | The source appointment date prior to rescheduling (null on initial creation) | `INDEX (tenant_id, branch_id, previous_date)` |
| `change_date` | `DATE` | No | The destination appointment date after create/reschedule | `INDEX (tenant_id, branch_id, change_date)` |
| `dentist_user_id`| `BIGINT UNSIGNED` | Yes | The ID of the assigned practitioner | `INDEX (tenant_id, dentist_user_id)` |

Migration: `database/migrations/2026_01_01_000038_s1_07_1d_calendar_invalidation_fields.php`

### Real-Time SSE Payload Format
```json
{
  "event_id": "84",
  "change": "appointment.rescheduled",
  "appointment_id": 412,
  "revision": 2,
  "previous_date": "2026-11-04",
  "change_date": "2026-11-06",
  "dentist_user_id": 10
}
```

---

## 3. Client-Side Range Invalidation Logic

In `Calendar.tsx`, incoming events are filtered against the client's currently visible range and doctor selection before deciding whether to refetch:

```typescript
// 1. Dentist filter check: skip if filtered by specific doctor and event is for another doctor
if (dentistFilter > 0 && event.dentistUserId && event.dentistUserId !== dentistFilter) {
    return;
}

// 2. Date range intersection: only refetch if previousDate OR changeDate intersects active visible range
const currentStart = activeRangeRef.current.start?.split('T')[0] || '';
const currentEnd = activeRangeRef.current.end?.split('T')[0] || '';

let isAffected = true;
if (currentStart && currentEnd && (event.previousDate || event.changeDate)) {
    const prevInRange = event.previousDate ? (event.previousDate >= currentStart && event.previousDate <= currentEnd) : false;
    const nextInRange = event.changeDate ? (event.changeDate >= currentStart && event.changeDate <= currentEnd) : false;
    isAffected = prevInRange || nextInRange;
}

if (isAffected) {
    fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
}
```

---

## 4. Playwright Multi-Client Test Verification (Test 6)

Implemented in `tests/e2e/calendar-realtime-multiclient.spec.ts` under test scenario:
`6. Gate D: Range and Doctor Invalidation — Moving appointment updates affected ranges and skips unrelated ranges`

### Empirical Verification:
- **Client A (Viewing Date 1)**: Moving the appointment causes the event card to disappear from Date 1 (`count === 0`).
- **Client B (Viewing Date 2)**: Receives the SSE event with `change_date === Date 2`, automatically triggers range fetch, and renders the moved appointment (`count === 1`).
- **Client C (Viewing Date 3, 30 days away)**: Receives the SSE event, evaluates `isAffected === false`, and executes **0 refetches** (`pageCRangeRefetchOccurred === false`).
- **Artifact Captured**: `s1-07-1d-gate-d-range-invalidation-success.png`

**Verdict**: **PASS (12.7s real Chromium execution)**.
