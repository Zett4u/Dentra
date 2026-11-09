<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Appointment;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Auth\Access\AuthorizationException;

class PatientProfileService
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientCryptoService $cryptoService,
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Retrieve a sanitized, decrypted, read-only patient profile.
     * Enforces strict fail-closed tenant boundary, resource-level capability check,
     * decrypts contact PII for authorized view, and emits an ISO 27001 / ASVS audit record.
     *
     * @return array<string, mixed>
     *
     * @throws AuthorizationException
     */
    public function getProfile(
        Patient $patient,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): array {
        // 1. Strict Fail-Closed Tenant Boundary
        if ((int) $patient->tenant_id !== (int) $tenantCtx->getTenantId()) {
            throw new AuthorizationException('Cross-tenant patient access strictly denied.');
        }

        // 2. Resource-Level Authorization Check (patients.view or delegated view)
        $canView = $this->capabilityResolver->can($actor, 'patients.view', $tenantCtx, $branchCtx, $patient)
            || $this->capabilityResolver->can($actor, 'patient_portal.delegated_view', $tenantCtx, $branchCtx, $patient);

        if (! $canView) {
            throw new AuthorizationException('Unauthorized to view patient profile.');
        }

        // 3. Eager load branch & doctor assignment associations safely
        $patient->loadMissing([
            'primaryBranchAssignment.branch',
            'branchAssignments.branch',
            'activeDoctorAssignment.doctor',
            'medicalAlertsUpdatedBy',
        ]);

        // 4. Decrypt PII contact envelopes for authorized view
        $phone = $this->cryptoService->decryptPhone($patient->phone_ciphertext);
        $email = $this->cryptoService->decryptEmail($patient->email_ciphertext);
        $emergencyPhone = $this->cryptoService->decryptEmergencyPhone($patient->emergency_contact_phone_ciphertext);

        // 5. Emit PHI-scrubbed Security Audit Event (ISO 27001 A.8.15 & ASVS L2)
        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'patient.viewed',
            tenantId: (int) $tenantCtx->getTenantId(),
            resourceType: 'patient',
            resourceId: (int) $patient->id,
            context: [
                'chart_number' => (string) $patient->chart_number,
                'branch_id' => $branchCtx?->getBranchId(),
                'actor_role' => $tenantCtx->getRole(),
            ]
        );

        // 6. Format Full Name
        $fullNameParts = array_filter([
            $patient->last_name.',',
            $patient->first_name,
            $patient->middle_name,
            $patient->suffix,
        ]);
        $fullName = implode(' ', $fullNameParts);

        // 7. Format Primary and All Branch Assignments
        $primaryBranch = $patient->primaryBranchAssignment?->branch;

        $branches = $patient->branchAssignments->map(function (PatientBranchAssignment $assignment) {
            return [
                'id' => (int) $assignment->branch_id,
                'name' => (string) ($assignment->branch?->name ?? 'Unknown Branch'),
                'slug' => (string) ($assignment->branch?->slug ?? ''),
                'assignment_type' => (string) $assignment->assignment_type,
                'assigned_at' => $assignment->assigned_at?->toIso8601String(),
            ];
        })->values()->all();

        $tenantId = (int) $tenantCtx->getTenantId();
        $patientId = (int) $patient->id;

        // 8. Load Tenant-Scoped Appointments, Clinical Encounters, Odontogram, Digital Index Card, and Billing
        $appointments = Appointment::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['dentist', 'branch'])
            ->orderByDesc('appointment_day')
            ->orderByDesc('id')
            ->limit(25)
            ->get()
            ->map(function (Appointment $appt) {
                $timeLabel = $appt->scheduling_type === 'open_time'
                    ? 'Open Time (Anytime)'
                    : ($appt->scheduled_start_at
                        ? $appt->scheduled_start_at->format('h:i A').($appt->scheduled_end_at ? ' – '.$appt->scheduled_end_at->format('h:i A') : '')
                        : 'Flexible');

                return [
                    'id' => (int) $appt->id,
                    'appointment_day' => $appt->appointment_day?->format('Y-m-d') ?? 'N/A',
                    'time_label' => $timeLabel,
                    'scheduling_type' => (string) $appt->scheduling_type,
                    'status' => (string) $appt->status,
                    'dentist_name' => $appt->dentist ? trim("Dr. {$appt->dentist->first_name} {$appt->dentist->last_name}") : 'Unassigned',
                    'branch_name' => (string) ($appt->branch?->name ?? 'Main Clinic'),
                ];
            })
            ->values()
            ->all();

        $encounters = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['treatingDoctor', 'scheduledDoctor'])
            ->orderByDesc('id')
            ->limit(25)
            ->get()
            ->map(function (PatientVisit $visit) {
                $doc = $visit->treatingDoctor ?? $visit->scheduledDoctor;

                return [
                    'id' => (int) $visit->id,
                    'visit_date' => ($visit->started_at ?? $visit->created_at)?->format('Y-m-d h:i A') ?? 'N/A',
                    'visit_type' => (string) ($visit->visit_type ?? 'consultation'),
                    'status' => (string) $visit->status,
                    'chief_complaint' => $visit->chief_complaint,
                    'clinical_summary' => $visit->clinical_summary,
                    'dentist_name' => $doc ? trim("Dr. {$doc->first_name} {$doc->last_name}") : 'Assigned Clinician',
                    'total_billed' => (float) $visit->total_billed,
                    'total_paid' => (float) $visit->total_paid,
                    'balance_due' => (float) $visit->balance_due,
                    'workspace_url' => '/app/clinical/encounters/'.$visit->id,
                ];
            })
            ->values()
            ->all();

        $odontogramSummary = PatientToothRecord::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('is_active', true)
            ->orderBy('tooth_number')
            ->get()
            ->map(function (PatientToothRecord $rec) {
                return [
                    'id' => (int) $rec->id,
                    'tooth_number' => (int) $rec->tooth_number,
                    'surface' => (string) ($rec->surface ?? 'Whole'),
                    'condition' => (string) $rec->condition,
                    'severity' => (string) ($rec->severity ?? 'moderate'),
                    'notes' => $rec->notes,
                    'recorded_at' => $rec->recorded_at?->format('Y-m-d') ?? $rec->created_at?->format('Y-m-d'),
                ];
            })
            ->values()
            ->all();

        $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer'])
            ->orderByDesc('ledger_date')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();

        $indexCard = [];
        $totalFee = 0.0;
        $totalDiscount = 0.0;
        $totalNet = 0.0;
        $totalPaid = 0.0;
        $totalBalance = 0.0;

        foreach ($ledgerRows as $row) {
            $fee = round((float) $row->fee, 2);
            $discount = round((float) $row->discount_amount, 2);
            $net = round(max(0.0, $fee - $discount), 2);
            $paid = round((float) $row->paid_amount, 2);
            $balance = round(max(0.0, $net - $paid), 2);

            $totalFee += $fee;
            $totalDiscount += $discount;
            $totalNet += $net;
            $totalPaid += $paid;
            $totalBalance += $balance;

            $doc = $row->doctor ?? $row->signer;

            $indexCard[] = [
                'id' => (int) $row->id,
                'visit_id' => $row->visit_id ? (int) $row->visit_id : null,
                'ledger_date' => $row->ledger_date?->format('Y-m-d') ?? $row->created_at?->format('Y-m-d') ?? 'N/A',
                'tooth_number' => $row->tooth_number ?: '—',
                'finding' => (string) $row->finding,
                'fee' => $fee,
                'discount_amount' => $discount,
                'net_fee' => $net,
                'paid_amount' => $paid,
                'balance' => $balance,
                'doctor_name' => $doc ? trim("Dr. {$doc->first_name} {$doc->last_name}") : 'Clinic Dentist',
                'provenance' => 'V2 Clinical Ledger',
            ];
        }

        $invoices = Invoice::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->orderByDesc('id')
            ->get();

        $billing = [];
        $billingSubtotal = 0.0;
        $billingDiscount = 0.0;
        $billingTotal = 0.0;
        $billingPaid = 0.0;
        $billingBalance = 0.0;

        foreach ($invoices as $inv) {
            $sub = round((float) $inv->subtotal, 2);
            $disc = round((float) $inv->discount_amount, 2);
            $tot = round((float) $inv->total_amount, 2);
            $pd = round((float) $inv->amount_paid, 2);
            $bal = round((float) $inv->balance_due, 2);

            if ($inv->invoice_status !== 'voided') {
                $billingSubtotal += $sub;
                $billingDiscount += $disc;
                $billingTotal += $tot;
                $billingPaid += $pd;
                $billingBalance += $bal;
            }

            $billing[] = [
                'id' => (int) $inv->id,
                'invoice_number' => (string) $inv->invoice_number,
                'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
                'invoice_status' => (string) $inv->invoice_status,
                'payment_status' => (string) $inv->payment_status,
                'subtotal' => $sub,
                'discount_amount' => $disc,
                'total_amount' => $tot,
                'amount_paid' => $pd,
                'balance_due' => $bal,
                'issued_at' => ($inv->finalized_at ?? $inv->created_at)?->format('Y-m-d h:i A') ?? 'N/A',
                'invoice_url' => '/app/billing/invoices/'.$inv->id,
            ];
        }

        // Patient Visit Count, Assigned Doctor, Active Package / History, Documents & Decrypted Alerts
        $visitCount = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->whereNull('deleted_at')
            ->count();

        $activeAssignment = $patient->activeDoctorAssignment;
        $assignedDoctorUser = $activeAssignment?->doctor;
        $assignedDoctor = $assignedDoctorUser ? [
            'id' => (int) $assignedDoctorUser->id,
            'name' => 'Dr. '.trim("{$assignedDoctorUser->first_name} {$assignedDoctorUser->last_name}"),
            'email' => $assignedDoctorUser->email,
            'assigned_at' => $activeAssignment?->assigned_at?->toIso8601String(),
            'transfer_type' => (string) $activeAssignment?->transfer_type,
        ] : null;

        $patientPackages = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['package', 'enrolledBy', 'payments.recordedBy'])
            ->orderByDesc('id')
            ->get();

        $formatPackage = static function (PatientPackage $pp): array {
            return [
                'id' => (int) $pp->id,
                'package_id' => (int) $pp->package_id,
                'package_name' => (string) ($pp->package?->package_name ?? 'Treatment Package'),
                'payment_type' => (string) ($pp->package?->payment_type ?? 'Installment'),
                'contract_amount' => round((float) $pp->contract_amount, 2),
                'discount_percent' => round((float) $pp->discount_percent, 2),
                'discount_amount' => round((float) $pp->discount_amount, 2),
                'total_payable' => round((float) $pp->total_payable, 2),
                'amount_paid' => round((float) $pp->amount_paid, 2),
                'remaining_balance' => round((float) $pp->remaining_balance, 2),
                'status' => (string) $pp->status,
                'enrolled_at' => $pp->enrolled_at?->toIso8601String(),
                'enrolled_by_name' => $pp->enrolledBy?->name ?? 'Clinic Staff',
                'notes' => $pp->notes,
                'payments' => $pp->payments->map(fn ($pay) => [
                    'id' => (int) $pay->id,
                    'amount_paid' => round((float) $pay->amount_paid, 2),
                    'payment_date' => $pay->payment_date?->format('Y-m-d') ?? $pay->created_at?->format('Y-m-d'),
                    'remarks' => (string) $pay->remarks,
                    'payment_method' => (string) $pay->payment_method,
                    'status' => (string) $pay->status,
                    'previous_balance' => round((float) $pay->previous_balance, 2),
                    'new_balance' => round((float) $pay->new_balance, 2),
                    'recorded_by_name' => $pay->recordedBy?->name ?? 'Cashier',
                ])->values()->all(),
            ];
        };

        $activePkgModel = $patientPackages->firstWhere('status', 'ACTIVE');
        $activePackage = $activePkgModel ? $formatPackage($activePkgModel) : null;
        $packageHistory = $patientPackages
            ->where('status', '!=', 'ACTIVE')
            ->map($formatPackage)
            ->values()
            ->all();

        $availablePackages = ClinicPackage::where('tenant_id', $tenantId)
            ->where('status', 'ACTIVE')
            ->orderBy('package_name', 'asc')
            ->get(['id', 'package_name', 'payment_type', 'discount_percent', 'contract_amount'])
            ->map(fn (ClinicPackage $pkg) => [
                'id' => (int) $pkg->id,
                'package_name' => (string) $pkg->package_name,
                'payment_type' => (string) $pkg->payment_type,
                'discount_percent' => round((float) $pkg->discount_percent, 2),
                'contract_amount' => round((float) $pkg->contract_amount, 2),
            ])
            ->values()
            ->all();

        $documents = VisitAttachment::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['visit', 'uploader'])
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(fn (VisitAttachment $att) => [
                'id' => (int) $att->id,
                'visit_id' => (int) $att->visit_id,
                'visit_date' => ($att->visit?->started_at ?? $att->visit?->created_at)?->format('Y-m-d') ?? 'N/A',
                'attachment_type' => (string) ($att->attachment_type ?? 'document'),
                'caption' => $att->caption,
                'description' => $att->description,
                'file_name' => (string) $att->file_name,
                'file_size' => (int) ($att->file_size ?? 0),
                'mime_type' => (string) ($att->mime_type ?? 'application/octet-stream'),
                'uploader_name' => $att->uploader?->name ?? 'Clinician',
                'uploaded_at' => $att->created_at?->toIso8601String(),
                'view_url' => '/app/clinical/encounters/'.$att->visit_id.'/attachments/'.$att->id,
            ])
            ->values()
            ->all();

        // Compute aggregate outstanding balance without double-counting invoiced visits
        $visitLedgerBalances = [];
        foreach ($ledgerRows as $row) {
            $vId = (int) ($row->visit_id ?? 0);
            $net = round(max(0.0, (float) $row->fee - (float) $row->discount_amount), 2);
            $bal = round(max(0.0, $net - (float) $row->paid_amount), 2);
            $visitLedgerBalances[$vId] = ($visitLedgerBalances[$vId] ?? 0.0) + $bal;
        }
        $visitInvoiceBalances = [];
        $standaloneInvoiceBalance = 0.0;
        foreach ($invoices as $inv) {
            if ($inv->invoice_status === 'voided') {
                continue;
            }
            $bal = round((float) $inv->balance_due, 2);
            if ($inv->visit_id) {
                $vId = (int) $inv->visit_id;
                $visitInvoiceBalances[$vId] = ($visitInvoiceBalances[$vId] ?? 0.0) + $bal;
            } else {
                $standaloneInvoiceBalance += $bal;
            }
        }
        $allVisitIds = array_unique(array_merge(array_keys($visitLedgerBalances), array_keys($visitInvoiceBalances)));
        $clinicalAndInvoiceBalance = $standaloneInvoiceBalance;
        foreach ($allVisitIds as $vId) {
            $clinicalAndInvoiceBalance += max($visitLedgerBalances[$vId] ?? 0.0, $visitInvoiceBalances[$vId] ?? 0.0);
        }
        $packageRemainingBalance = round((float) ($activePackage['remaining_balance'] ?? 0.0), 2);
        $totalOutstanding = round($clinicalAndInvoiceBalance + $packageRemainingBalance, 2);

        // Decrypted clinical alerts gated strictly behind clinical read capability
        $canViewAlerts = $this->capabilityResolver->can($actor, 'clinical_records.read_limited', $tenantCtx, $branchCtx)
            || $this->capabilityResolver->can($actor, 'clinical_records.read', $tenantCtx, $branchCtx);

        $allergiesSummary = $canViewAlerts
            ? $this->cryptoService->decryptClinicalText($patient->allergies_ciphertext)
            : null;
        $medicalAlertsSummary = $canViewAlerts
            ? $this->cryptoService->decryptClinicalText($patient->medical_alerts_ciphertext)
            : null;

        // 9. Return Sanitized Read-Only Profile Payload
        return [
            'id' => (int) $patient->id,
            'chart_number' => (string) $patient->chart_number,
            'first_name' => (string) $patient->first_name,
            'middle_name' => $patient->middle_name,
            'last_name' => (string) $patient->last_name,
            'suffix' => $patient->suffix,
            'full_name_formatted' => $fullName,
            'date_of_birth' => $patient->dob?->format('Y-m-d') ?? 'N/A',
            'age_years' => $patient->dob ? (int) $patient->dob->age : null,
            'gender' => (string) ($patient->gender ?? 'unspecified'),
            'phone' => $phone ?? '—',
            'email' => $email,
            'address' => $patient->address,
            'emergency_contact_name' => $patient->emergency_contact_name,
            'emergency_contact_phone' => $emergencyPhone,
            'intake_source' => (string) ($patient->intake_source ?? 'walk_in'),
            'status' => (string) $patient->status,
            'is_pediatric' => $patient->dob ? $patient->dob->age < 18 : false,
            'created_at' => $patient->created_at?->toIso8601String(),
            'updated_at' => $patient->updated_at?->toIso8601String(),
            'primary_branch' => $primaryBranch ? [
                'id' => (int) $primaryBranch->id,
                'name' => (string) $primaryBranch->name,
                'slug' => (string) $primaryBranch->slug,
            ] : null,
            'branches' => $branches,
            'assigned_doctor' => $assignedDoctor,
            'visit_count' => $visitCount,
            'last_visit_at' => $encounters[0]['visit_date'] ?? null,
            'latest_visit_id' => $encounters[0]['id'] ?? null,
            'appointments' => $appointments,
            'encounters' => $encounters,
            'odontogram_summary' => $odontogramSummary,
            'index_card' => $indexCard,
            'index_card_totals' => [
                'fee' => round($totalFee, 2),
                'discount' => round($totalDiscount, 2),
                'net' => round($totalNet, 2),
                'paid' => round($totalPaid, 2),
                'balance' => round($totalBalance, 2),
            ],
            'billing' => $billing,
            'billing_totals' => [
                'subtotal' => round($billingSubtotal, 2),
                'discount' => round($billingDiscount, 2),
                'total' => round($billingTotal, 2),
                'paid' => round($billingPaid, 2),
                'balance_due' => round($billingBalance, 2),
            ],
            'active_package' => $activePackage,
            'package_history' => $packageHistory,
            'available_packages' => $availablePackages,
            'documents' => $documents,
            'treatment_balance_due' => round($totalBalance, 2),
            'billing_balance_due' => round($billingBalance, 2),
            'package_remaining_balance' => $packageRemainingBalance,
            'total_outstanding' => $totalOutstanding,
            'allergies_summary' => $allergiesSummary,
            'medical_alerts_summary' => $medicalAlertsSummary,
            'medical_alerts_updated_at' => $canViewAlerts ? $patient->medical_alerts_updated_at?->toIso8601String() : null,
            'medical_alerts_updated_by_name' => $canViewAlerts ? $patient->medicalAlertsUpdatedBy?->name : null,
        ];
    }
}
