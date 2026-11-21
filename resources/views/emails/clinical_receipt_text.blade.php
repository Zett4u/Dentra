Official Treatment & Payment Receipt
=====================================

Hello {{ $patientName }},

Thank you for visiting {{ $clinicName }}. Below is the official summary of your clinical visit and payment transaction.

RECEIPT REFERENCE: {{ $receiptNumber }}
--------------------------------------
- Clinic / Branch: {{ $clinicName }}@if(!empty($branchName)) ({{ $branchName }})@endif
- Patient: {{ $patientName }}
@if(!empty($doctorName))- Attending Dentist: {{ $doctorName }}
@endif
- Date of Service: {{ $completedAt }}
- Total Billed: PHP {{ $totalBilled }}
- Amount Paid: PHP {{ $totalPaid }}
- Balance Remaining: PHP {{ $balanceDue }}

Please retain this receipt for your records. If you have any inquiries, please contact {{ $clinicName }}.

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
