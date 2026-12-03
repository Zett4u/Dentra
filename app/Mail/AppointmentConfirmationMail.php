<?php

namespace App\Mail;

use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class AppointmentConfirmationMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly Appointment $appointment,
        public readonly AppointmentToken $token,
        public readonly string $rawToken,
        public readonly string $patientEmail,
        public readonly ?string $replyToEmail = null,
        public readonly bool $isReschedule = false
    ) {}

    public function envelope(): Envelope
    {
        $resolver = app(ClinicEmailIdentityResolver::class);
        $identity = $resolver->resolve(
            tenant: $this->appointment->tenant,
            branch: $this->appointment->branch
        );

        $replyTo = [];
        $resolvedReplyTo = $this->replyToEmail ?: $identity->replyToEmail;
        if (! empty($resolvedReplyTo) && filter_var($resolvedReplyTo, FILTER_VALIDATE_EMAIL)) {
            $replyTo[] = new Address($resolvedReplyTo, $identity->senderName);
        } elseif ($globalReplyTo = config('mail.reply_to.address')) {
            $replyTo[] = new Address($globalReplyTo, config('mail.reply_to.name', $identity->senderName));
        }

        return new Envelope(
            from: new Address($identity->senderEmail, $identity->senderName),
            replyTo: $replyTo,
            subject: $this->isReschedule
                ? "Rescheduled Appointment Confirmation Request — {$identity->clinicName}"
                : "Please Confirm Your Upcoming Appointment — {$identity->clinicName}",
        );
    }

    public function content(): Content
    {
        $this->appointment->loadMissing(['tenant', 'branch', 'patient', 'dentist']);

        $resolver = app(ClinicEmailIdentityResolver::class);
        $identity = $resolver->resolve(
            tenant: $this->appointment->tenant,
            branch: $this->appointment->branch
        );

        $patient = $this->appointment->patient;
        $dentist = $this->appointment->dentist;

        $patientName = $patient ? $patient->first_name : 'Valued Patient';
        $doctorName = User::formatDoctorName($dentist, 'Attending Dentist');
        $purpose = $this->appointment->purpose ?: 'Dental Consultation & Assessment';

        $branchTimezone = $this->appointment->branch?->getTimezone() ?? $this->appointment->tenant?->timezone ?? 'Asia/Manila';

        // Format date and time in authoritative branch timezone
        if ($this->appointment->scheduling_type === 'open_time') {
            $dateLabel = $this->appointment->appointment_day?->format('l, F j, Y') . ' • Open Time (Visit Anytime)';
        } elseif ($this->appointment->scheduled_start_at && $this->appointment->scheduled_end_at) {
            // scheduled_start_at/end_at persist branch wall-clock numerals; tag branch TZ without shifting hours
            $start = Carbon::parse($this->appointment->scheduled_start_at->format('Y-m-d H:i:s'), $branchTimezone);
            $end = Carbon::parse($this->appointment->scheduled_end_at->format('Y-m-d H:i:s'), $branchTimezone);
            $dateLabel = $start->format('l, F j, Y') . ' • ' . $start->format('g:i A') . ' - ' . $end->format('g:i A');
        } else {
            $dateLabel = $this->appointment->appointment_day?->format('l, F j, Y') ?? 'Scheduled Date';
        }

        $confirmationUrl = url("/confirm-appointment?token={$this->rawToken}");
        $expiresAtLabel = $this->token->expires_at
            ? Carbon::parse($this->token->expires_at)->setTimezone($branchTimezone)->format('F j, Y \a\t g:i A')
            : null;

        return new Content(
            view: 'emails.appointment_confirmation',
            text: 'emails.appointment_confirmation_text',
            with: [
                'clinicName' => $identity->clinicName,
                'branchName' => $identity->branchName,
                'senderName' => $identity->senderName,
                'patientName' => $patientName,
                'doctorName' => $doctorName,
                'dateLabel' => $dateLabel,
                'purpose' => $purpose,
                'confirmationUrl' => $confirmationUrl,
                'expiresAtLabel' => $expiresAtLabel,
                'logoUrl' => $identity->logoUrl,
                'clinicAddress' => $identity->clinicAddress,
                'clinicPhone' => $identity->clinicPhone,
                'replyToEmail' => $this->replyToEmail ?: $identity->replyToEmail,
                'isReschedule' => $this->isReschedule,
            ],
        );
    }
}
