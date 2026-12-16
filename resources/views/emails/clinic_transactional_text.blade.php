{{ $heading }}
{{ str_repeat('=', strlen($heading)) }}

Hello {{ $patientFirstName }},

{{ $introMessage }}

@if(!empty($details))
DETAILS
-------
@foreach($details as $label => $value)
- {{ $label }}: {{ $value }}
@endforeach
@endif

@if(!empty($actionUrl) && !empty($actionLabel))
{{ $actionLabel }}:
{{ $actionUrl }}
@endif

@if(!empty($secondaryActionUrl) && !empty($secondaryActionLabel))
{{ $secondaryActionLabel }}:
{{ $secondaryActionUrl }}
@endif

{{ $footerNote ?? "If you need to adjust your schedule or have any questions, please contact the clinic reception directly. Thank you for choosing {$clinicName}." }}

Warm regards,
{{ $clinicName }}
@if(!empty($branchName)){{ $branchName }}
@endif
@if(!empty($clinicAddress)){{ $clinicAddress }}
@endif
@if(!empty($clinicPhone))Tel: {{ $clinicPhone }}
@endif
@if(!empty($replyToEmail))Email: {{ $replyToEmail }}
@endif

(c) {{ date('Y') }} {{ $clinicName }}. Confidential clinical communication.
