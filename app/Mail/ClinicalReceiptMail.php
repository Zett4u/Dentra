<?php

namespace App\Mail;

use App\Models\Invoice;
use App\Models\PatientVisit;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class ClinicalReceiptMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly PatientVisit $visit,
        public readonly ?Invoice $invoice = null
    ) {}

    public function envelope(): Envelope
    {
        $clinicName = $this->visit->tenant?->name ?? 'Dental Clinic';
        $receiptNumber = $this->visit->receipt_number ?: ($this->invoice?->invoice_number ?: "REC-{$this->visit->id}");

        return new Envelope(
            subject: "Official Treatment Receipt [{$receiptNumber}] — {$clinicName}",
        );
    }

    public function content(): Content
    {
        $tenant = $this->visit->tenant;
        $patient = $this->visit->patient;
        $doctor = $this->visit->treatingDoctor;
        $clinicName = e((string) ($tenant?->name ?? 'Dental Clinic'));
        $patientName = e((string) ($patient ? $patient->full_name : 'Valued Patient'));
        $doctorName = e((string) ($doctor ? $doctor->name : 'Attending Dentist'));
        $receiptNumber = e((string) ($this->visit->receipt_number ?: ($this->invoice?->invoice_number ?: "REC-{$this->visit->id}")));
        $completedAt = e((string) ($this->visit->completed_at?->format('F j, Y, g:i A') ?? now()->format('F j, Y, g:i A')));
        $totalBilled = e(number_format((float) ($this->visit->total_billed ?? 0), 2));
        $totalPaid = e(number_format((float) ($this->visit->total_paid ?? 0), 2));
        $balanceDue = e(number_format((float) ($this->visit->balance_due ?? 0), 2));

        $html = <<<HTML
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Official Dental Receipt</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 24px; color: #1e293b;">
    <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
        <div style="background-color: #122a50; color: #ffffff; padding: 24px; text-align: center;">
            <h1 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.025em;">{$clinicName}</h1>
            <p style="margin: 4px 0 0; font-size: 13px; color: #94a3b8;">Official Payment Receipt &amp; Clinical Summary</p>
            <div style="margin-top: 12px; display: inline-block; background: rgba(255, 255, 255, 0.1); padding: 4px 12px; border-radius: 8px; font-family: monospace; font-size: 12px; font-weight: 700;">
                {$receiptNumber}
            </div>
        </div>
        <div style="padding: 24px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
                <tr>
                    <td style="padding: 6px 0; color: #64748b;">Patient:</td>
                    <td style="padding: 6px 0; font-weight: 700; text-align: right; color: #0f172a;">{$patientName}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #64748b;">Attending Dentist:</td>
                    <td style="padding: 6px 0; font-weight: 700; text-align: right; color: #0f172a;">{$doctorName}</td>
                </tr>
                <tr>
                    <td style="padding: 6px 0; color: #64748b;">Date:</td>
                    <td style="padding: 6px 0; text-align: right; color: #334155;">{$completedAt}</td>
                </tr>
            </table>
            <div style="border-top: 2px dashed #e2e8f0; padding-top: 16px; margin-top: 16px;">
                <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                    <tr>
                        <td style="padding: 6px 0; color: #64748b;">Total Billed:</td>
                        <td style="padding: 6px 0; font-weight: 700; text-align: right; font-family: monospace;">₱{$totalBilled}</td>
                    </tr>
                    <tr>
                        <td style="padding: 6px 0; color: #166534; font-weight: 700;">Amount Paid:</td>
                        <td style="padding: 6px 0; font-weight: 800; text-align: right; color: #166534; font-family: monospace; font-size: 15px;">₱{$totalPaid}</td>
                    </tr>
                    <tr>
                        <td style="padding: 6px 0; color: #64748b;">Remaining Balance:</td>
                        <td style="padding: 6px 0; font-weight: 700; text-align: right; font-family: monospace; color: #e11d48;">₱{$balanceDue}</td>
                    </tr>
                </table>
            </div>
            <p style="margin-top: 24px; font-size: 12px; color: #94a3b8; text-align: center; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                Thank you for trusting {$clinicName} with your dental health.
            </p>
        </div>
    </div>
</body>
</html>
HTML;

        return new Content(htmlString: $html);
    }
}

