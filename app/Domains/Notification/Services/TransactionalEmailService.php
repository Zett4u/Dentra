<?php

namespace App\Domains\Notification\Services;

use App\Jobs\SendClinicTransactionalEmailJob;
use App\Models\Appointment;
use App\Models\ClinicalFollowUp;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TransactionalEmailService
{
    /**
     * Resolve a valid patient email address or null when absent/invalid.
     */
    public function resolvePatientEmail(?Patient $patient): ?string
    {
        if (! $patient) {
            return null;
        }
        $email = trim((string) ($patient->email ?? ''));

        return ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) ? $email : null;
    }

    /**
     * Resolve the verified clinic / branch reply-to email address.
     * Checks branch reply-to first, then tenant reply-to.
     * Prevents cross-tenant routing and unverified arbitrary addresses.
     */
    public function resolveReplyToEmail(?\App\Models\Branch $branch, ?\App\Models\Tenant $tenant): ?string
    {
        // Enforce strict tenant isolation: branch must belong to tenant
        if ($branch && $tenant && (int) $branch->tenant_id !== (int) $tenant->id) {
            $branch = null;
        }

        $branchReply = $branch ? trim((string) ($branch->reply_to_email ?? '')) : '';
        if ($branchReply !== '' && filter_var($branchReply, FILTER_VALIDATE_EMAIL)) {
            return $branchReply;
        }

        $tenantReply = $tenant ? trim((string) ($tenant->reply_to_email ?? '')) : '';
        if ($tenantReply !== '' && filter_var($tenantReply, FILTER_VALIDATE_EMAIL)) {
            return $tenantReply;
        }

        return null;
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
     * Queue a transactional appointment lifecycle email (created/confirmed, rescheduled, cancelled, reminder)
     * strictly after the enclosing DB transaction commits.
     */
    public function dispatchAppointmentEmail(
        Appointment $appointment,
        string $eventType,
        ?int $actorUserId = null,
        ?string $confirmationUrl = null
    ): ?NotificationDelivery {
        $appointment->loadMissing(['patient', 'dentist', 'tenant', 'branch']);
        $patient = $appointment->patient;
        $patientEmail = $patient?->email;

        $clinicName = $appointment->tenant?->name ?? 'Dentra Dental Clinic';
        $branchName = $appointment->branch?->name ?? 'Main Branch';
        $dentist = $appointment->dentist;
        $doctorName = User::formatDoctorName($dentist, 'Assigned Dentist');

        $dateLabel = $appointment->scheduling_type === 'open_time'
            ? ($appointment->appointment_day?->format('l, M j, Y').' (Open-Time Arrival)')
            : ($appointment->scheduled_start_at
                ? Carbon::parse($appointment->scheduled_start_at)->format('l, M j, Y • g:i A')
                : ($appointment->appointment_day?->format('l, M j, Y') ?? 'Scheduled Date'));

        [$subject, $heading, $intro] = match ($eventType) {
            'appointment.created', 'appointment.confirmation_requested' => [
                "Appointment Confirmation Request — {$clinicName}",
                'Please Confirm Your Upcoming Appointment',
                'Your appointment slot has been reserved. Please review the schedule details below.',
            ],
            'appointment.confirmed' => [
                "Appointment Confirmed — {$clinicName}",
                'Your Appointment is Confirmed',
                'Thank you! Your upcoming dental appointment is confirmed.',
            ],
            'appointment.rescheduled' => [
                "Appointment Schedule Updated — {$clinicName}",
                'Your Appointment Has Been Rescheduled',
                'Your dental appointment schedule has been updated to the new date and time below.',
            ],
            'appointment.cancelled' => [
                "Appointment Cancellation Notice — {$clinicName}",
                'Appointment Cancelled',
                'This notice confirms that your scheduled appointment has been cancelled.',
            ],
            'appointment.reminder' => [
                "Upcoming Appointment Reminder — {$clinicName}",
                'Friendly Appointment Reminder',
                'This is a reminder for your upcoming scheduled visit at our clinic.',
            ],
            default => [
                "Appointment Update — {$clinicName}",
                'Appointment Notification',
                'Here is an update regarding your appointment with our clinic.',
            ],
        };

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'appt_email',
            $appointment->tenant_id,
            $appointment->id,
            $eventType,
            $appointment->revision,
            now()->format('YmdHi'),
        ])), 0, 64);

        $existing = NotificationDelivery::where('idempotency_key', $idempotencyKey)->first();
        if ($existing) {
            return $existing;
        }

        $hasValidEmail = ! empty($patientEmail) && filter_var($patientEmail, FILTER_VALIDATE_EMAIL);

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
            'last_error' => $hasValidEmail ? null : 'Patient record does not have a valid email address.',
            'attempt_count' => 0,
        ]);

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => "{$clinicName} ({$branchName})",
            'Schedule' => $dateLabel,
            'Dentist' => $doctorName,
            'Status' => strtoupper(str_replace('_', ' ', (string) $appointment->status)),
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $this->resolveReplyToEmail($appointment->branch, $appointment->tenant);

        DB::afterCommit(function () use (
            $delivery,
            $appointment,
            $patientEmail,
            $clinicName,
            $branchName,
            $subject,
            $heading,
            $patientFirstName,
            $intro,
            $details,
            $confirmationUrl,
            $replyToEmail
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
                footerNote: null,
                replyToEmail: $replyToEmail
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
        $patientEmail = $patient?->email;

        $clinicName = $followUp->tenant?->name ?? 'Dentra Dental Clinic';
        $branchName = $followUp->branch?->name ?? 'Main Branch';
        $respUser = $followUp->responsibleUser;
        $doctorName = User::formatDoctorName($respUser, 'Clinical Care Team');

        $subject = "Dental Follow-Up & Care Reminder — {$clinicName}";
        $heading = 'Recommended Dental Follow-Up Reminder';
        $intro = 'Our clinical team would like to remind you of your recommended follow-up visit.';

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'followup_email',
            $followUp->tenant_id,
            $followUp->id,
            (int) $followUp->reminder_count + 1,
            now()->format('YmdHi'),
        ])), 0, 64);

        $hasValidEmail = ! empty($patientEmail) && filter_var($patientEmail, FILTER_VALIDATE_EMAIL);

        $delivery = NotificationDelivery::updateOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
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
                'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
                'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
                'last_error' => $hasValidEmail ? null : 'Patient record does not have a valid email address.',
                'attempt_count' => 0,
            ]
        );

        if (! $hasValidEmail) {
            return $delivery;
        }

        $details = [
            'Clinic / Branch' => "{$clinicName} ({$branchName})",
            'Recommended Date' => $followUp->recommended_due_date?->format('F j, Y') ?? 'As Soon As Convenient',
            'Follow-Up Type' => ucwords(str_replace('_', ' ', (string) $followUp->followup_type)),
            'Care Provider' => $doctorName,
        ];

        $patientFirstName = $patient?->first_name ?: 'Valued Patient';
        $replyToEmail = $this->resolveReplyToEmail($followUp->branch, $followUp->tenant);

        DB::afterCommit(function () use (
            $delivery,
            $followUp,
            $patientEmail,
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
                replyToEmail: $replyToEmail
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
        $patientEmail = $patient?->email;

        $clinicName = $invoice->tenant?->name ?? 'Dentra Dental Clinic';
        $branchName = $invoice->branch?->name ?? 'Main Branch';

        $receiptRef = $payment?->payment_number ?? $invoice->invoice_number;
        $subject = "Payment Receipt ({$receiptRef}) — {$clinicName}";
        $heading = 'Official Payment Acknowledgment';
        $intro = 'Thank you for your payment. Below is a summary of your clinic billing receipt.';

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'receipt_email',
            $invoice->tenant_id,
            $invoice->id,
            $payment?->id ?? 0,
            Str::random(6),
        ])), 0, 64);

        $hasValidEmail = ! empty($patientEmail) && filter_var($patientEmail, FILTER_VALIDATE_EMAIL);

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
            'last_error' => $hasValidEmail ? null : 'Patient record does not have a valid email address.',
            'attempt_count' => 0,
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
        $replyToEmail = $this->resolveReplyToEmail($invoice->branch, $invoice->tenant);

        DB::afterCommit(function () use (
            $delivery,
            $invoice,
            $patientEmail,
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
                replyToEmail: $replyToEmail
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
        $patientEmail = $this->resolvePatientEmail($patient);

        $clinicName = $visit->tenant?->name ?? 'Dentra Dental Clinic';
        $branchName = $visit->branch?->name ?? 'Main Branch';
        $doctorName = User::formatDoctorName($visit->treatingDoctor, 'Attending Dentist');
        $receiptRef = $visit->receipt_number ?: ($invoice?->invoice_number ?: "REC-{$visit->id}");

        $subject = "Official Treatment Receipt ({$receiptRef}) — {$clinicName}";
        $heading = 'Official Treatment & Payment Receipt';
        $intro = 'Thank you for visiting our clinic. Below is a summary of your official treatment receipt.';

        $idempotencyKey = substr(hash('sha256', implode('|', [
            'clinical_receipt_email',
            $visit->tenant_id,
            $visit->id,
            $invoice?->id ?? 0,
            Str::random(6),
        ])), 0, 64);

        $hasValidEmail = $patientEmail !== null;

        $delivery = NotificationDelivery::create([
            'tenant_id' => (int) $visit->tenant_id,
            'branch_id' => (int) $visit->branch_id,
            'patient_id' => (int) $visit->patient_id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => self::maskEmail($patient?->email),
            'subject_summary' => $subject,
            'resource_type' => $invoice ? 'invoice' : 'patient_visit',
            'resource_id' => (int) ($invoice?->id ?? $visit->id),
            'triggered_by_user_id' => $actorUserId,
            'idempotency_key' => $idempotencyKey,
            'status' => $hasValidEmail ? 'pending' : 'failed_terminal',
            'delivery_outcome' => $hasValidEmail ? null : 'confirmed_failed',
            'last_error' => $hasValidEmail ? null : 'Patient record does not have a valid email address.',
            'attempt_count' => 0,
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
        $replyToEmail = $this->resolveReplyToEmail($visit->branch, $visit->tenant);

        DB::afterCommit(function () use (
            $delivery,
            $visit,
            $patientEmail,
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
                replyToEmail: $replyToEmail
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

        $clinicName = $invitation->tenant?->name ?? 'Dentra Dental Clinic';
        $branchName = $invitation->primaryBranch?->name ?? 'Clinic Network';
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
        $intro = "You have been invited by ".($invitation->invitedBy?->name ?? 'Clinic Administration')." to join {$clinicName} as {$roleLabel}.";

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
        $replyToEmail = $this->resolveReplyToEmail($invitation->primaryBranch, $invitation->tenant);

        DB::afterCommit(function () use (
            $delivery,
            $invitation,
            $recipientEmail,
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
                replyToEmail: $replyToEmail
            );
        });

        return $delivery;
    }
}

