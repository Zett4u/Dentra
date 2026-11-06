<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class ClinicTransactionalMail extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param  array<string, mixed>  $details
     */
    public function __construct(
        public readonly string $clinicName,
        public readonly string $branchName,
        public readonly string $emailSubject,
        public readonly string $heading,
        public readonly string $patientFirstName,
        public readonly string $introMessage,
        public readonly array $details = [],
        public readonly ?string $actionLabel = null,
        public readonly ?string $actionUrl = null,
        public readonly ?string $footerNote = null
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->emailSubject,
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.clinic_transactional',
            with: [
                'clinicName' => $this->clinicName,
                'branchName' => $this->branchName,
                'heading' => $this->heading,
                'patientFirstName' => $this->patientFirstName,
                'introMessage' => $this->introMessage,
                'details' => $this->details,
                'actionLabel' => $this->actionLabel,
                'actionUrl' => $this->actionUrl,
                'footerNote' => $this->footerNote,
            ],
        );
    }
}

