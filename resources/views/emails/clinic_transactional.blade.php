@extends('emails.layouts.master')

@section('content')
    <h1 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.35; letter-spacing: -0.01em;">
        {{ $heading }}
    </h1>

    <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #334155;">
        Hello {{ $patientFirstName }},
    </p>

    <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #334155;">
        {{ $introMessage }}
    </p>

    @if(!empty($details))
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 28px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <tr>
            <td style="padding: 12px 20px; background-color: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">
                Summary &amp; Schedule Details
            </td>
        </tr>
        <tr>
            <td style="padding: 18px 20px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; line-height: 1.6;">
                    @foreach($details as $label => $value)
                    <tr>
                        <td style="padding-bottom: 10px; color: #64748b; width: 38%; vertical-align: top;">{{ $label }}:</td>
                        <td style="padding-bottom: 10px; font-weight: 600; color: #0f172a; vertical-align: top;">{{ $value }}</td>
                    </tr>
                    @endforeach
                </table>
            </td>
        </tr>
    </table>
    @endif

    @if(!empty($actionUrl) && !empty($actionLabel))
    <div style="text-align: center; margin: 8px 0 28px;">
        <a href="{{ $actionUrl }}" target="_blank" class="cta-button" style="display: inline-block; padding: 14px 34px; background-color: #122a50; color: #ffffff !important; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 15px; box-shadow: 0 2px 5px rgba(18, 42, 80, 0.25); border: 1px solid #0f2240;">
            {{ $actionLabel }}
        </a>
    </div>
    @endif

    <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #64748b;">
        {{ $footerNote ?? "If you need to adjust your schedule or have any questions, please contact the clinic reception directly. Thank you for choosing {$clinicName}." }}
    </p>
@endsection
