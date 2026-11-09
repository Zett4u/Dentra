<?php

namespace App\Mail;

use App\Models\Appointment;
use App\Models\AppointmentToken;
use Carbon\Carbon;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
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
        public readonly string $patientEmail
    ) {}

    public function envelope(): Envelope
    {
        $clinicName = $this->appointment->tenant?->name ?? 'Dental Clinic';

        return new Envelope(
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
        if ($dentist) {
            $rawDoctorName = trim("{$dentist->first_name} {$dentist->last_name}");
            $cleanDoctorName = trim((string) preg_replace('/^Dr\.\s*/i', '', $rawDoctorName));
            $doctorName = "Dr. {$cleanDoctorName}";
        } else {
            $doctorName = 'Attending Dentist';
        }
        $clinicName = $tenant?->name ?? 'Dental Aesthetics Clinic';
        $branchName = $branch?->name ?? 'Main Branch';
        $purpose = $this->appointment->purpose ?: ($this->appointment->notes ?? 'Dental Consultation & Assessment');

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
