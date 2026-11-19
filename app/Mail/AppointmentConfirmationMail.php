<?php

namespace App\Mail;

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
        public readonly ?string $replyToEmail = null
    ) {}

    public function envelope(): Envelope
    {
        $clinicName = $this->appointment->tenant?->name ?? 'Dental Clinic';
        $branchName = $this->appointment->branch?->name ?? '';
        $senderName = $branchName !== '' ? "{$clinicName} — {$branchName}" : $clinicName;

        $replyTo = [];
        if (! empty($this->replyToEmail) && filter_var($this->replyToEmail, FILTER_VALIDATE_EMAIL)) {
            $replyTo[] = new Address($this->replyToEmail, $senderName);
        } elseif ($globalReplyTo = config('mail.reply_to.address')) {
            $replyTo[] = new Address($globalReplyTo, config('mail.reply_to.name', $senderName));
        }

        return new Envelope(
            replyTo: $replyTo,
            subject: "Please Confirm Your Upcoming Appointment — {$clinicName}",
        );
    }

    public function content(): Content
    {
        $tenant = $this->appointment->tenant;
        $branch = $this->appointment->branch;
        $patient = $this->appointment->patient;
        $dentist = $this->appointment->dentist;

        $patientName = $patient ? $patient->first_name : 'Valued Patient';
        $doctorName = User::formatDoctorName($dentist, 'Attending Dentist');
        $clinicName = $tenant?->name ?? 'Dental Clinic';
        $branchName = $branch?->name ?? 'Main Branch';
        $purpose = $this->appointment->purpose ?: 'Dental Consultation & Assessment';

        // Format date and time
        if ($this->appointment->scheduling_type === 'open_time') {
            $dateLabel = $this->appointment->appointment_day?->format('l, F j, Y') . ' • Open Time (Visit Anytime)';
        } elseif ($this->appointment->scheduled_start_at && $this->appointment->scheduled_end_at) {
            $start = Carbon::parse($this->appointment->scheduled_start_at);
            $end = Carbon::parse($this->appointment->scheduled_end_at);
            $dateLabel = $start->format('l, F j, Y') . ' • ' . $start->format('g:i A') . ' - ' . $end->format('g:i A');
        } else {
            $dateLabel = $this->appointment->appointment_day?->format('l, F j, Y') ?? 'Scheduled Date';
        }

        $confirmationUrl = url("/confirm-appointment?token={$this->rawToken}");
        $expiresAtLabel = $this->token->expires_at?->format('F j, Y \a\t g:i A');

        return new Content(
            view: 'emails.appointment_confirmation',
            with: [
                'clinicName' => $clinicName,
                'branchName' => $branchName,
                'patientName' => $patientName,
                'doctorName' => $doctorName,
                'dateLabel' => $dateLabel,
                'purpose' => $purpose,
                'confirmationUrl' => $confirmationUrl,
                'expiresAtLabel' => $expiresAtLabel,
            ],
        );
    }
}
