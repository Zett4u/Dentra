<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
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
        public readonly ?string $footerNote = null,
        public readonly ?string $replyToEmail = null,
        public readonly ?string $replyToName = null
    ) {}

    public function envelope(): Envelope
    {
        $senderAddress = config('mail.from.address', 'dentra@xoftwarex.com');
        $senderName = ! empty($this->branchName)
            ? "{$this->clinicName} — {$this->branchName}"
            : $this->clinicName;

        $replyTo = [];
        if (! empty($this->replyToEmail) && filter_var($this->replyToEmail, FILTER_VALIDATE_EMAIL)) {
            $replyTo[] = new Address(
                $this->replyToEmail,
                $this->replyToName ?? $senderName
            );
        } elseif ($globalReplyTo = config('mail.reply_to.address')) {
            $replyTo[] = new Address(
                $globalReplyTo,
                config('mail.reply_to.name', $senderName)
            );
        }

        return new Envelope(
            from: new Address($senderAddress, $senderName),
            replyTo: $replyTo,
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

