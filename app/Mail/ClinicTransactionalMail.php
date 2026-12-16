<?php

namespace App\Mail;

use App\Domains\Notification\Concerns\NormalizesClinicReplyTo;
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
    use Queueable, SerializesModels, NormalizesClinicReplyTo;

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
        public readonly ?int $branchId = null,
        public readonly ?string $secondaryActionLabel = null,
        public readonly ?string $secondaryActionUrl = null,
        public readonly ?string $secondaryActionNote = null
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
        if (! empty($activeBranchName) && ! str_contains(strtolower($identity->clinicName), strtolower($activeBranchName))) {
            $senderName = "{$identity->clinicName} — {$activeBranchName}";
        }

        $resolvedReplyTo = $this->replyToEmail ?: $identity->replyToEmail;
        $replyTo = $this->resolveSingleReplyTo($resolvedReplyTo, $this->replyToName ?? $senderName);
        $this->applySingleReplyToHeader($replyTo);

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
                'secondaryActionLabel' => $this->secondaryActionLabel,
                'secondaryActionUrl' => $this->secondaryActionUrl,
                'secondaryActionNote' => $this->secondaryActionNote,
                'footerNote' => $this->footerNote,
                'logoUrl' => $this->logoUrl,
                'clinicAddress' => $this->clinicAddress,
                'clinicPhone' => $this->clinicPhone,
                'replyToEmail' => $this->replyToEmail,
            ],
        );
    }
}
