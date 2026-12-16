{{ !empty($isReschedule) ? 'Rescheduled Appointment Confirmation Request' : 'Appointment Confirmation Request' }}
================================

Hello {{ $patientName }},

@if(!empty($isReschedule))
Your appointment at {{ $clinicName }} has been rescheduled to the updated date and time below. Please confirm your new booking to secure your operatory slot.
@else
Your appointment at {{ $clinicName }} has been reserved. Please confirm your booking to secure your operatory slot.
@endif

APPOINTMENT SCHEDULE DETAILS
----------------------------
- Clinic: {{ $clinicName }}@if(!empty($branchName)) ({{ $branchName }})@endif
- Schedule: {{ $dateLabel }}
@if(!empty($doctorName))- Attending Dentist: {{ $doctorName }}
@endif
@if(!empty($purpose))- Purpose: {{ $purpose }}
@endif

CONFIRM YOUR APPOINTMENT:
{{ $confirmationUrl }}
@if(!empty($expiresAtLabel))
(This confirmation link expires on {{ $expiresAtLabel }}.)
@endif

@if(!empty($rescheduleUrl))
NEED A DIFFERENT TIME? RESCHEDULE APPOINTMENT:
{{ $rescheduleUrl }}

@else
Need to reschedule? Please contact {{ $clinicName }} directly.
@endif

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
