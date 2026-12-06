# DENTRA Notification Event Catalog

Defined canonically in `app/Domains/Notification/Catalog/NotificationEventCatalog.php` and formatted cleanly in `app/Domains/Notification/Services/DomainNotificationDispatcher.php`.

| Event Key | Producer | Category | Priority | Capabilities Required | Creates/Updates Action Item? | Target Destination |
|---|---|---|---|---|---|---|
| `appointment.request_received` | `PublicClinicWebsiteController::book` | `appointments` | `high` | `appointments.manage_status` \| `appointments.create` | Yes (`scheduling_confirmation`) | `/app/calendar?date={day}&appointment_id={id}` |
| `appointment.confirmed` | `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction`, `AppointmentLifecycleService`, `PatientAppointmentConfirmationController` | `appointments` | `normal` | `appointments.view` | Auto-closes `appointment_confirmation` / `appointment_no_show_followup` | `/app/calendar?date={day}&appointment_id={id}` |
| `appointment.pending_confirmation` | `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction` | `appointments` | `normal` | `appointments.manage_status` | No | `/app/calendar?date={day}&appointment_id={id}` |
| `appointment.rescheduled` | `RescheduleAppointmentAction` | `appointments` | `high` | `appointments.view` | Yes if `pending_confirmation` | `/app/calendar?date={day}&appointment_id={id}` |
| `appointment.cancelled` | `AppointmentLifecycleService` | `appointments` | `high` | `appointments.view` | Auto-cancels open slot tasks | `/app/calendar?date={day}&appointment_id={id}` |
| `appointment.no_show` | `AppointmentLifecycleService`, `MarkElapsedAppointmentsNoShowCommand` | `appointments` | `high` | `appointments.manage_status` \| `appointments.view` | Yes (`no_show_recovery`) | `/app/calendar?date={day}&appointment_id={id}` |
| `availability.submitted` | `PublicAvailabilityController::submit` | `availability` | `high` | `appointments.create` \| `appointments.view` | Yes (`availability_review`); closes unanswered follow-up | `/app/follow-ups?tab=ready_to_schedule&invitation_id={id}` |
| `availability.confirmed` / `declined` / `superseded` / `cancelled` | `FollowUpCenterController` | `availability` | `normal` | `appointments.view` (assigned doc) | Auto-closes active availability tasks | `/app/calendar` (confirmed) / `/app/follow-ups` |
| `availability.expired` | `EvaluateAvailabilityInvitationsCommand` (`expires_at <= now('UTC')`) | `availability` | `normal` | `appointments.create` | Closes Day-3 task; opens `availability_reinvite` | `/app/follow-ups?tab=all&invitation_id={id}` |
| `availability.unanswered_day3` | `EvaluateAvailabilityInvitationsCommand` (`72h` UTC) | `availability` | `high` | `appointments.create` \| `appointments.view` | Creates shared `availability_followup` (`availability_unanswered`) | `/app/follow-ups?tab=pending_confirmation&invitation_id={id}` |
| `availability.unanswered_day7_overdue` | `EvaluateAvailabilityInvitationsCommand` (`168h` UTC) | `availability` | `urgent` | `appointments.create` \| `appointments.manage_status` | Escalates existing task to `overdue` / `urgent` | `/app/notifications?tab=actions&task_id={taskId}` |
| `followup.due_soon` / `followup.overdue` | `EvaluateClinicalFollowUpsCommand` | `followups` | `normal` / `urgent` | `reminders.manage` \| `appointments.create` | Creates/escalates `clinical_recall` | `/app/follow-ups?section=clinical_recalls&followup_id={id}` |
| `billing.payment_received` / `billing.invoice_voided` | `RecordPaymentTransactionAction`, `BillingInvoiceController` | `billing` | `normal` / `high` | `billing.view` | No | `/app/billing/invoices/{invoiceId}` |
| `delivery.terminal_failed` | `SendClinicTransactionalEmailJob`, `SendAppointmentConfirmationEmailJob` (excludes safelist/stale skips) | `deliveries` | `urgent` | `reminders.manage` | Yes (`delivery_recovery`) | `/app/follow-ups?section=email_log` |
| `action_item.reassigned` | `ActionItemController::reassign` | `tasks` | `high` | `notifications.view` (specific recipient) | Links existing `ActionItem` | `/app/notifications?tab=actions&task_id={id}` |
