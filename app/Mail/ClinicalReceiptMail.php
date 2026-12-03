<?php

namespace App\Mail;

use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Models\Invoice;
use App\Models\PatientVisit;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class ClinicalReceiptMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly PatientVisit $visit,
        public readonly ?Invoice $invoice = null,
        public readonly ?string $replyToEmail = null
    ) {}

    public function envelope(): Envelope
    {
        $this->visit->loadMissing([
            'tenant',
            'branch' => fn ($q) => $q->withoutGlobalScopes(),
        ]);

        $resolver = app(ClinicEmailIdentityResolver::class);
        $identity = $resolver->resolve(
            tenant: $this->visit->tenant,
            branch: $this->visit->branch
        );

        $receiptNumber = $this->visit->receipt_number ?: ($this->invoice?->invoice_number ?: "REC-{$this->visit->id}");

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
            subject: "Official Treatment Receipt [{$receiptNumber}] — {$identity->clinicName}",
        );
    }

    public function content(): Content
    {
        $this->visit->loadMissing([
            'tenant',
            'branch' => fn ($q) => $q->withoutGlobalScopes(),
            'patient' => fn ($q) => $q->withoutGlobalScopes(),
            'treatingDoctor',
        ]);

        $resolver = app(ClinicEmailIdentityResolver::class);
        $identity = $resolver->resolve(
            tenant: $this->visit->tenant,
            branch: $this->visit->branch
        );

        $patient = $this->visit->patient;
        $doctor = $this->visit->treatingDoctor;
        $patientName = $patient ? ($patient->first_name . ' ' . $patient->last_name) : 'Valued Patient';
        $doctorName = User::formatDoctorName($doctor, 'Attending Dentist');
        $receiptNumber = $this->visit->receipt_number ?: ($this->invoice?->invoice_number ?: "REC-{$this->visit->id}");
        $completedAt = \App\Support\ClinicTimezone::formatInstant(
            $this->visit->completed_at ?? $this->visit->started_at ?? now(),
            'F j, Y, g:i A',
            $this->visit->branch?->getTimezone() ?? $this->visit->tenant?->timezone
        );

        $totalBilled = number_format((float) ($this->invoice ? $this->invoice->total_amount : ($this->visit->total_billed ?? 0)), 2);
        $totalPaid = number_format((float) ($this->invoice ? $this->invoice->amount_paid : ($this->visit->total_paid ?? 0)), 2);
        $balanceDue = number_format((float) ($this->invoice ? $this->invoice->balance_due : ($this->visit->balance_due ?? 0)), 2);

        return new Content(
            view: 'emails.clinical_receipt',
            text: 'emails.clinical_receipt_text',
            with: [
                'clinicName' => $identity->clinicName,
                'branchName' => $identity->branchName,
                'senderName' => $identity->senderName,
                'patientName' => $patientName,
                'doctorName' => $doctorName,
                'receiptNumber' => $receiptNumber,
                'completedAt' => $completedAt,
                'totalBilled' => $totalBilled,
                'totalPaid' => $totalPaid,
                'balanceDue' => $balanceDue,
                'logoUrl' => $identity->logoUrl,
                'clinicAddress' => $identity->clinicAddress,
                'clinicPhone' => $identity->clinicPhone,
                'replyToEmail' => $this->replyToEmail ?: $identity->replyToEmail,
            ],
        );
    }
}
