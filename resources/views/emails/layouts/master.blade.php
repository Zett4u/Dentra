<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <title>{{ $emailSubject ?? ($heading ?? ($clinicName ?? 'Clinic Notification')) }}</title>
    <style type="text/css">
        body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
        table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
        img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
        body { margin: 0; padding: 0; width: 100% !important; min-width: 100%; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; }
        @media only screen and (max-width: 620px) {
            .email-container { width: 100% !important; max-width: 100% !important; border-radius: 0 !important; }
            .header-padding { padding: 24px 20px !important; }
            .content-padding { padding: 24px 20px !important; }
            .footer-padding { padding: 20px 20px !important; }
            .cta-button { width: 100% !important; box-sizing: border-box !important; text-align: center !important; }
        }
    </style>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
    <!-- Outer wrapper -->
    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc;">
        <tr>
            <td align="center" style="padding: 0;">
                <!-- Main Card -->
                <table role="presentation" class="email-container" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
                    <!-- Branded Header: Navy (#122a50) with Restrained Gold Accent (#c5a059) -->
                    <tr>
                        <td class="header-padding" style="padding: 28px 32px; background-color: #122a50; border-bottom: 3.5px solid #c5a059; color: #ffffff;">
                            @if(!empty($logoUrl))
                                <div style="margin-bottom: 12px;">
                                    <img src="{{ $logoUrl }}" alt="{{ $clinicName }}" height="38" style="max-height: 38px; display: block; border: 0;" />
                                </div>
                            @endif
                            <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.25; color: #ffffff;">
                                {{ $clinicName }}
                            </div>
                            @if(!empty($branchName))
                                <div style="font-size: 13px; font-weight: 500; color: #cbd5e1; margin-top: 4px; letter-spacing: 0.2px;">
                                    {{ $branchName }}
                                </div>
                            @endif
                        </td>
                    </tr>

                    <!-- Body Content -->
                    <tr>
                        <td class="content-padding" style="padding: 32px; background-color: #ffffff;">
                            @yield('content')

                            <!-- Standardized Clinic Signatory -->
                            <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid #f1f5f9; font-size: 14px; line-height: 1.6; color: #334155;">
                                <div style="color: #64748b; font-size: 13px;">Warm regards,</div>
                                <div style="font-weight: 700; color: #0f172a; margin-top: 2px;">{{ $clinicName }}</div>
                                @if(!empty($branchName))
                                    <div style="font-size: 12px; color: #64748b;">{{ $branchName }}</div>
                                @endif
                            </div>
                        </td>
                    </tr>

                    <!-- Standardized Footer -->
                    <tr>
                        <td class="footer-padding" style="padding: 24px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; line-height: 1.6; color: #64748b; text-align: center;">
                            <div style="font-weight: 700; color: #334155; margin-bottom: 4px;">
                                {{ $clinicName }}
                            </div>

                            @if(!empty($clinicAddress))
                                <div style="color: #64748b; margin-bottom: 2px;">
                                    {{ $clinicAddress }}
                                </div>
                            @endif

                            @if(!empty($clinicPhone) || !empty($replyToEmail))
                                <div style="color: #64748b; margin-bottom: 8px;">
                                    @if(!empty($clinicPhone))
                                        <span>Tel: {{ $clinicPhone }}</span>
                                    @endif
                                    @if(!empty($clinicPhone) && !empty($replyToEmail))
                                        <span style="color: #cbd5e1;">&bull;</span>
                                    @endif
                                    @if(!empty($replyToEmail))
                                        <a href="mailto:{{ $replyToEmail }}" style="color: #122a50; text-decoration: underline;">{{ $replyToEmail }}</a>
                                    @endif
                                </div>
                            @endif

                            <div style="font-size: 11px; color: #94a3b8; margin-top: 12px; border-top: 1px solid #e2e8f0; padding-top: 12px;">
                                This is an official confidential clinical notification intended exclusively for the addressed recipient. If you received this in error, please notify the clinic and discard this message.<br>
                                &copy; {{ date('Y') }} {{ $clinicName }}. All rights reserved.
                            </div>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
