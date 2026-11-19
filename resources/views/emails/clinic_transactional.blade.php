<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{{ $heading }}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);">
        <tr>
            <td style="padding: 28px 32px; background-color: #122a50; border-bottom: 3px solid #0d9488; color: #ffffff;">
                <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">{{ $clinicName }}</div>
                <div style="font-size: 13px; color: #cbd5e1; margin-top: 4px;">{{ $branchName }}</div>
            </td>
        </tr>
        <tr>
            <td style="padding: 32px;">
                <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a;">{{ $heading }}</h2>
                <p style="margin: 0 0 18px; font-size: 15px; line-height: 1.6; color: #334155;">
                    Hello {{ $patientFirstName }},
                </p>
                <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #334155;">
                    {{ $introMessage }}
                </p>

                @if(!empty($details))
                <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 28px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
                    <tr>
                        <td style="padding: 12px 20px; background-color: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">
                            Reference Details
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 18px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; line-height: 1.6;">
                                @foreach($details as $label => $value)
                                <tr>
                                    <td style="padding-bottom: 10px; color: #64748b; width: 38%;">{{ $label }}:</td>
                                    <td style="padding-bottom: 10px; font-weight: 700; color: #0f172a;">{{ $value }}</td>
                                </tr>
                                @endforeach
                            </table>
                        </td>
                    </tr>
                </table>
                @endif

                @if(!empty($actionUrl) && !empty($actionLabel))
                <div style="text-align: center; margin-bottom: 28px;">
                    <a href="{{ $actionUrl }}" target="_blank" style="display: inline-block; padding: 14px 36px; background-color: #0d9488; color: #ffffff; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 15px; box-shadow: 0 2px 4px rgba(13, 148, 136, 0.25);">
                        {{ $actionLabel }}
                    </a>
                </div>
                @endif

                <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #64748b;">
                    {{ $footerNote ?? 'Please contact the clinic reception if you have any questions or need assistance.' }}
                </p>
            </td>
        </tr>
        <tr>
            <td style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
                &copy; {{ date('Y') }} {{ $clinicName }}. All rights reserved. Confidential clinical notification.
            </td>
        </tr>
    </table>
</body>
</html>

