<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Data\ClinicEmailIdentity;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class TransactionalEmailService
{
    private ClinicEmailIdentityResolver $identityResolver;

    public function __construct(?ClinicEmailIdentityResolver $identityResolver = null)
    {
        $this->identityResolver = $identityResolver ?? new ClinicEmailIdentityResolver;
    }

    /**
     * Resolve the patient email resolution status:
     * 'valid' | 'missing' | 'invalid_format' | 'decryption_failed'
     *
     * @return array{email: ?string, status: string, error: ?string}
     */
    public function resolvePatientEmailStatus(?Patient $patient): array
    {
        if (! $patient) {
            return ['email' => null, 'status' => 'missing', 'error' => 'No patient record associated.'];
        }

        if (empty($patient->email_ciphertext)) {
            return ['email' => null, 'status' => 'missing', 'error' => 'Patient record does not have a valid email address.'];
        }

        try {
            $email = trim((string) ($patient->email ?? ''));
        } catch (\Throwable $e) {
            Log::warning("resolvePatientEmailStatus: Decryption failed for patient #{$patient->id}: ".$e->getMessage());

            return ['email' => null, 'status' => 'decryption_failed', 'error' => 'Patient email decryption failed.'];
        }

        if ($email === '' || ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return ['email' => null, 'status' => 'invalid_format', 'error' => 'Patient email format is invalid.'];
        }

        return ['email' => $email, 'status' => 'valid', 'error' => null];
    }

    /**
     * Resolve a valid patient email address or null when absent/invalid/decryption failed.
     */
    public function resolvePatientEmail(?Patient $patient): ?string
    {
        return $this->resolvePatientEmailStatus($patient)['email'];
    }

    /**
     * Resolve the verified clinic / branch reply-to email address.
     * Delegates to centralized ClinicEmailIdentityResolver while preserving backwards-compatibility.
     */
    public function resolveReplyToEmail(?Branch $branch, ?Tenant $tenant): ?string
    {
        return $this->identityResolver->resolve($tenant, $branch)->replyToEmail;
    }

    /**
     * Resolve the centralized clinic email identity.
     */
    public function resolveClinicIdentity(?Tenant $tenant, ?Branch $branch): ClinicEmailIdentity
    {
        return $this->identityResolver->resolve($tenant, $branch);
    }

    /**
     * Mask email address for PHI-safe audit and non-privileged display while keeping reference identifiable.
     */
    public static function maskEmail(?string $email): string
    {
        if (! $email || ! str_contains($email, '@')) {
            return 'no-email@clinic.local';
        }
        [$local, $domain] = explode('@', $email, 2);
        $maskedLocal = strlen($local) <= 2
            ? substr($local, 0, 1).'***'
            : substr($local, 0, 2).'***'.substr($local, -1);

        return "{$maskedLocal}@{$domain}";
    }

    /**
     * Redact email addresses and token/secret patterns from transport errors before DB or log persistence.
     */
    public static function sanitizeErrorMessage(string $message): string
    {
        $redacted = preg_replace('/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/', '[REDACTED_EMAIL]', $message) ?? $message;
        $redacted = preg_replace('/((?:reset-password|invitations\/workforce|appointments\/confirm)\/)[^\s?#]+/i', '$1[REDACTED_TOKEN]', $redacted) ?? $redacted;
        $redacted = preg_replace('/((?:token|password|secret|key)=)[^\s&]+/i', '$1[REDACTED_TOKEN]', $redacted) ?? $redacted;
        $redacted = preg_replace('/Bearer\s+[A-Za-z0-9._-]+/i', 'Bearer [REDACTED_TOKEN]', $redacted) ?? $redacted;

        return substr($redacted, 0, 240);
    }

    /**
     * Classify transport/provider exceptions into permanent vs. transient failures so invalid or
     * rejected addresses never enter pointless retry loops.
     */
    public static function isPermanentDeliveryFailure(\Throwable $e): bool
    {
        $msg = strtolower($e->getMessage());

        foreach ([
            '550 ', '550-', '551 ', '552 ', '553 ', '554 ',
            '5.1.1', '5.1.2', '5.1.10',
            'user unknown',
            'mailbox unavailable',
            'no such user',
            'does not exist',
            'recipient address rejected',
            'address rejected',
            'invalid address',
            'invalid recipient',
            'rfc 2822',
            'rfc-2822',
            'relay access denied',
        ] as $needle) {
            if (str_contains($msg, $needle)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Queue a transactional appointment lifecycle email (created/confirmed, rescheduled, cancelled, reminder)
     * strictly after the enclosing DB transaction commits.
     *
     * @param  array<string, string>  $extra
     */
    public function dispatchAppointmentEmail(
        Appointment $appointment,
        string $eventType,
        ?int $actorUserId = null,
        ?string $confirmationUrl = null,
        ?string $milestone = null,
        ?string $customIdempotencyKey = null,
        array $extra = []
    ): ?NotificationDelivery {
        $appointment->loadMissing(['patient', 'dentist', 'tenant', 'branch']);
        $patient = $appointment->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($appointment->tenant, $appointment->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';
        $dentist = $appointment->dentist;
        $doctorName = User::formatDoctorName($dentist, 'Assigned Dentist');

        $branchTimezone = $appointment->branch?->getTimezone() ?? $appointment->tenant?->timezone ?? 'Asia/Manila';
        $dateLabel = $appointment->scheduling_type === 'open_time'
            ? ($appointment->appointment_day?->format('l, M j, Y').' (Open-Time Arrival)')
            : ($appointment->scheduled_start_at
                ? Carbon::parse($appointment->scheduled_start_at->format('Y-m-d H:i:s'), $branchTimezone)->format('l, M j, Y • g:i A')
                : ($appointment->appointment_day?->format('l, M j, Y') ?? 'Scheduled Date'));

        $footerNote = null;

        [$subject, $heading, $intro] = match ($eventType) {
            'appointment.request_received' => [
                "Appointment Request Received — Pending Confirmation ({$clinicName})",
                'Appointment Request Received',
                "Thank you for requesting an appointment at {$clinicName}. Your request is currently pending confirmation by our clinic team and is not yet confirmed.",
            ],
            'appointment.created', 'appointment.confirmation_requested' => [
                "Appointment Confirmation Request — {$clinicName}",
                'Please Confirm Your Upcoming Appointment',
                "Your appointment request at {$clinicName} is awaiting confirmation. Please review the details below and confirm your booking.",
            ],
            'appointment.confirmed' => [
                "Appointment Confirmed — {$clinicName}",
                'Your Appointment is Confirmed',
                "Thank you for choosing {$clinicName}. Your upcoming dental appointment is confirmed.",
            ],
            'appointment.rescheduled', 'appointment.rescheduled_pending' => [
                "Appointment Rescheduled — Pending Confirmation ({$clinicName})",
                'Rescheduled Schedule Awaiting Approval',
                "Your dental appointment schedule at {$clinicName} has been updated and returned to pending confirmation while our clinic finalizes your booking. Previous schedule reminders have been paused until the new schedule is confirmed.",
            ],
            'appointment.reschedule_requested' => [
                "Reschedule Request Received — Pending Clinic Approval ({$clinicName})",
                'Reschedule Request Under Review',
                "We have received your request to move your appointment date at {$clinicName}. Your original appointment remains reserved while our clinic team reviews availability and approves the new date.",
            ],
            'appointment.reschedule_rejected' => [
                "Reschedule Request Update — Choose Another Date ({$clinicName})",
                'Requested Date Could Not Be Approved',
                "Our clinic team could not approve your requested reschedule date at {$clinicName} because availability changed. Your original appointment schedule remains intact, and you may select another available date below.",
            ],
            'appointment.cancelled' => [
                "Appointment Cancellation Notice — {$clinicName}",
                'Appointment Cancelled',
                "This notice confirms that your scheduled appointment at {$clinicName} has been cancelled and your slot has been released.",
            ],
            'appointment.reminder' => [
                "Upcoming Appointment Reminder — {$clinicName}",
                'Friendly Appointment Reminder',
                "This is a friendly reminder from {$clinicName} regarding your upcoming confirmed dental visit.",
            ],
            default => [
                "Appointment Update — {$clinicName}",
                'Appointment Notification',
                "Here is an update regarding your appointment at {$clinicName}.",
            ],
        };

        if ($eventType === 'appointment.request_received') {
            $footerNote = "Your appointment is not confirmed until reviewed by {$clinicName}. You will receive another email once confirmed.";
        } elseif ($eventType === 'appointment.confirmed') {
            $footerNote = "Please arrive 10–15 minutes before your scheduled appointment time. For changes or questions, please contact {$clinicName}.";
        } elseif (in_array($eventType, ['appointment.rescheduled', 'appointment.rescheduled_pending'], true)) {
            $footerNote = "Your new schedule requires clinic confirmation before becoming active. Thank you for choosing {$clinicName}.";
        } elseif ($eventType === 'appointment.reschedule_requested') {
            $footerNote = "Your original appointment remains preserved until clinic approval. You will receive another email once reviewed.";
        } elseif ($eventType === 'appointment.reschedule_rejected') {
            $footerNote = "Your original schedule stays confirmed unless you submit and approve a new date. Contact {$clinicName} if you need help.";
        }

        if ($milestone !== null) {
            $milestoneLabel = match ($milestone) {
                'today' => 'Today',
                '1_day_left' => 'Tomorrow',
                '3_days_left' => 'in 3 Days',
                '1_week_left' => 'in 1 Week',
                default => $milestone,
            };

            if (in_array($eventType, ['appointment.created', 'appointment.confirmation_requested'], true)) {
                if ($milestone === '1_day_left') {
                    $subject = "Urgent: Please Confirm Your Appointment Tomorrow — {$clinicName}";
                    $heading = 'Urgent Confirmation Request (Tomorrow)';
                    $intro = "Your upcoming dental appointment request at {$clinicName} is scheduled for tomorrow and is still pending confirmation. Please confirm immediately using the button below so our team can hold your chair.";
                    $footerNote = "Your appointment is NOT yet confirmed. Please confirm today or contact {$clinicName} directly.";
                } else {
                    $subject = "Appointment {$milestoneLabel} — Please Confirm Your Schedule ({$clinicName})";
                    $heading = "Please Confirm Your Appointment ({$milestoneLabel})";
                    $intro = "Your upcoming appointment at {$clinicName} is {$milestoneLabel} and is still awaiting confirmation. Please review and confirm your schedule using the button below.";
                    $footerNote = "Your appointment is NOT yet confirmed until you complete confirmation. Thank you for choosing {$clinicName}.";
                }
            } elseif ($eventType === 'appointment.reminder') {
                $subject = "Reminder: Your Confirmed Appointment is {$milestoneLabel} — {$clinicName}";
                $heading = "Confirmed Appointment Reminder ({$milestoneLabel})";
                $intro = $milestone === '1_day_left'
                    ? "This is a friendly 1-day reminder from {$clinicName} that your confirmed dental visit is scheduled for tomorrow. We look forward to seeing you!"
                    : "This is a friendly 7-day reminder from {$clinicName} regarding your confirmed dental visit scheduled in 1 week.";
                $footerNote = "Please arrive 10–15 minutes ahead of your visit. If you need to reschedule, kindly contact {$clinicName} early.";
            }
        }

        $idempotencyKey = $customIdempotencyKey
            ? substr(hash('sha256', $customIdempotencyKey), 0, 64)
            : substr(hash('sha256', implode('|', [
                'appt_email',
                $appointment->tenant_id,
                $appointment->id,
                $eventType,
                $appointment->revision,
                now()->format('YmdHi'),
            ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            if ($customIdempotencyKey !== null || ! in_array($existing->status, ['failed_terminal', 'failed_retryable'], true)) {
                return $existing;
            }

            $delivery = $this->resetFailedDelivery(
                $existing,
                $patientEmail,
                $subject,
                $actorUserId,
                $hasValidEmail,
                $emailStatus['error'] ?? null
            );
        } else {
            $delivery = NotificationDelivery::create([
                'tenant_id' => (int) $appointment->tenant_id,
                'branch_id' => (int) $appointment->branch_id,
                'patient_id' => (int) $appointment->patient_id,
                'channel' => 'email',
                'event_type' => $eventType,
                'recipient_reference' => self::maskEmail($patientEmail),
                'subject_summary' => $subject,
                'resource_type' => 'appointment',
                'resource_id' => (int) $appointment->id,
                'triggered_by_user_id' => $actorUserId,
                'idempotency_key' => $idempotencyKey,
                'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
                'attempt_count' => 0,
                'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
            ]);
        }

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => $identity->senderName,
        ];
        if (! empty($extra['previous_schedule'])) {
            $details['Previous Schedule'] = (string) $extra['previous_schedule'];
            $details['New Schedule'] = $dateLabel;
        } elseif (! empty($extra['requested_schedule'])) {
            $details['Original Reserved Schedule'] = $dateLabel;
            $details['Requested New Date'] = (string) $extra['requested_schedule'];
        } else {
            $details['Schedule'] = $dateLabel;
        }
        $details['Dentist'] = $doctorName;
        if (! empty($appointment->purpose)) {
            $details['Visit Purpose'] = (string) $appointment->purpose;
        }
        if (! empty($extra['rejection_reason'])) {
            $details['Clinic Note'] = (string) $extra['rejection_reason'];
        }
        $details['Status'] = strtoupper(str_replace('_', ' ', (string) $appointment->status));

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;
        $reschedulableStatuses = config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']);
        $rescheduleUrl = isset($extra['reschedule_url']) && is_string($extra['reschedule_url'])
            ? $extra['reschedule_url']
            : null;
        if ($rescheduleUrl === null
            && $hasValidEmail
            && in_array((string) $appointment->status, $reschedulableStatuses, true)
            && in_array($eventType, [
                'appointment.created',
                'appointment.confirmation_requested',
                'appointment.confirmed',
                'appointment.rescheduled',
                'appointment.rescheduled_pending',
                'appointment.reminder',
            ], true)
        ) {
            $rescheduleTokenData = app(\App\Domains\Appointment\Services\AppointmentTokenService::class)
                ->createRescheduleToken($appointment, $actorUserId);
            $rescheduleUrl = $rescheduleTokenData['reschedule_url'] ?? null;
        }
        $secondaryActionLabel = $rescheduleUrl ? 'Reschedule Appointment' : null;
        $secondaryActionNote = $rescheduleUrl
            ? ($appointment->scheduling_type === 'open_time'
                ? 'Need a different date? Choose another open clinic date above — walk in anytime during operating hours.'
                : 'Need a different date? Your time and duration stay the same — choose another available date above.')
            : null;

        $rawRevision = $appointment->revision ?? $appointment->fresh()?->revision;
        $isStatusLockedLifecycle = in_array($eventType, ['appointment.reminder', 'appointment.confirmation_requested'], true);
        $expectedRevision = ($isStatusLockedLifecycle && $rawRevision !== null) ? (int) $rawRevision : null;
        $requiredStatus = match ($eventType) {
            'appointment.reminder' => 'confirmed',
            'appointment.confirmation_requested' => 'pending_confirmation',
            default => null,
        };

        DB::afterCommit(function () use (
            $delivery,
            $appointment,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $confirmationUrl,
            $secondaryActionLabel,
            $rescheduleUrl,
            $secondaryActionNote,
            $footerNote,
            $replyToEmail,
            $expectedRevision,
            $requiredStatus
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $appointment->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: $confirmationUrl ? 'Confirm My Appointment' : null,
                actionUrl: $confirmationUrl,
                footerNote: $footerNote,
                replyToEmail: $replyToEmail,
                branchId: (int) $appointment->branch_id,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'notifications',
                expectedAppointmentRevision: $expectedRevision,
                requiredAppointmentStatus: $requiredStatus,
                secondaryActionLabel: $secondaryActionLabel,
                secondaryActionUrl: $rescheduleUrl,
                secondaryActionNote: $secondaryActionNote
            );
        });

        return $delivery;
    }

    /**
     * Dispatch a Follow-Up / Recall reminder email after commit.
     */
    public function dispatchFollowUpReminderEmail(
        ClinicalFollowUp $followUp,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $followUp->loadMissing(['patient', 'responsibleUser', 'tenant', 'branch']);
        $patient = $followUp->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($followUp->tenant, $followUp->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';
        $respUser = $followUp->responsibleUser;
        $doctorName = User::formatDoctorName($respUser, 'Clinical Care Team');

        $subject = "Dental Follow-Up & Care Reminder — {$clinicName}";
        $heading = 'Recommended Dental Follow-Up Reminder';
        $intro = "The clinical team at {$clinicName} would like to remind you of your recommended follow-up visit.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'followup_email',
            $followUp->tenant_id,
            $followUp->id,
            (int) $followUp->reminder_count + 1,
            Str::random(6),
        ])), 0, 64);

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $followUp->tenant_id,
            'branch_id' => (int) $followUp->branch_id,
            'patient_id' => (int) $followUp->patient_id,
            'channel' => 'email',
            'event_type' => 'followup.reminder',
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'resource_type' => 'clinical_follow_up',
            'resource_id' => (int) $followUp->id,
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => $identity->senderName,
            'Recommended Date' => $followUp->recommended_due_date?->format('F j, Y') ?? 'As Soon As Convenient',
            'Follow-Up Type' => ucwords(str_replace('_', ' ', (string) $followUp->followup_type)),
            'Care Provider' => $doctorName,
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $followUp,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $followUp->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "To schedule your follow-up appointment, please contact {$clinicName} directly. We look forward to seeing you!",
                replyToEmail: $replyToEmail,
                branchId: (int) $followUp->branch_id,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'clinical'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch a Payment Receipt / Acknowledgment email after commit.
     */
    public function dispatchPaymentReceiptEmail(
        Invoice $invoice,
        ?PaymentTransaction $payment = null,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $invoice->loadMissing(['patient', 'tenant', 'branch']);
        $patient = $invoice->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($invoice->tenant, $invoice->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $receiptRef = $payment?->payment_number ?? $invoice->invoice_number;
        $subject = "Payment Receipt ({$receiptRef}) — {$clinicName}";
        $heading = 'Official Payment Acknowledgment';
        $intro = "Thank you for your payment to {$clinicName}. Below is the official summary of your clinic billing receipt.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'receipt_email',
            $invoice->tenant_id,
            $invoice->id,
            $payment?->id ?? 0,
            Str::random(6),
        ])), 0, 64);

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $invoice->tenant_id,
            'branch_id' => (int) $invoice->branch_id,
            'patient_id' => (int) $invoice->patient_id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'resource_type' => 'invoice',
            'resource_id' => (int) $invoice->id,
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Receipt / Invoice #' => $receiptRef,
            'Total Invoice Amount' => 'PHP '.number_format((float) $invoice->total_amount, 2),
            'Amount Paid' => 'PHP '.number_format((float) ($payment ? $payment->amount : $invoice->amount_paid), 2),
            'Remaining Balance' => 'PHP '.number_format((float) $invoice->balance_due, 2),
            'Payment Method' => strtoupper((string) ($payment?->payment_method ?? 'CASH')),
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $invoice,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $invoice->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "Please retain this receipt for your records. For billing inquiries, contact {$clinicName}.",
                replyToEmail: $replyToEmail,
                branchId: (int) $invoice->branch_id,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'billing'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch a Clinical Visit Receipt email post-commit through NotificationDelivery tracking (BE-03).
     */
    public function dispatchClinicalReceiptEmail(
        PatientVisit $visit,
        ?Invoice $invoice = null,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $visit->loadMissing(['patient', 'treatingDoctor', 'tenant', 'branch']);
        $patient = $visit->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($visit->tenant, $visit->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';
        $doctorName = User::formatDoctorName($visit->treatingDoctor, 'Attending Dentist');
        $receiptRef = $visit->receipt_number ?: ($invoice?->invoice_number ?: "REC-{$visit->id}");

        $subject = "Official Treatment Receipt ({$receiptRef}) — {$clinicName}";
        $heading = 'Official Treatment & Payment Receipt';
        $intro = "Thank you for visiting {$clinicName}. Below is the official summary of your clinical visit and treatment receipt.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'clinical_receipt_email',
            $visit->tenant_id,
            $visit->id,
            $invoice?->id ?? 0,
            Str::random(6),
        ])), 0, 64);

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $visit->tenant_id,
            'branch_id' => (int) $visit->branch_id,
            'patient_id' => (int) $visit->patient_id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'resource_type' => $invoice ? 'invoice' : 'patient_visit',
            'resource_id' => (int) ($invoice?->id ?? $visit->id),
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $totalBilled = (float) ($invoice ? $invoice->total_amount : ($visit->total_billed ?? 0));
        $totalPaid = (float) ($invoice ? $invoice->amount_paid : ($visit->total_paid ?? 0));
        $balanceDue = (float) ($invoice ? $invoice->balance_due : ($visit->balance_due ?? max(0, $totalBilled - $totalPaid)));

        $details = [
            'Receipt #' => $receiptRef,
            'Attending Dentist' => $doctorName,
            'Visit Date' => ($visit->completed_at ?? $visit->started_at ?? now())->format('F j, Y'),
            'Total Billed' => 'PHP '.number_format($totalBilled, 2),
            'Amount Paid' => 'PHP '.number_format($totalPaid, 2),
            'Remaining Balance' => 'PHP '.number_format($balanceDue, 2),
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $visit,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $visit->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "Please retain this official receipt for your records. For questions, contact {$clinicName}.",
                replyToEmail: $replyToEmail,
                branchId: (int) $visit->branch_id,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'billing'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch a Workforce Team Invitation email post-commit.
     */
    public function dispatchWorkforceInvitationEmail(
        WorkforceInvitation $invitation,
        string $acceptUrl,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $invitation->loadMissing(['tenant', 'primaryBranch', 'invitedBy']);

        $identity = $this->identityResolver->resolve($invitation->tenant, $invitation->primaryBranch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Clinic Network';
        $recipientEmail = trim((string) $invitation->email);
        $hasValidEmail = ! empty($recipientEmail) && filter_var($recipientEmail, FILTER_VALIDATE_EMAIL);

        $roleLabel = match ($invitation->role) {
            'doctor' => 'Dentist / Doctor',
            'admin' => 'Clinic Administrator',
            'branch_admin' => 'Branch Manager',
            default => $invitation->staff_category
                ? ucwords(str_replace('_', ' ', (string) $invitation->staff_category))
                : 'Clinic Staff',
        };

        $subject = "You're Invited to Join {$clinicName} on DENTRA";
        $heading = 'Workforce Team Invitation';
        $intro = "{$clinicName} has invited you to join the clinical team as {$roleLabel}. Click the button below to accept your invitation.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'workforce_invite',
            $invitation->tenant_id,
            $invitation->id,
            $invitation->sent_count,
            now()->format('YmdHi'),
        ])), 0, 64);

        $delivery = NotificationDelivery::updateOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'tenant_id' => (int) $invitation->tenant_id,
                'branch_id' => $invitation->primary_branch_id ? (int) $invitation->primary_branch_id : null,
                'patient_id' => null,
                'channel' => 'email',
                'event_type' => 'workforce.invitation',
                'recipient_reference' => self::maskEmail($recipientEmail),
                'subject_summary' => $subject,
                'resource_type' => 'workforce_invitation',
                'resource_id' => (int) $invitation->id,
                'triggered_by_user_id' => $actorUserId,
                'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                'last_error' => $hasValidEmail ? null : 'Invitation does not have a valid email address.',
                'attempt_count' => 0,
                'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
            ]
        );

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic Organization' => $clinicName,
            'Primary Branch' => $branchName,
            'Assigned Role' => $roleLabel,
            'Invitation Expires' => $invitation->expires_at?->format('F j, Y • g:i A') ?? '7 Days',
        ];

        $recipientFirstName = $invitation->first_name ?: 'Team Member';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $invitation,
            $recipientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $recipientFirstName,
            $intro,
            $details,
            $acceptUrl,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $invitation->tenant_id,
                recipientEmail: (string) $recipientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $recipientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: 'Accept Workforce Invitation',
                actionUrl: $acceptUrl,
                footerNote: 'This invitation is personalized and confidential. If you did not anticipate this invitation, please disregard this notice.',
                replyToEmail: $replyToEmail,
                branchId: $invitation->primary_branch_id ? (int) $invitation->primary_branch_id : null,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'high'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch an Outstanding Balance / Payment Reminder email post-commit.
     * Enforces daily rate limiting per patient (GAP-05).
     */
    public function dispatchPaymentReminderEmail(
        Patient $patient,
        float $balanceDue,
        float $ledgerDue,
        float $packageDue,
        ?int $actorUserId = null,
        ?int $branchId = null
    ): NotificationDelivery {
        $patient->loadMissing('tenant');
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $tenant = $patient->tenant ?? Tenant::find($patient->tenant_id);
        $branch = $branchId ? Branch::where('tenant_id', $patient->tenant_id)->find($branchId) : null;
        $identity = $this->identityResolver->resolve($tenant, $branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $subject = "Outstanding Balance Follow-Up Notice — {$clinicName}";
        $heading = 'Outstanding Balance Statement';
        $intro = "This is an account statement from {$clinicName} regarding the outstanding balance on your clinic account.";

        // Enforce 24-hour rate limiting & daily idempotency key per patient per day
        $idempotencyKey = substr(hash('sha256', implode('|', [
            'payment_reminder',
            $patient->tenant_id,
            $patient->id,
            now()->format('Ymd'),
        ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            if (! in_array($existing->status, ['failed_terminal', 'failed_retryable'], true)) {
                return $existing;
            }

            $delivery = $this->resetFailedDelivery(
                $existing,
                $patientEmail,
                $subject,
                $actorUserId,
                $hasValidEmail,
                $emailStatus['error'] ?? null
            );
        } else {
            try {
                $delivery = NotificationDelivery::create([
                    'tenant_id' => (int) $patient->tenant_id,
                    'branch_id' => $branchId ? (int) $branchId : null,
                    'patient_id' => (int) $patient->id,
                    'channel' => 'email',
                    'event_type' => 'billing.payment_reminder',
                    'recipient_reference' => self::maskEmail($patientEmail),
                    'subject_summary' => $subject,
                    'resource_type' => 'patient',
                    'resource_id' => (int) $patient->id,
                    'triggered_by_user_id' => $actorUserId,
                    'idempotency_key' => $idempotencyKey,
                    'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                    'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                    'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
                    'attempt_count' => 0,
                    'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
                ]);
            } catch (QueryException $e) {
                if ($e->getCode() === '23000' || str_contains($e->getMessage(), 'Duplicate entry')) {
                    return NotificationDelivery::where('idempotency_key', $idempotencyKey)->firstOrFail();
                }
                throw $e;
            }
        }

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Statement Date' => now()->format('F j, Y'),
            'Total Balance Due' => 'PHP '.number_format($balanceDue, 2),
            'Treatment Ledger Due' => 'PHP '.number_format($ledgerDue, 2),
            'Package Balance Due' => 'PHP '.number_format($packageDue, 2),
        ];

        $patientFirstName = $patient->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $patient,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $branchId,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $patient->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "For billing inquiries or payment options, please contact the {$clinicName} reception or accounting desk.",
                replyToEmail: $replyToEmail,
                branchId: $branchId,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'billing'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch an Availability Invitation email post-commit.
     */
    public function dispatchAvailabilityInvitationEmail(
        Patient $patient,
        string $availabilityUrl,
        ?int $actorUserId = null,
        ?int $branchId = null
    ): NotificationDelivery {
        $patient->loadMissing('tenant');
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $tenant = $patient->tenant ?? Tenant::find($patient->tenant_id);
        $branch = $branchId ? Branch::where('tenant_id', $patient->tenant_id)->find($branchId) : null;
        $identity = $this->identityResolver->resolve($tenant, $branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $subject = "Schedule Your Visit — Patient Availability Request — {$clinicName}";
        $heading = 'Select Your Preferred Appointment Times';
        $intro = "We would love to welcome you back! Please share your availability so the reception team at {$clinicName} can coordinate your next visit. Submitting preferred dates lets our team review our schedule and confirm a slot for you.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'availability_invite',
            $patient->tenant_id,
            $patient->id,
            now()->format('YmdHi'),
        ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            if (! in_array($existing->status, ['failed_terminal', 'failed_retryable', 'sent'], true)) {
                return $existing;
            }

            $delivery = $this->resetFailedDelivery(
                $existing,
                $patientEmail,
                $subject,
                $actorUserId,
                $hasValidEmail,
                $emailStatus['error'] ?? null
            );
        } else {
            try {
                $delivery = NotificationDelivery::create([
                    'tenant_id' => (int) $patient->tenant_id,
                    'branch_id' => $branchId ? (int) $branchId : null,
                    'patient_id' => (int) $patient->id,
                    'channel' => 'email',
                    'event_type' => 'appointment.availability_invitation',
                    'recipient_reference' => self::maskEmail($patientEmail),
                    'subject_summary' => $subject,
                    'resource_type' => 'patient',
                    'resource_id' => (int) $patient->id,
                    'triggered_by_user_id' => $actorUserId,
                    'idempotency_key' => $idempotencyKey,
                    'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                    'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                    'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
                    'attempt_count' => 0,
                    'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
                ]);
            } catch (QueryException $e) {
                if ($e->getCode() === '23000' || str_contains($e->getMessage(), 'Duplicate entry')) {
                    return NotificationDelivery::where('idempotency_key', $idempotencyKey)->firstOrFail();
                }
                throw $e;
            }
        }

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => $identity->senderName,
            'Invitation Expiry' => now()->addDays(7)->format('F j, Y'),
        ];

        $patientFirstName = $patient->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $patient,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $availabilityUrl,
            $branchId,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $patient->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: 'Submit My Availability',
                actionUrl: $availabilityUrl,
                footerNote: "Please click the button above to indicate your preferred schedule. Thank you for choosing {$clinicName}.",
                replyToEmail: $replyToEmail,
                branchId: $branchId,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'notifications'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch an Availability Submission Confirmation email post-commit.
     * Sent to the patient upon successful receipt of their schedule preferences.
     */
    public function dispatchAvailabilityConfirmationEmail(
        PatientAvailabilityInvitation $invitation
    ): NotificationDelivery {
        $invitation->loadMissing(['patient', 'tenant', 'branch']);
        $patient = $invitation->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($invitation->tenant, $invitation->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $subject = "Availability Preferences Received — {$clinicName}";
        $heading = 'We Received Your Schedule Preferences';
        $intro = "Thank you for submitting your preferred visit times to {$clinicName}. Please note that your appointment is not yet confirmed — our clinic team will review your schedule and notify you once a slot is finalized.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'availability_confirm',
            $invitation->tenant_id,
            $invitation->id,
            $invitation->submitted_at?->format('YmdHi') ?? now()->format('YmdHi'),
        ])), 0, 64);

        $delivery = NotificationDelivery::updateOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'tenant_id' => (int) $invitation->tenant_id,
                'branch_id' => $invitation->branch_id ? (int) $invitation->branch_id : null,
                'patient_id' => (int) $invitation->patient_id,
                'channel' => 'email',
                'event_type' => 'appointment.availability_submitted',
                'recipient_reference' => self::maskEmail($patientEmail),
                'subject_summary' => $subject,
                'resource_type' => 'patient_availability_invitation',
                'resource_id' => (int) $invitation->id,
                'triggered_by_user_id' => null,
                'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
                'attempt_count' => 0,
                'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
            ]
        );

        if (! $hasValidEmail) {
            return $delivery;
        }

        $times = [];
        if ($invitation->today_morning) {
            $times[] = 'Today Morning';
        }
        if ($invitation->today_afternoon) {
            $times[] = 'Today Afternoon';
        }
        if ($invitation->today_evening) {
            $times[] = 'Today Evening';
        }
        $timeSummary = ! empty($times) ? implode(', ', $times) : 'Specific dates requested';

        $details = [
            'Clinic / Branch' => $identity->senderName,
            'Submitted At' => ($invitation->submitted_at ?? now())->format('F j, Y • g:i A'),
            'Preferences' => $timeSummary,
            'Status' => 'Received & Under Review',
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $invitation,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $invitation->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "Our team will contact you once an operatory slot has been allocated. If you need immediate assistance, please contact {$clinicName}.",
                replyToEmail: $replyToEmail,
                branchId: $invitation->branch_id ? (int) $invitation->branch_id : null,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'notifications'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch a polite notice when a submitted availability request is declined/closed by the clinic.
     * Distinct from cancelling an existing confirmed appointment.
     */
    public function dispatchAvailabilityDeclinedEmail(
        PatientAvailabilityInvitation $invitation,
        ?string $reason = null,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $invitation->loadMissing(['patient', 'tenant', 'branch']);
        $patient = $invitation->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($invitation->tenant, $invitation->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $subject = "Availability Request Closed — {$clinicName}";
        $heading = 'Availability Request Update';
        $intro = "Thank you for sharing your schedule preferences with {$clinicName}. We could not schedule a visit from this request at this time, so this request has been closed and no appointment was booked.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'availability_declined',
            $invitation->tenant_id,
            $invitation->id,
            $invitation->decided_at?->format('YmdHis') ?? now()->format('YmdHi'),
        ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            return $existing;
        }

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $invitation->tenant_id,
            'branch_id' => $invitation->branch_id ? (int) $invitation->branch_id : null,
            'patient_id' => (int) $invitation->patient_id,
            'channel' => 'email',
            'event_type' => 'appointment.availability_declined',
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'resource_type' => 'patient_availability_invitation',
            'resource_id' => (int) $invitation->id,
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => $identity->senderName,
            'Status' => 'Closed / Not Scheduled',
        ];
        $cleanReason = $reason !== null ? trim($reason) : '';
        if ($cleanReason !== '') {
            $details['Clinic Note'] = $cleanReason;
        }

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $invitation,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $invitation->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: null,
                actionUrl: null,
                footerNote: "Whenever you would like to visit, please contact the {$clinicName} reception desk to arrange a new schedule.",
                replyToEmail: $replyToEmail,
                branchId: $invitation->branch_id ? (int) $invitation->branch_id : null,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'notifications'
            );
        });

        return $delivery;
    }

    /**
     * Dispatch an email requesting alternative availability from the patient,
     * with a newly generated single-patient link and safe explanation.
     */
    public function dispatchNewAvailabilityRequestedEmail(
        PatientAvailabilityInvitation $newInvitation,
        string $availabilityUrl,
        ?string $reason = null,
        ?int $actorUserId = null
    ): NotificationDelivery {
        $newInvitation->loadMissing(['patient', 'tenant', 'branch']);
        $patient = $newInvitation->patient;
        $emailStatus = $this->resolvePatientEmailStatus($patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $identity = $this->identityResolver->resolve($newInvitation->tenant, $newInvitation->branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? 'Main Branch';

        $subject = "Alternative Schedule Requested — {$clinicName}";
        $heading = 'Please Share Alternative Appointment Times';
        $intro = "Thank you for sharing your availability with {$clinicName}. The previously submitted times could not be accommodated on our clinical calendar, so we kindly ask you to pick alternative dates or times using the link below.";

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'availability_new_requested',
            $newInvitation->tenant_id,
            $newInvitation->id,
            $newInvitation->version ?? 1,
        ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            return $existing;
        }

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $newInvitation->tenant_id,
            'branch_id' => $newInvitation->branch_id ? (int) $newInvitation->branch_id : null,
            'patient_id' => (int) $newInvitation->patient_id,
            'channel' => 'email',
            'event_type' => 'appointment.availability_new_requested',
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'resource_type' => 'patient_availability_invitation',
            'resource_id' => (int) $newInvitation->id,
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => $identity->senderName,
            'Link Expires' => ($newInvitation->expires_at ?? now()->addDays(7))->format('F j, Y'),
        ];
        $cleanReason = $reason !== null ? trim($reason) : '';
        if ($cleanReason !== '') {
            $details['Clinic Note'] = $cleanReason;
        }

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use (
            $delivery,
            $newInvitation,
            $patientEmail,
            $identity,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $availabilityUrl,
            $replyToEmail
        ) {
            SendClinicTransactionalEmailJob::dispatch(
                deliveryId: (int) $delivery->id,
                tenantId: (int) $newInvitation->tenant_id,
                recipientEmail: (string) $patientEmail,
                clinicName: $clinicName,
                branchName: $branchName,
                emailSubject: $subject,
                heading: $heading,
                patientFirstName: $patientFirstName,
                introMessage: $intro,
                details: $details,
                actionLabel: 'Submit Alternative Times',
                actionUrl: $availabilityUrl,
                footerNote: "Once you submit your new preferences, our reception desk will review and confirm your visit. Thank you for choosing {$clinicName}.",
                replyToEmail: $replyToEmail,
                branchId: $newInvitation->branch_id ? (int) $newInvitation->branch_id : null,
                logoUrl: $identity->logoUrl,
                clinicAddress: $identity->clinicAddress,
                clinicPhone: $identity->clinicPhone,
                queueName: 'notifications'
            );
        });

        return $delivery;
    }

    /**
     * Synchronously persist an outbox record for appointment confirmation before queue dispatch.
     */
    public function createAppointmentConfirmationDelivery(
        Appointment $appointment,
        int $tokenId,
        ?int $actorUserId = null,
        bool $isReschedule = false,
        ?int $rescheduleTokenId = null
    ): NotificationDelivery {
        $appointment->loadMissing(['patient', 'tenant', 'branch']);
        $identity = $this->identityResolver->resolve($appointment->tenant, $appointment->branch);
        $clinicName = $identity->clinicName;
        $emailStatus = $this->resolvePatientEmailStatus($appointment->patient);
        $patientEmail = $emailStatus['email'];
        $hasValidEmail = $patientEmail !== null;

        $idempotencyKey = substr(hash('sha256', "confirm_email|{$appointment->tenant_id}|{$appointment->id}|{$tokenId}"), 0, 64);

        return NotificationDelivery::updateOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'tenant_id' => (int) $appointment->tenant_id,
                'branch_id' => (int) $appointment->branch_id,
                'patient_id' => (int) $appointment->patient_id,
                'channel' => 'email',
                'event_type' => $isReschedule ? 'appointment.reschedule_confirmation_requested' : 'appointment.confirmation_requested',
                'recipient_reference' => self::maskEmail($patientEmail),
                'subject_summary' => $isReschedule
                    ? "Rescheduled Appointment Confirmation Request — {$clinicName}"
                    : "Please Confirm Your Upcoming Appointment — {$clinicName}",
                'resource_type' => 'appointment',
                'resource_id' => (int) $appointment->id,
                'triggered_by_user_id' => $actorUserId,
                'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                'last_error' => $hasValidEmail ? null : ($emailStatus['error'] ?? 'Patient record does not have a valid email address.'),
                'attempt_count' => 0,
                'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
            ]
        );
    }

    /**
     * Persist an outbox record and queue a staff/operator password reset email.
     */
    public function dispatchPasswordResetEmail(
        User $targetUser,
        string $resetUrl,
        string $requestedByLabel,
        ?string $clinicName = null,
        ?int $tenantId = null,
        ?int $actorUserId = null,
        ?int $branchId = null
    ): NotificationDelivery {
        $resolvedTenant = $tenantId ? Tenant::withoutGlobalScopes()->find($tenantId) : null;
        if (! $resolvedTenant || ! $clinicName) {
            $membership = $targetUser->tenantMemberships()->with('tenant')->first();
            $resolvedTenant = $resolvedTenant ?? $membership?->tenant;
            if (! $clinicName) {
                $clinicName = $resolvedTenant?->name ?? 'DENTRA Central Platform';
            }
            if (! $tenantId && $membership?->tenant_id) {
                $tenantId = (int) $membership->tenant_id;
            }
        }

        if (! $branchId && $tenantId) {
            $branchId = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $targetUser->id)
                ->where('status', 'active')
                ->value('branch_id');
            if (! $branchId) {
                $branchId = Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('status', 'active')
                    ->orderBy('id')
                    ->value('id');
            }
        }
        $resolvedBranch = $branchId ? Branch::withoutGlobalScopes()->find($branchId) : null;
        $identity = $this->identityResolver->resolve($resolvedTenant, $resolvedBranch);
        if ($resolvedTenant) {
            $clinicName = $identity->clinicName;
        }

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'pwd_reset',
            $targetUser->id,
            hash('sha256', $resetUrl),
            Str::random(6),
        ])), 0, 64);
        $targetEmail = trim((string) ($targetUser->email ?? ''));
        $hasValidEmail = $targetEmail !== '' && filter_var($targetEmail, FILTER_VALIDATE_EMAIL);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId ? (int) $branchId : null,
            'patient_id' => null,
            'channel' => 'email',
            'event_type' => 'auth.password_reset',
            'recipient_reference' => self::maskEmail($targetUser->email),
            'subject_summary' => 'Password Reset Request — DENTRA',
            'resource_type' => 'user',
            'resource_id' => (int) $targetUser->id,
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : 'User account does not have a valid email address.',
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Account Email' => (string) $targetUser->email,
            'Clinic' => $clinicName,
            'Requested By' => $requestedByLabel,
            'Expires In' => '60 Minutes',
        ];

        $branchName = $identity->branchName ?? 'Account Security';
        $replyToEmail = $identity->replyToEmail;

        DB::afterCommit(function () use ($targetUser, $clinicName, $branchName, $details, $resetUrl, $tenantId, $branchId, $replyToEmail, $delivery) {
            SendStaffPasswordResetEmailJob::dispatch(
                recipientEmail: (string) $targetUser->email,
                clinicName: $clinicName,
                branchName: $branchName,
                patientFirstName: $targetUser->first_name ?: 'Team Member',
                introMessage: 'A password reset was requested for your DENTRA account. Click the button below to establish a new password. This secure link is valid for 60 minutes.',
                details: $details,
                actionUrl: $resetUrl,
                footerNote: 'If you did not request this password reset, please contact your administrator immediately.',
                tenantId: $tenantId,
                deliveryId: (int) $delivery->id,
                branchId: $branchId ? (int) $branchId : null,
                replyToEmail: $replyToEmail
            );
        });

        return $delivery;
    }

    private function resetFailedDelivery(
        NotificationDelivery $delivery,
        ?string $patientEmail,
        string $subject,
        ?int $actorUserId,
        bool $hasValidEmail,
        ?string $errorMessage
    ): NotificationDelivery {
        $delivery->forceFill([
            'recipient_reference' => self::maskEmail($patientEmail),
            'subject_summary' => $subject,
            'triggered_by_user_id' => $actorUserId,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : ($errorMessage ?? 'Patient record does not have a valid email address.'),
            'claim_token' => null,
            'processing_started_at' => null,
            'provider_message_id' => null,
            'attempt_count' => 0,
            'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
        ])->save();

        return $delivery;
    }
}
