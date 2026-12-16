<?php

namespace App\Domains\Notification\Services;

use App\Jobs\EmitDomainNotificationsJob;
use App\Models\Appointment;
use App\Models\ClinicalFollowUp;
use App\Models\NotificationDelivery;
use App\Models\PatientAvailabilityInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;

/**
 * Non-blocking domain notification dispatcher.
 * Queues asynchronous fanout onto the isolated `notifications` queue after commit
 * and never fails the enclosing clinical/billing/scheduling transaction.
 */
class DomainNotificationDispatcher
{
    /**
     * @param  array<string, mixed>  $payload
     */
    public function dispatch(array $payload): void
    {
        try {
            EmitDomainNotificationsJob::dispatch($payload);
        } catch (\Throwable $e) {
            Log::warning('Notification dispatch failed non-fatally: '.$e->getMessage(), [
                'event_type' => $payload['event_type'] ?? null,
                'tenant_id' => $payload['tenant_id'] ?? null,
                'resource_id' => $payload['resource_id'] ?? null,
            ]);
        }
    }

    /**
     * Execute notification dispatch synchronously inside queue-free test or scheduler flows safely.
     *
     * @param  array<string, mixed>  $payload
     */
    public function dispatchSyncSafe(array $payload): void
    {
        try {
            EmitDomainNotificationsJob::dispatchSync($payload);
        } catch (\Throwable $e) {
            Log::warning('Synchronous notification dispatch failed non-fatally: '.$e->getMessage(), [
                'event_type' => $payload['event_type'] ?? null,
                'tenant_id' => $payload['tenant_id'] ?? null,
            ]);
        }
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    public function dispatchAppointmentEvent(
        Appointment $appointment,
        string $eventType,
        ?int $actorUserId = null,
        array $extra = []
    ): void {
        $tenantId = (int) $appointment->tenant_id;
        $branchId = (int) $appointment->branch_id;
        if ($tenantId <= 0 || $branchId <= 0) {
            return;
        }

        $appointment->loadMissing([
            'patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
            'dentist',
            'branch' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
        ]);
        $patient = $appointment->patient;
        $patientName = $patient
            ? (trim("{$patient->first_name} {$patient->last_name}") ?: 'Patient')
            : 'Patient';
        $doctorName = $appointment->dentist
            ? 'Dr. '.trim("{$appointment->dentist->first_name} {$appointment->dentist->last_name}")
            : 'Clinic Doctor';

        $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
            ? $appointment->appointment_day->format('Y-m-d')
            : substr((string) $appointment->appointment_day, 0, 10);
        $scheduleLabel = $this->formatAppointmentScheduleLabel($appointment, $dayStr);

        [$title, $bodyWithPatient, $bodyRedacted, $actionLabel] = match ($eventType) {
            'appointment.request_received' => [
                'Appointment Request Received',
                "New appointment request from {$patientName} for {$scheduleLabel} with {$doctorName}.",
                "New appointment request awaiting review for {$scheduleLabel} with {$doctorName}.",
                'Review Appointment',
            ],
            'appointment.confirmed' => [
                'Appointment Confirmed',
                "{$patientName}'s appointment for {$scheduleLabel} with {$doctorName} is confirmed.",
                "Appointment scheduled for {$scheduleLabel} with {$doctorName} is confirmed.",
                'View Appointment',
            ],
            'appointment.pending_confirmation' => [
                'Confirmation Required',
                "{$patientName} ({$scheduleLabel}) is awaiting confirmation.",
                "Appointment for {$scheduleLabel} is awaiting confirmation.",
                'Review Appointment',
            ],
            'appointment.rescheduled' => ! empty($extra['pending_approval_request']) ? [
                'Patient Requested Reschedule (Approval Needed)',
                "{$patientName} requested to move {$scheduleLabel} to {$extra['requested_schedule_label']} with {$doctorName}.",
                "A patient requested to reschedule {$scheduleLabel} to {$extra['requested_schedule_label']} with {$doctorName}.",
                'Review Reschedule Request',
            ] : (! empty($extra['patient_initiated']) ? [
                'Patient Rescheduled Appointment',
                "{$patientName} rescheduled via email link to {$scheduleLabel} with {$doctorName}.",
                "A patient rescheduled via email link to {$scheduleLabel} with {$doctorName}.",
                'Review New Schedule',
            ] : [
                'Appointment Rescheduled',
                "{$patientName}'s visit moved to {$scheduleLabel} with {$doctorName}.",
                "An appointment with {$doctorName} was rescheduled to {$scheduleLabel}.",
                'View New Schedule',
            ]),
            'appointment.cancelled' => [
                'Appointment Cancelled',
                "{$patientName}'s appointment on {$scheduleLabel} was cancelled.",
                "An appointment scheduled for {$scheduleLabel} was cancelled.",
                'View Details',
            ],
            'appointment.no_show' => [
                'Appointment Marked No-Show',
                "{$patientName} missed the scheduled {$scheduleLabel} visit with {$doctorName}.",
                "Scheduled {$scheduleLabel} visit with {$doctorName} was marked no-show.",
                'Follow Up',
            ],
            default => [
                'Appointment Updated',
                "Appointment update for {$patientName} ({$scheduleLabel}).",
                "Appointment update for {$scheduleLabel}.",
                'View Appointment',
            ],
        };

        $payload = [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => $eventType,
            'resource_type' => 'appointment',
            'resource_id' => (int) $appointment->id,
            'patient_id' => $appointment->patient_id ? (int) $appointment->patient_id : null,
            'patient_name' => $patientName,
            'actor_user_id' => $actorUserId,
            'target_doctor_ids' => $appointment->dentist_user_id ? [(int) $appointment->dentist_user_id] : [],
            'title' => $title,
            'body' => $bodyWithPatient,
            'body_redacted' => $bodyRedacted,
            'schedule_label' => $scheduleLabel,
            'action_label' => $actionLabel,
            'action_url' => "/app/calendar?date={$dayStr}&appointment_id={$appointment->id}&source=notification",
            'dedup_base_key' => "{$eventType}:{$tenantId}:{$appointment->id}:v".($appointment->revision ?? 1),
        ];

        // Shared operational tasks vs automatic task closure
        if (! empty($extra['pending_approval_request']) && ! empty($extra['reschedule_request_id'])) {
            $reqId = (int) $extra['reschedule_request_id'];
            $requestedSchedule = (string) ($extra['requested_schedule_label'] ?? $scheduleLabel);
            $payload['action_url'] = "/app/calendar?date={$dayStr}&appointment_id={$appointment->id}&reschedule_request_id={$reqId}&source=notification";
            $payload['dedup_base_key'] = "appointment.reschedule_requested:{$tenantId}:{$appointment->id}:req{$reqId}";
            $payload['action_item'] = [
                'queue_key' => 'scheduling_confirmation',
                'item_type' => 'appointment_reschedule_approval',
                'required_capability' => 'appointments.manage_status',
                'title' => "Approve reschedule request — {$requestedSchedule}",
                'summary' => $bodyWithPatient,
                'dedup_key' => "appt_resched_req:{$tenantId}:{$appointment->id}:{$reqId}",
                'due_at' => $appointment->scheduled_start_at ?? ($dayStr ? CarbonImmutable::parse($dayStr)->endOfDay() : null),
                'metadata' => [
                    'reschedule_request_id' => $reqId,
                    'appointment_id' => (int) $appointment->id,
                    'original_day' => (string) ($extra['original_day'] ?? $dayStr),
                    'requested_day' => (string) ($extra['requested_day'] ?? $dayStr),
                    'time_label' => (string) ($extra['time_label'] ?? ''),
                    'duration_minutes' => (int) ($extra['duration_minutes'] ?? 60),
                    'patient_reason' => $extra['patient_reason'] ?? null,
                ],
            ];
        } elseif ($eventType === 'appointment.request_received' || ($eventType === 'appointment.rescheduled' && $appointment->status === 'pending_confirmation')) {
            $payload['action_item'] = [
                'queue_key' => 'scheduling_confirmation',
                'item_type' => 'appointment_confirmation',
                'required_capability' => 'appointments.manage_status',
                'title' => "Confirm appointment request — {$scheduleLabel}",
                'summary' => $bodyWithPatient,
                'dedup_key' => "appt_confirm:{$tenantId}:{$appointment->id}",
                'due_at' => $appointment->scheduled_start_at ?? ($dayStr ? CarbonImmutable::parse($dayStr)->endOfDay() : null),
            ];
            if ($eventType === 'appointment.rescheduled') {
                $payload['close_action_items'] = [
                    'status' => 'completed',
                    'note' => 'Closed prior reschedule/no-show tasks on appointment reschedule.',
                    'item_types' => ['appointment_no_show_followup', 'appointment_reschedule_approval'],
                ];
            }
        } elseif ($eventType === 'appointment.rescheduled') {
            $payload['close_action_items'] = [
                'status' => 'completed',
                'note' => 'Closed prior appointment tasks on reschedule.',
                'item_types' => ['appointment_confirmation', 'appointment_no_show_followup', 'appointment_reschedule_approval'],
            ];
        } elseif ($eventType === 'appointment.no_show') {
            $payload['action_item'] = [
                'queue_key' => 'no_show_recovery',
                'item_type' => 'appointment_no_show_followup',
                'required_capability' => 'appointments.manage_status',
                'title' => "No-show recovery — {$scheduleLabel}",
                'summary' => $bodyWithPatient,
                'dedup_key' => "appt_noshow:{$tenantId}:{$appointment->id}:v".($appointment->revision ?? 1),
                'due_at' => now()->addHours(24),
            ];
            $payload['close_action_items'] = [
                'status' => 'cancelled',
                'note' => 'Cancelled pending confirmation task when appointment elapsed to no-show.',
                'item_types' => ['appointment_confirmation', 'appointment_reschedule_approval'],
            ];
        } elseif (in_array($eventType, ['appointment.confirmed', 'appointment.cancelled'], true)) {
            $payload['close_action_items'] = [
                'status' => $eventType === 'appointment.cancelled' ? 'cancelled' : 'completed',
                'note' => "Closed automatically on {$eventType}.",
                'item_types' => ['appointment_confirmation', 'appointment_no_show_followup', 'appointment_reschedule_approval'],
            ];
        }

        if (! empty($extra['sync'])) {
            $this->dispatchSyncSafe(array_merge($payload, $extra));

            return;
        }

        $this->dispatch(array_merge($payload, $extra));
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    public function dispatchAvailabilityEvent(
        PatientAvailabilityInvitation $invitation,
        string $eventType,
        ?int $actorUserId = null,
        array $extra = []
    ): void {
        $invitation->loadMissing([
            'patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
            'invitedBy',
        ]);
        $tenantId = (int) $invitation->tenant_id;
        $branchId = (int) $invitation->branch_id;
        if ($tenantId <= 0 || $branchId <= 0) {
            return;
        }

        $patientName = $invitation->patient
            ? (trim("{$invitation->patient->first_name} {$invitation->patient->last_name}") ?: 'Patient')
            : 'Patient';

        [$title, $body, $redacted, $tab, $actionLabel] = match ($eventType) {
            'availability.submitted' => [
                'Patient Availability Submitted',
                "{$patientName} submitted preferred appointment availability.",
                'A patient submitted preferred appointment availability for scheduling.',
                'ready_to_schedule',
                'Review Availability',
            ],
            'availability.confirmed' => [
                'Availability Confirmed & Booked',
                "Appointment scheduled from {$patientName}'s availability submission.",
                'An availability submission was confirmed into an appointment.',
                'all',
                'View Calendar',
            ],
            'availability.declined' => [
                'Availability Declined',
                "{$patientName}'s submitted availability was declined by clinic staff.",
                'A submitted availability request was declined.',
                'all',
                'View Follow-Ups',
            ],
            'availability.superseded' => [
                'New Availability Requested',
                "Previous availability request for {$patientName} was superseded by a new invitation.",
                'An availability request was superseded by a newer invitation.',
                'all',
                'View Follow-Ups',
            ],
            'availability.cancelled' => [
                'Availability Request Cancelled',
                "Availability invitation for {$patientName} was cancelled.",
                'An availability invitation was cancelled.',
                'all',
                'View Follow-Ups',
            ],
            'availability.expired' => [
                'Availability Invitation Expired',
                "{$patientName}'s availability link expired without a response.",
                'An availability invitation expired without patient response.',
                'all',
                'Send New Link',
            ],
            'availability.unanswered_day3' => [
                'Day 3 Follow-Up: Unanswered Availability',
                "{$patientName} has not responded after 72 hours. Follow up with the patient.",
                'An availability invitation has been unanswered for 72 hours.',
                'all',
                'Review Follow-Up',
            ],
            'availability.unanswered_day7_overdue' => [
                'Overdue (Day 7): Unanswered Availability',
                "{$patientName}'s availability invitation has gone unanswered for 7 days and needs team attention.",
                'An availability invitation is 7 days overdue and escalated to the branch team queue.',
                'all',
                'Open Task',
            ],
            default => [
                'Availability Updated',
                "Availability update for {$patientName}.",
                'Availability invitation updated.',
                'all',
                'View Follow-Ups',
            ],
        };

        $actionUrl = ($eventType === 'availability.confirmed' && $invitation->appointment_id)
            ? "/app/calendar?appointment_id={$invitation->appointment_id}&source=notification"
            : "/app/follow-ups?tab={$tab}&invitation_id={$invitation->id}";

        $payload = [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => $eventType,
            'resource_type' => 'availability_invitation',
            'resource_id' => (int) $invitation->id,
            'patient_id' => (int) $invitation->patient_id,
            'patient_name' => $patientName,
            'actor_user_id' => $actorUserId,
            'target_doctor_ids' => $invitation->invited_by_user_id ? [(int) $invitation->invited_by_user_id] : [],
            'title' => $title,
            'body' => $body,
            'body_redacted' => $redacted,
            'action_label' => $actionLabel,
            'action_url' => $actionUrl,
            'dedup_base_key' => "{$eventType}:{$tenantId}:{$invitation->id}:v{$invitation->version}",
        ];

        if ($eventType === 'availability.submitted') {
            $payload['action_item'] = [
                'queue_key' => 'availability_review',
                'item_type' => 'availability_submitted_review',
                'required_capability' => 'appointments.create',
                'title' => 'Review patient availability submission',
                'summary' => $body,
                'dedup_key' => "avail_submit:{$tenantId}:{$invitation->id}",
                'due_at' => now()->addHours(24),
            ];
            $payload['close_action_items'] = [
                'status' => 'completed',
                'note' => 'Patient submitted availability; follow-up task closed.',
                'item_types' => ['availability_unanswered'],
            ];
        } elseif (in_array($eventType, ['availability.confirmed', 'availability.declined', 'availability.superseded', 'availability.cancelled'], true)) {
            $payload['close_action_items'] = [
                'status' => $eventType === 'availability.cancelled' ? 'cancelled' : 'completed',
                'note' => "Closed on {$eventType}.",
                'item_types' => ['availability_submitted_review', 'availability_unanswered', 'availability_expired_reinvite'],
            ];
        } elseif ($eventType === 'availability.expired') {
            $payload['close_action_items'] = [
                'status' => 'cancelled',
                'note' => 'Invitation expired before patient response.',
                'item_types' => ['availability_unanswered'],
            ];
            $payload['action_item'] = [
                'queue_key' => 'availability_followup',
                'item_type' => 'availability_expired_reinvite',
                'required_capability' => 'appointments.create',
                'title' => 'Re-invite expired availability link',
                'summary' => $body,
                'dedup_key' => "avail_expired:{$tenantId}:{$invitation->id}",
                'due_at' => now()->addHours(24),
            ];
        }

        if (! empty($extra['sync'])) {
            $this->dispatchSyncSafe(array_merge($payload, $extra));

            return;
        }

        $this->dispatch(array_merge($payload, $extra));
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    public function dispatchClinicalFollowUpEvent(
        ClinicalFollowUp $followUp,
        string $eventType,
        array $extra = []
    ): void {
        $followUp->loadMissing([
            'patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
        ]);
        $tenantId = (int) $followUp->tenant_id;
        $branchId = (int) $followUp->branch_id;
        if ($tenantId <= 0 || $branchId <= 0) {
            return;
        }

        $patientName = $followUp->patient
            ? (trim("{$followUp->patient->first_name} {$followUp->patient->last_name}") ?: 'Patient')
            : 'Patient';
        $dueStr = $followUp->recommended_due_date instanceof \DateTimeInterface
            ? $followUp->recommended_due_date->format('M j, Y')
            : (string) $followUp->recommended_due_date;

        $isOverdue = $eventType === 'followup.overdue';
        $filter = $isOverdue ? 'overdue' : 'upcoming';

        $payload = [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => $eventType,
            'resource_type' => 'clinical_follow_up',
            'resource_id' => (int) $followUp->id,
            'patient_id' => (int) $followUp->patient_id,
            'patient_name' => $patientName,
            'target_doctor_ids' => $followUp->responsible_user_id ? [(int) $followUp->responsible_user_id] : [],
            'title' => $isOverdue ? 'Clinical Follow-Up Overdue' : 'Clinical Follow-Up Due Soon',
            'body' => $isOverdue
                ? "{$patientName}'s follow-up (due {$dueStr}) is overdue."
                : "{$patientName} has a clinical follow-up due {$dueStr}.",
            'body_redacted' => $isOverdue
                ? "A clinical follow-up due {$dueStr} is overdue."
                : "A clinical follow-up is due {$dueStr}.",
            'action_label' => 'Open Follow-Up',
            'action_url' => "/app/follow-ups?section=clinical_recalls&clinical_filter={$filter}&followup_id={$followUp->id}",
            'dedup_base_key' => "{$eventType}:{$tenantId}:{$followUp->id}:{$dueStr}",
            'action_item' => $extra['action_item'] ?? [
                'queue_key' => 'clinical_recall',
                'item_type' => 'clinical_followup_outreach',
                'required_capability' => 'reminders.manage',
                'title' => $isOverdue ? "Overdue recall — {$dueStr}" : "Clinical recall due — {$dueStr}",
                'summary' => "{$patientName} ({$dueStr})",
                'dedup_key' => "clinical_recall:{$tenantId}:{$followUp->id}",
                'due_at' => $followUp->recommended_due_date,
                'assigned_user_id' => $followUp->responsible_user_id,
            ],
        ];

        if (! empty($extra['sync'])) {
            $this->dispatchSyncSafe(array_merge($payload, $extra));

            return;
        }

        $this->dispatch(array_merge($payload, $extra));
    }

    public function dispatchBillingEvent(
        int $tenantId,
        int $branchId,
        int $invoiceId,
        ?int $patientId,
        string $patientName,
        string $eventType,
        string $invoiceNumber,
        float $amount = 0.0,
        ?int $actorUserId = null,
        ?int $paymentTransactionId = null
    ): void {
        if ($tenantId <= 0 || $branchId <= 0) {
            return;
        }

        $formattedAmount = number_format($amount, 2);
        [$title, $body, $redacted] = match ($eventType) {
            'billing.payment_received' => [
                'Payment Received',
                "Payment of PHP {$formattedAmount} recorded for {$patientName} (Invoice {$invoiceNumber}).",
                "Payment of PHP {$formattedAmount} recorded on Invoice {$invoiceNumber}.",
            ],
            'billing.payment_reversed' => [
                'Payment Reversed',
                "Payment reversal of PHP {$formattedAmount} recorded for {$patientName} (Invoice {$invoiceNumber}).",
                "Payment reversal of PHP {$formattedAmount} recorded on Invoice {$invoiceNumber}.",
            ],
            'billing.invoice_voided' => [
                'Invoice Voided',
                "Invoice {$invoiceNumber} for {$patientName} was voided.",
                "Invoice {$invoiceNumber} was voided.",
            ],
            default => [
                'Billing Payment Issue',
                "Payment action required on Invoice {$invoiceNumber} for {$patientName}.",
                "Payment action required on Invoice {$invoiceNumber}.",
            ],
        };

        $dedupSuffix = $paymentTransactionId !== null && $paymentTransactionId > 0
            ? "tx{$paymentTransactionId}"
            : now()->format('YmdHisv');

        $payload = [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => $eventType,
            'resource_type' => 'invoice',
            'resource_id' => $invoiceId,
            'patient_id' => $patientId,
            'patient_name' => $patientName,
            'actor_user_id' => $actorUserId,
            'title' => $title,
            'body' => $body,
            'body_redacted' => $redacted,
            'action_label' => 'View Invoice',
            'action_url' => "/app/billing/invoices/{$invoiceId}",
            'dedup_base_key' => "{$eventType}:{$tenantId}:{$invoiceId}:{$dedupSuffix}",
        ];

        if ($eventType === 'billing.payment_failed') {
            $payload['action_item'] = [
                'queue_key' => 'billing_recovery',
                'item_type' => 'billing_payment_recovery',
                'required_capability' => 'billing.process_payment',
                'title' => "Resolve payment on Invoice {$invoiceNumber}",
                'summary' => $body,
                'dedup_key' => "billing_fail:{$tenantId}:{$invoiceId}",
                'due_at' => now()->addHours(24),
            ];
        }

        $this->dispatch($payload);
    }

    public function dispatchTerminalDeliveryFailure(NotificationDelivery $delivery, string $reason): void
    {
        $tenantId = (int) $delivery->tenant_id;
        $branchId = (int) ($delivery->branch_id ?: 0);
        if ($tenantId <= 0 || $branchId <= 0) {
            return;
        }

        // Do not generate staff notifications for staging allowlist test blocks or intentionally stale suppression
        if (str_contains($reason, 'staging recipient safelist') || str_contains($reason, 'Suppressed stale')) {
            return;
        }

        $this->dispatch([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => 'delivery.terminal_failed',
            'resource_type' => 'notification_delivery',
            'resource_id' => (int) $delivery->id,
            'patient_id' => $delivery->patient_id ? (int) $delivery->patient_id : null,
            'title' => 'Patient Email Delivery Failed',
            'body' => "A patient notification ({$delivery->event_type}) failed permanently and requires manual follow-up.",
            'body_redacted' => "A notification delivery ({$delivery->event_type}) failed permanently.",
            'action_label' => 'Check Email Log',
            'action_url' => '/app/follow-ups?section=email_log',
            'dedup_base_key' => "delivery.terminal_failed:{$tenantId}:{$delivery->id}",
            'action_item' => [
                'queue_key' => 'delivery_recovery',
                'item_type' => 'delivery_terminal_followup',
                'required_capability' => 'reminders.manage',
                'title' => "Email delivery failed ({$delivery->event_type})",
                'summary' => TransactionalEmailService::sanitizeErrorMessage($reason),
                'dedup_key' => "delivery_fail:{$tenantId}:{$delivery->id}",
                'due_at' => now()->addHours(12),
            ],
        ]);
    }

    private function formatAppointmentScheduleLabel(Appointment $appointment, string $dayStr): string
    {
        $dateLabel = $dayStr !== ''
            ? CarbonImmutable::parse($dayStr)->format('M j, Y')
            : 'Scheduled Date';

        if ($appointment->scheduling_type === 'fixed_one_hour' && $appointment->scheduled_start_at) {
            $tz = $appointment->branch?->getTimezone() ?? 'Asia/Manila';
            $timeLabel = CarbonImmutable::parse($appointment->scheduled_start_at, $tz)->format('g:i A');

            return "{$dateLabel} at {$timeLabel}";
        }

        return "{$dateLabel} (Open-Time)";
    }
}
