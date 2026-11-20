<?php

namespace App\Domains\Notification\Data;

use Illuminate\Mail\Mailables\Address;

class ClinicEmailIdentity
{
    public function __construct(
        public readonly string $clinicName,
        public readonly ?string $branchName = null,
        public readonly string $senderName = '',
        public readonly string $senderEmail = '',
        public readonly ?string $replyToEmail = null,
        public readonly string $replyToName = '',
        public readonly ?string $logoUrl = null,
        public readonly ?string $clinicAddress = null,
        public readonly ?string $clinicPhone = null
    ) {}

    /**
     * Build Laravel Address object for envelope 'from'.
     */
    public function getFromAddress(): Address
    {
        return new Address($this->senderEmail, $this->senderName);
    }

    /**
     * Build Laravel Address objects for envelope 'replyTo'.
     *
     * @return array<Address>
     */
    public function getReplyToAddresses(): array
    {
        $addresses = [];

        if (! empty($this->replyToEmail) && filter_var($this->replyToEmail, FILTER_VALIDATE_EMAIL)) {
            $addresses[] = new Address($this->replyToEmail, $this->replyToName ?: $this->senderName);
        } elseif ($globalReplyTo = config('mail.reply_to.address')) {
            $addresses[] = new Address(
                $globalReplyTo,
                config('mail.reply_to.name', $this->replyToName ?: $this->senderName)
            );
        }

        return $addresses;
    }

    /**
     * Export array for template view data.
     *
     * @return array<string, mixed>
     */
    public function toTemplateArray(): array
    {
        return [
            'clinicName' => $this->clinicName,
            'branchName' => $this->branchName,
            'senderName' => $this->senderName,
            'senderEmail' => $this->senderEmail,
            'replyToEmail' => $this->replyToEmail,
            'replyToName' => $this->replyToName,
            'logoUrl' => $this->logoUrl,
            'clinicAddress' => $this->clinicAddress,
            'clinicPhone' => $this->clinicPhone,
        ];
    }
}
