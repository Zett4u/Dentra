# DENTRA Notification Center + Action Center — System Architecture

**Branch:** `feature/dentra-notification-center`  
**Base Commit:** `5827c563ddab31e50415918127d779c0a49ef034`

## 1. Dual-System Separation
- **Notification Center (`notifications`):** Immutable per-user inbox scoped by `(tenant_id, user_id, branch_id)` with independent `read_at`, `archived_at`, and `expires_at` states. Marking a notification read or archived never mutates an operational task.
- **Action Center (`action_items` + `action_item_events`):** Shared branch operational queue supporting hybrid ownership (team queue + optional individual assignment/claim), optimistic concurrency (`version`), and an immutable event audit trail.

## 2. Database Extensions (4 Additive Migrations)
- `2026_12_06_100001_extend_notifications_for_action_center.php`: adds `branch_id`, `action_item_id`, `category`, `priority`, `dedup_key`, `expires_at`, `archived_at`, plus `idx_notif_branch_unread`, `idx_notif_branch_cat`, `idx_notif_action_item`, and nullable-safe unique key `uq_notif_recipient_dedup(tenant_id, user_id, dedup_key)`.
- `2026_12_06_100002_create_action_items_table.php`: creates `action_items` with `uq_ai_active_dedup(tenant_id, active_dedup_key)` cleared to `NULL` on completion/cancellation.
- `2026_12_06_100003_create_action_item_events_table.php`: creates immutable `action_item_events` timeline.
- `2026_12_06_100004_create_user_notification_preferences_table.php`: stores personal sound mode (`all` / `important_only` / `muted`), quiet hours, and timezone per `(tenant_id, user_id)`.

## 3. End-to-End Runtime Flow
1. Domain transaction (`CreateAppointmentAction`, `RescheduleAppointmentAction`, `AppointmentLifecycleService`, `PublicClinicWebsiteController`, `PublicAvailabilityController`, `FollowUpCenterController`, `RecordPaymentTransactionAction`, `BillingInvoiceController`, schedulers) commits atomically.
2. `DomainNotificationDispatcher` enqueues `EmitDomainNotificationsJob` via `$this->afterCommit()` onto the isolated Redis `notifications` queue.
3. `EmitDomainNotificationsJob` executes inside `NotificationRecipientResolver` (constant-query preloaded capability snapshots) + `ActionItemService` + `NotificationOrchestratorService`.
4. `NotificationOrchestratorService` persists personal `Notification` rows and records a PHI-free `sse_events` row (`branch_id` populated), bursts cache key `inertia:unread:{tenantId}:{userId}:{branchId}`, and publishes immediately post-commit to Redis Stream/PubSub (`dentra:sse:tenant:{tenantId}`).
5. `routes/console.php` schedules `realtime:relay-outbox --once --batch=100 --lease=60` every minute as an automatic fallback relay.
6. `useClinicRealtime.ts` consumes `notification.created`, `notification.read_sync`, `action_item.changed`, `auth_revoked`, and `reconciliation_required` over the existing Node 22 SSE gateway.
