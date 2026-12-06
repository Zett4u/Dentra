# DENTRA Action Center Workflow & Concurrency Model

1. **Hybrid Shared Ownership:** `action_items` holds one shared record per active workflow instance (`uq_ai_active_dedup` prevents duplicates while active; cleared to `NULL` on terminal completion/cancellation so future workflow cycles succeed).
2. **Lifecycle States:** Active: `open` -> `claimed` -> `in_progress` -> `overdue`. Terminal: `completed`, `cancelled`.
3. **Optimistic Concurrency & Pessimistic Row Lock:** Every mutation (`claim`, `release`, `reassign`, `complete`, `cancel`) acquires `lockForUpdate()`, verifies `version === expected_version`, increments `version`, and returns HTTP `409 OPTIMISTIC_LOCK_CONFLICT` with the fresh task snapshot on concurrent races.
4. **Authorized Reassignment:** Restricted to `org_owner`, `admin`, `branch_admin`, `appointments.manage_status`, or `users.manage`; verifies target user holds active `TenantMembership`, active `BranchMembership` (or org-admin bypass), and `$item->required_capability`, emitting `action_item.reassigned` to the target user.
5. **Availability 72h (Day 3) & 168h (Day 7) Escalation (`availability:evaluate-followups`):**
   - Evaluates strictly in UTC (`now('UTC')->subHours(72)` / `subHours(168)`), bounded via `chunkById(100)` + distributed `Cache::lock`.
   - Stops cleanly if invitation becomes `submitted`, `reviewed`, `confirmed`, `declined`, `superseded`, `cancelled`, or `expired`.
   - At Day 7 (`>= 168h`), `ActionItemService::escalateOverdue()` promotes status to `overdue` / `urgent`, sets `escalated_at`, preserves authorized original owner (or releases if revoked), and writes immutable `escalated` event into `action_item_events`.
