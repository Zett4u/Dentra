# S1-07.1D Gate C — Cursor Correctness, High-Water Pruning & Resync Protocol

## 1. Multi-Tenant Branch Cursor Isolation

The event outbox table `calendar_change_events` is strictly scoped by `(tenant_id, branch_id)`.
Every query executed by `CalendarStreamController` applies tenant and branch constraints derived strictly from the server-authoritative session (`TenantContext::current()` and `BranchContext::current()`):

```php
$rows = DB::table('calendar_change_events')
    ->where('tenant_id', $tenantId)
    ->where('branch_id', $branchId)
    ->where(function ($q) use ($cursor, $overlap) {
        $q->where('id', '>', $cursor)
            ->orWhere('created_at', '>=', now()->subSeconds($overlap));
    })
    ->orderBy('id')
    ->limit($replayLimit)
    ->get();
```

Any client-supplied parameters attempting to query another branch or tenant (e.g. `?tenant_id=999&branch_id=888`) are discarded by the controller.

---

## 2. High-Water Mark Pruning & Resynchronization Triggers

When the event outbox table is pruned by the scheduled cleanup command (`php artisan calendar:prune-outbox`), older rows beyond retention (`CALENDAR_SSE_RETENTION_HOURS=24`) are deleted from MySQL.
To ensure that a reconnecting client with an ancient cursor does not silently miss events without knowing, the prune command writes the highest pruned event ID to Cache:

```php
Cache::forever('calendar_sse.pruned_through', $maxPrunedId);
```

When a reconnecting client presents a cursor:
1. **`cursor > globalMax` (`cursor_unknown`)**:
   The client presented a future cursor (e.g. forged or from another database).
   Emits `event: calendar.resync_required` with `{"reason": "cursor_unknown"}`.
2. **`cursor < prunedThrough` (`cursor_expired`)**:
   The client's cursor points to rows that have already been deleted from MySQL.
   Emits `event: calendar.resync_required` with `{"reason": "cursor_expired"}`.
3. **`pendingCount > replay_limit` (`replay_too_large`)**:
   More than 200 events occurred during the client's absence.
   Emits `event: calendar.resync_required` with `{"reason": "replay_too_large"}`.

In all three cases, `useRealtimeCalendar.ts` dispatches `onResyncRequired()`, triggering `Calendar.tsx` to execute a fresh range fetch:

```typescript
onResyncRequired: () => {
    if (activeRangeRef.current.start && activeRangeRef.current.end) {
        fetchRangeEvents(activeRangeRef.current.start, activeRangeRef.current.end, dentistFilter);
    } else {
        router.reload({ only: ['appointments'] });
    }
}
```

---

## 3. Overlap Window & Out-of-Order Commit Protection

In a concurrent multi-worker environment, Transaction 1 might insert `calendar_change_events` row ID 105 but take 50ms to commit, while Transaction 2 inserts row ID 106 and commits in 10ms. A query for `id > 106` might otherwise skip row 105.

To prevent this:
- The controller uses an overlap window (`overlap_seconds = 10`):
  `id > cursor OR created_at >= now() - 10s`
- The client-side hook maintains a sliding set of `seenEventIdsRef` (capacity 200).
- If row 105 commits slightly later, it is read and delivered safely; if a row was already delivered, `recordSeenEventId()` returns `true` and drops the duplicate immediately.
