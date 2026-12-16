@extends('emails.layouts.master')

@section('content')
    <h1 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.35; letter-spacing: -0.01em;">
        {{ !empty($isReschedule) ? 'Rescheduled Appointment Confirmation' : 'Appointment Confirmation Request' }}
    </h1>

    <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #334155;">
        Hello {{ $patientName }},
    </p>

    <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #334155;">
        @if(!empty($isReschedule))
            Your appointment at {{ $clinicName }} has been rescheduled to the updated date and time below. Please confirm your new booking to secure your operatory slot.
        @else
            Your appointment at {{ $clinicName }} has been reserved. Please confirm your booking below to secure your operatory slot.
        @endif
    </p>

    <!-- Details Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 28px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <tr>
            <td style="padding: 12px 20px; background-color: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">
                Appointment Schedule Details
            </td>
        </tr>
        <tr>
            <td style="padding: 18px 20px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; line-height: 1.6;">
                    <tr>
                        <td style="padding-bottom: 10px; color: #64748b; width: 38%; vertical-align: top;">Clinic / Branch:</td>
                        <td style="padding-bottom: 10px; font-weight: 600; color: #0f172a; vertical-align: top;">
                            {{ $clinicName }}@if(!empty($branchName)) ({{ $branchName }})@endif
                        </td>
                    </tr>
                    <tr>
                        <td style="padding-bottom: 10px; color: #64748b; width: 38%; vertical-align: top;">Schedule:</td>
                        <td style="padding-bottom: 10px; font-weight: 700; color: #0f172a; vertical-align: top;">{{ $dateLabel }}</td>
                    </tr>
                    @if(!empty($doctorName))
                    <tr>
                        <td style="padding-bottom: 10px; color: #64748b; width: 38%; vertical-align: top;">Attending Dentist:</td>
                        <td style="padding-bottom: 10px; font-weight: 600; color: #0f172a; vertical-align: top;">{{ $doctorName }}</td>
                    </tr>
                    @endif
                    @if(!empty($purpose))
                    <tr>
                        <td style="color: #64748b; width: 38%; vertical-align: top;">Purpose:</td>
                        <td style="font-weight: 600; color: #0f172a; vertical-align: top;">{{ $purpose }}</td>
                    </tr>
                    @endif
                </table>
            </td>
        </tr>
    </table>

    <!-- CTA Buttons -->
    <div style="text-align: center; margin: 8px 0 28px;">
        <a href="{{ $confirmationUrl }}" target="_blank" class="cta-button" style="display: inline-block; padding: 14px 36px; background-color: #122a50; color: #ffffff !important; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 15px; box-shadow: 0 2px 5px rgba(18, 42, 80, 0.25); border: 1px solid #0f2240; margin: 4px 6px;">
            Confirm My Appointment
        </a>
        @if(!empty($rescheduleUrl))
            <a href="{{ $rescheduleUrl }}" target="_blank" style="display: inline-block; padding: 13px 28px; background-color: #ffffff; color: #122a50 !important; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 14px; border: 1.5px solid #cbd5e1; margin: 4px 6px;">
                Reschedule Appointment
            </a>
        @endif
        @if(!empty($expiresAtLabel))
            <p style="margin: 12px 0 0; font-size: 12px; color: #64748b;">
                This confirmation link remains active until {{ $expiresAtLabel }}.
            </p>
        @endif
    </div>

    <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #64748b;">
        @if(!empty($rescheduleUrl))
            Need a different date or time? Use the Reschedule Appointment button above, or contact {{ $clinicName }} directly at the contact details below.
        @else
            Need to reschedule? Please contact {{ $clinicName }} directly at the contact details below. Thank you for choosing {{ $clinicName }}.
        @endif
    </p>
@endsection
