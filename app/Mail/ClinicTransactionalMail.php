<?php

namespace App\Mail;

use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Models\Branch;
use App\Models\Tenant;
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
        public readonly ?string $replyToName = null,
        public readonly ?string $logoUrl = null,
        public readonly ?string $clinicAddress = null,
        public readonly ?string $clinicPhone = null,
        public readonly ?int $tenantId = null,
        public readonly ?int $branchId = null
    ) {}

    public function envelope(): Envelope
    {
        $senderAddress = config('mail.from.address', 'dentra@xoftwarex.com');

        // Centralized clinic sender identity resolution
        $resolver = app(ClinicEmailIdentityResolver::class);
        $identity = $resolver->resolve(
            tenant: $this->tenantId ?: null,
            branch: $this->branchId ?: null
        );

        $senderName = $identity->senderName;
        // Include branch name if available and not redundant
        $activeBranchName = $identity->branchName ?? $this->branchName;
        if (! empty($activeBranchName) && strcasecmp($activeBranchName, 'Main Branch') !== 0 && ! str_contains(strtolower($identity->clinicName), strtolower($activeBranchName))) {
            $senderName = "{$identity->clinicName} — {$activeBranchName}";
        }

        $replyTo = [];
        $resolvedReplyTo = $this->replyToEmail ?: $identity->replyToEmail;
        if (! empty($resolvedReplyTo) && filter_var($resolvedReplyTo, FILTER_VALIDATE_EMAIL)) {
            $replyTo[] = new Address(
                $resolvedReplyTo,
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
        $cleanClinicName = trim((string) preg_replace('/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/i', '', $this->clinicName));
        if ($cleanClinicName === '') {
            $cleanClinicName = $this->clinicName;
        }

        return new Content(
            view: 'emails.clinic_transactional',
            text: 'emails.clinic_transactional_text',
            with: [
                'clinicName' => $cleanClinicName,
                'branchName' => $this->branchName,
                'emailSubject' => $this->emailSubject,
                'heading' => $this->heading,
                'patientFirstName' => $this->patientFirstName,
                'introMessage' => $this->introMessage,
                'details' => $this->details,
                'actionLabel' => $this->actionLabel,
                'actionUrl' => $this->actionUrl,
                'footerNote' => $this->footerNote,
                'logoUrl' => $this->logoUrl,
                'clinicAddress' => $this->clinicAddress,
                'clinicPhone' => $this->clinicPhone,
                'replyToEmail' => $this->replyToEmail,
            ],
        );
    }
}
