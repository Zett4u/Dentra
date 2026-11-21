@extends('emails.layouts.master')

@section('content')
    <h1 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.35; letter-spacing: -0.01em;">
        Official Treatment &amp; Payment Receipt
    </h1>

    <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #334155;">
        Hello {{ $patientName }},
    </p>

    <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #334155;">
        Thank you for visiting {{ $clinicName }}. Below is the official summary of your clinical visit and payment transaction.
    </p>

    <!-- Receipt Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 28px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <tr>
            <td style="padding: 12px 20px; background-color: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">
                Receipt Reference: {{ $receiptNumber }}
            </td>
        </tr>
        <tr>
            <td style="padding: 18px 20px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; line-height: 1.6;">
                    <tr>
                        <td style="padding-bottom: 8px; color: #64748b; width: 38%; vertical-align: top;">Clinic / Branch:</td>
                        <td style="padding-bottom: 8px; font-weight: 600; color: #0f172a; vertical-align: top;">
                            {{ $clinicName }}@if(!empty($branchName)) ({{ $branchName }})@endif
                        </td>
                    </tr>
                    <tr>
                        <td style="padding-bottom: 8px; color: #64748b; width: 38%; vertical-align: top;">Patient Name:</td>
                        <td style="padding-bottom: 8px; font-weight: 600; color: #0f172a; vertical-align: top;">{{ $patientName }}</td>
                    </tr>
                    @if(!empty($doctorName))
                    <tr>
                        <td style="padding-bottom: 8px; color: #64748b; width: 38%; vertical-align: top;">Attending Dentist:</td>
                        <td style="padding-bottom: 8px; font-weight: 600; color: #0f172a; vertical-align: top;">{{ $doctorName }}</td>
                    </tr>
                    @endif
                    <tr>
                        <td style="padding-bottom: 12px; color: #64748b; width: 38%; vertical-align: top;">Date of Service:</td>
                        <td style="padding-bottom: 12px; font-weight: 600; color: #0f172a; vertical-align: top;">{{ $completedAt }}</td>
                    </tr>
                </table>

                <div style="border-top: 1px dashed #cbd5e1; padding-top: 14px; margin-top: 6px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; line-height: 1.6;">
                        <tr>
                            <td style="padding-bottom: 6px; color: #64748b; width: 38%;">Total Billed:</td>
                            <td style="padding-bottom: 6px; font-weight: 600; text-align: right; color: #0f172a;">PHP {{ $totalBilled }}</td>
                        </tr>
                        <tr>
                            <td style="padding-bottom: 6px; color: #047857; font-weight: 600; width: 38%;">Amount Paid:</td>
                            <td style="padding-bottom: 6px; font-weight: 700; text-align: right; color: #047857;">PHP {{ $totalPaid }}</td>
                        </tr>
                        <tr>
                            <td style="color: #64748b; width: 38%;">Balance Remaining:</td>
                            <td style="font-weight: 700; text-align: right; color: {{ (float) str_replace(',', '', $balanceDue) > 0 ? '#b91c1c' : '#0f172a' }};">
                                PHP {{ $balanceDue }}
                            </td>
                        </tr>
                    </table>
                </div>
            </td>
        </tr>
    </table>

    <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #64748b;">
        Please retain this receipt for your records. If you have any inquiries regarding your statement or treatment summary, please contact {{ $clinicName }}.
    </p>
@endsection
