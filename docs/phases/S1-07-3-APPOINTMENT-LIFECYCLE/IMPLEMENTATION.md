# S1-07.3 Implementation — Appointment Status Lifecycle Management

## 1. Database Schema
Migration `2026_01_01_000040_create_appointment_status_histories_table.php`:
```sql
CREATE TABLE `appointment_status_histories` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `tenant_id` bigint unsigned NOT NULL,
  `branch_id` bigint unsigned NOT NULL,
  `appointment_id` bigint unsigned NOT NULL,
  `from_status` varchar(32) NOT NULL,
  `to_status` varchar(32) NOT NULL,
  `actor_user_id` bigint unsigned NOT NULL,
  `revision` int unsigned NOT NULL,
  `reason_code` varchar(64) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ash_tenant_appt_idx` (`tenant_id`, `appointment_id`),
  KEY `ash_branch_status_idx` (`branch_id`, `to_status`),
  KEY `ash_created_at_idx` (`created_at`)
);
```

## 2. Domain Lifecycle Service
Located at `app/Domains/Appointment/Services/AppointmentLifecycleService.php`.
Key methods:
- `confirm(int $appointmentId, int $actorUserId, ?int $expectedRevision, ?string $idempotencyKey): array`
- `cancel(int $appointmentId, int $actorUserId, string $reasonCode, ?string $notes, ?int $expectedRevision, ?string $idempotencyKey): array`
- `markNoShow(int $appointmentId, int $actorUserId, ?string $notes, ?int $expectedRevision, ?string $idempotencyKey): array`
- `canTransition(string $fromStatus, string $toStatus): bool`

## 3. Concurrency Safety & Mutex Locking
- Implements pessimistic row lock `SELECT ... FOR UPDATE` inside `DB::transaction()`.
- Validates optimistic lock `expected_revision`.
- Idempotency key lookup checks `appointment_idempotency_keys` table to guarantee safe client retries.

## 4. UI Layer Enhancements
- `AppointmentQuickView.tsx`: Added action buttons for Confirm (`pending_confirmation`), Cancel, and Mark No-Show.
- `CancelAppointmentModal`: Integrated structured cancellation dropdown matching domain dictionary (`patient_request`, `patient_illness`, `dentist_unavailable`, `clinic_emergency`, `duplicate_booking`, `financial_insurance`, `other`).
- `clinic-calendar.css`: Resolved FullCalendar v7 `.fc-classic-hbn` opacity bug so horizontal and vertical gridlines remain visible on all 7 days in Week and Day views.
