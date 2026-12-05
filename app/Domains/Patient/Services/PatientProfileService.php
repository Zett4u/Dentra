<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Clinical\Support\LedgerEditLogPresenter;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\ClinicPackage;
use App\Models\DentistChairSession;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use App\Support\ClinicTimezone;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\Schema;

class PatientProfileService
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientCryptoService $cryptoService,
        private readonly SecurityAuditService $auditService,
        private readonly PatientFinancialSummaryService $financialSummaryService,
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
        $phone = $patient->phone_ciphertext ? $this->cryptoService->decryptPhone($patient->phone_ciphertext) : null;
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
                $apptTz = $appt->branch?->getTimezone() ?? $patient->tenant?->timezone ?? 'Asia/Manila';
                $timeLabel = $appt->scheduling_type === 'open_time'
                    ? 'Open Time (Anytime)'
                    : ($appt->scheduled_start_at
                        ? $appt->scheduled_start_at->format('g:i A')
                            .($appt->scheduled_end_at
                                ? ' – '.$appt->scheduled_end_at->format('g:i A')
                                : '')
                        : 'Flexible');

                return [
                    'id' => (int) $appt->id,
                    'appointment_day' => $appt->appointment_day?->format('Y-m-d') ?? 'N/A',
                    'scheduled_start_at' => ClinicTimezone::wallClockToIso8601($appt->scheduled_start_at, $apptTz),
                    'scheduled_end_at' => ClinicTimezone::wallClockToIso8601($appt->scheduled_end_at, $apptTz),
                    'duration_minutes' => $appt->getDurationMinutesResolved(),
                    'time_label' => $timeLabel,
                    'scheduling_type' => (string) $appt->scheduling_type,
                    'status' => (string) $appt->status,
                    'purpose' => $appt->purpose,
                    'notes' => $appt->notes,
                    'dentist_user_id' => $appt->dentist_user_id ? (int) $appt->dentist_user_id : null,
                    'dentist_name' => User::formatDoctorName($appt->dentist),
                    'branch_id' => $appt->branch_id ? (int) $appt->branch_id : null,
                    'branch_name' => (string) ($appt->branch?->name ?? 'Main Clinic'),
                    'revision' => (int) ($appt->revision ?? 1),
                    'cancellation_reason' => $appt->cancellation_reason,
                ];
            })
            ->values()
            ->all();

        $canReadClinicalNotes = $this->capabilityResolver->can($actor, 'clinical_records.read', $tenantCtx, $branchCtx);

        $activeBranchId = (int) ($branchCtx?->getBranchId() ?: ($primaryBranch?->id ?? 0));
        $activeBranch = $activeBranchId > 0
            ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($activeBranchId)
            : $primaryBranch;
        $branchTimezone = $activeBranch?->getTimezone() ?? ($tenantCtx->getTimezone() ?: 'Asia/Manila');
        $branchToday = CarbonImmutable::now($branchTimezone)->toDateString();
        $branchStartOfTodayUtc = CarbonImmutable::parse("{$branchToday} 00:00:00", $branchTimezone)->utc();

        $todayQueueTicket = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->when($activeBranchId > 0, fn ($q) => $q->where('branch_id', $activeBranchId))
            ->where('patient_id', $patientId)
            ->where('queue_date', $branchToday)
            ->whereIn('status', ['pending', 'waiting', 'called', 'seated', 'current'])
            ->orderByDesc('id')
            ->first();

        $occupiedChair = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->when($activeBranchId > 0, fn ($q) => $q->where('branch_id', $activeBranchId))
            ->where('patient_id', $patientId)
            ->where('status', 'occupied')
            ->first();

        $rawVisits = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['treatingDoctor', 'scheduledDoctor', 'clinicalNote', 'attachments', 'queueTicket'])
            ->orderByDesc('id')
            ->limit(25)
            ->get();

        $isActiveOpenVisitToday = static function (PatientVisit $visit) use (
            $todayQueueTicket,
            $occupiedChair,
            $branchToday,
            $branchStartOfTodayUtc
        ): bool {
            if ($visit->status !== 'open' || $visit->completed_at !== null) {
                return false;
            }
            if ($visit->queueTicket && $visit->queueTicket->queue_date && $visit->queueTicket->queue_date->format('Y-m-d') >= $branchToday) {
                return in_array((string) $visit->queueTicket->status, ['current', 'seated'], true);
            }
            if ($todayQueueTicket && (int) $todayQueueTicket->visit_id === (int) $visit->id && in_array((string) $todayQueueTicket->status, ['current', 'seated'], true)) {
                return true;
            }
            if ($occupiedChair && (int) $occupiedChair->visit_id === (int) $visit->id) {
                if ($occupiedChair->occupied_at === null || $occupiedChair->occupied_at->greaterThanOrEqualTo($branchStartOfTodayUtc)) {
                    return true;
                }
            }

            return $visit->started_at !== null && $visit->started_at->greaterThanOrEqualTo($branchStartOfTodayUtc);
        };

        $openVisit = $rawVisits->first($isActiveOpenVisitToday);
        $hasOpenVisit = $openVisit !== null;
        $activeVisitId = $openVisit?->id;

        $hasActiveChairToday = $occupiedChair !== null && (
            ($occupiedChair->queue_ticket_id && $todayQueueTicket && (int) $occupiedChair->queue_ticket_id === (int) $todayQueueTicket->id)
            || ($occupiedChair->visit_id && $openVisit && (int) $occupiedChair->visit_id === (int) $openVisit->id)
            || ($occupiedChair->occupied_at !== null && $occupiedChair->occupied_at->greaterThanOrEqualTo($branchStartOfTodayUtc))
        );

        $chairState = ($hasOpenVisit || $hasActiveChairToday || ($todayQueueTicket && in_array((string) $todayQueueTicket->status, ['current', 'seated'], true)))
            ? 'in_chair'
            : ($todayQueueTicket ? 'waiting' : 'not_in_chair');

        $encounters = $rawVisits->map(function (PatientVisit $visit) use ($canReadClinicalNotes, $patientId, $openVisit) {
            $doc = $visit->treatingDoctor ?? $visit->scheduledDoctor;
            $isActiveToday = $openVisit !== null && (int) $visit->id === (int) $openVisit->id;
            $effectiveStatus = ($visit->status === 'open' && ! $isActiveToday)
                ? 'interrupted'
                : (string) $visit->status;

            return [
                'id' => (int) $visit->id,
                'visit_date' => ($visit->started_at ?? $visit->created_at)?->format('Y-m-d h:i A') ?? 'N/A',
                'visit_type' => (string) ($visit->visit_type ?? 'consultation'),
                'status' => $effectiveStatus,
                'is_active_today' => $isActiveToday,
                'chief_complaint' => $canReadClinicalNotes ? $visit->chief_complaint : null,
                'clinical_summary' => $canReadClinicalNotes ? $visit->clinical_summary : null,
                'dentist_name' => User::formatDoctorName($doc, 'Assigned Clinician'),
                'total_billed' => (float) $visit->total_billed,
                'total_paid' => (float) $visit->total_paid,
                'balance_due' => (float) $visit->balance_due,
                'workspace_url' => $canReadClinicalNotes ? '/app/clinical/encounters/'.$visit->id : null,
                'clinical_note' => ($canReadClinicalNotes && $visit->clinicalNote) ? [
                    'is_locked' => (bool) $visit->clinicalNote->is_locked,
                    'locked_at' => $visit->clinicalNote->locked_at?->toIso8601String(),
                    'version' => (int) $visit->clinicalNote->version,
                    'subjective' => $visit->clinicalNote->subjective,
                    'objective' => $visit->clinicalNote->objective,
                    'assessment' => $visit->clinicalNote->assessment,
                    'plan' => $visit->clinicalNote->plan,
                ] : null,
                'attachments' => $visit->attachments->map(fn (VisitAttachment $att) => [
                    'id' => (int) $att->id,
                    'visit_id' => (int) $visit->id,
                    'attachment_type' => (string) ($att->attachment_type ?? 'document'),
                    'caption' => $att->caption,
                    'description' => $att->description,
                    'file_name' => (string) $att->file_name,
                    'file_size' => (int) ($att->file_size ?? 0),
                    'mime_type' => (string) ($att->mime_type ?? 'application/octet-stream'),
                    'uploader_name' => $att->uploader?->name ?? 'Clinician',
                    'uploaded_at' => $att->created_at?->toIso8601String(),
                    'view_url' => '/app/patients/'.$patientId.'/documents/'.$att->id,
                    'download_url' => '/app/patients/'.$patientId.'/documents/'.$att->id,
                ])->values()->all(),
            ];
        })
            ->values()
            ->all();

        $odontogramSummary = $canReadClinicalNotes
            ? PatientToothRecord::where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->where('is_active', true)
                ->where('condition', '!=', 'sound')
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
                ->all()
            : [];

        $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer'])
            ->orderByDesc('ledger_date')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();

        $indexCard = [];
        foreach ($ledgerRows as $row) {
            $fee = round((float) $row->fee, 2);
            $discount = round((float) $row->discount_amount, 2);
            $net = round(max(0.0, $fee - $discount), 2);
            $paid = round((float) $row->paid_amount, 2);
            $balance = round(max(0.0, $net - $paid), 2);
            $doc = $row->doctor ?? $row->signer;

            $indexCard[] = [
                'id' => (int) $row->id,
                'visit_id' => $row->visit_id ? (int) $row->visit_id : null,
                'ledger_date' => $row->ledger_date?->format('Y-m-d') ?? $row->created_at?->format('Y-m-d') ?? 'N/A',
                'tooth_number' => $canReadClinicalNotes ? ($row->tooth_number ?: '—') : '—',
                'finding' => $canReadClinicalNotes ? (string) $row->finding : 'Clinical procedure (restricted)',
                'fee' => $fee,
                'discount_amount' => $discount,
                'net_fee' => $net,
                'paid_amount' => $paid,
                'balance' => $balance,
                'doctor_id' => $row->doctor_id ? (int) $row->doctor_id : null,
                'doctor_name' => User::formatDoctorName($doc, 'Clinic Dentist'),
                'signed_by_user_id' => $row->signed_by_user_id ? (int) $row->signed_by_user_id : null,
                'signed_by_name' => $row->signer?->name,
                'sort_order' => (int) ($row->sort_order ?? 0),
                'status' => (string) ($row->status ?? 'in_progress'),
                'tdy' => (bool) ($row->tdy ?? false),
                'previous_balance' => round((float) ($row->previous_balance ?? 0), 2),
                'remarks' => $canReadClinicalNotes ? $row->remarks : null,
                'created_at' => $row->created_at?->toIso8601String(),
                'provenance' => 'V2 Clinical Ledger',
            ];
        }

        $editLogs = LedgerEditLog::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with('editor')
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(static fn (LedgerEditLog $log) => LedgerEditLogPresenter::format($log, $canReadClinicalNotes))
            ->values()
            ->all();

        $invoices = Invoice::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['items', 'payments.recordedBy', 'doctor'])
            ->orderByDesc('id')
            ->get();

        $billing = [];
        foreach ($invoices as $inv) {
            $sub = round((float) $inv->subtotal, 2);
            $disc = round((float) $inv->discount_amount, 2);
            $tot = round((float) $inv->total_amount, 2);
            $pd = $inv->resolvedVerifiedPaid();
            $isVoid = in_array(strtolower((string) $inv->invoice_status), ['void', 'voided'], true);
            $bal = $isVoid ? 0.00 : max(0.00, round($tot - $pd, 2));
            $derivedPaymentStatus = Invoice::resolveCanonicalPaymentStatus(
                (string) $inv->invoice_status,
                $tot,
                $pd,
                (string) $inv->payment_status
            );

            $billing[] = [
                'id' => (int) $inv->id,
                'invoice_number' => (string) $inv->invoice_number,
                'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
                'doctor_name' => $inv->doctor ? User::formatDoctorName($inv->doctor) : null,
                'invoice_status' => (string) $inv->invoice_status,
                'payment_status' => $derivedPaymentStatus,
                'subtotal' => $sub,
                'discount_amount' => $disc,
                'total_amount' => $tot,
                'amount_paid' => $pd,
                'balance_due' => $bal,
                'issued_at' => ($inv->finalized_at ?? $inv->created_at)?->format('Y-m-d h:i A') ?? 'N/A',
                'invoice_url' => '/app/billing/invoices/'.$inv->id,
                'items' => $inv->items->map(fn (InvoiceItem $item) => [
                    'id' => (int) $item->id,
                    'source_type' => (string) $item->source_type,
                    'source_id' => $item->source_id ? (int) $item->source_id : null,
                    'service_name_snapshot' => (string) $item->service_name_snapshot,
                    'tooth_number_snapshot' => $item->tooth_number_snapshot,
                    'unit_price_snapshot' => round((float) $item->unit_price_snapshot, 2),
                    'quantity' => (int) $item->quantity,
                    'discount_amount' => round((float) $item->discount_amount, 2),
                    'line_total' => round((float) $item->line_total, 2),
                ])->values()->all(),
                'payments' => $inv->payments->map(fn (PaymentTransaction $tx) => [
                    'id' => (int) $tx->id,
                    'payment_number' => (string) $tx->payment_number,
                    'action' => (string) $tx->action,
                    'amount' => round((float) $tx->amount, 2),
                    'payment_method' => (string) $tx->payment_method,
                    'reference_number' => $tx->reference_number,
                    'previous_payment_status' => (string) $tx->previous_payment_status,
                    'new_payment_status' => (string) $tx->new_payment_status,
                    'recorded_by_name' => $tx->recordedBy?->name ?? 'Cashier',
                    'reason' => $tx->reason,
                    'notes' => $tx->notes,
                    'recorded_at' => $tx->recorded_at?->toIso8601String(),
                ])->values()->all(),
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
            'name' => User::formatDoctorName($assignedDoctorUser),
            'email' => $assignedDoctorUser->email,
            'assigned_at' => $activeAssignment?->assigned_at?->toIso8601String(),
            'transfer_type' => (string) $activeAssignment?->transfer_type,
        ] : null;

        $patientPackages = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->with(['package', 'enrolledBy', 'cancelledBy', 'voidedBy', 'payments.recordedBy', 'payments.voidedBy', 'payments.invoice', 'payments.paymentTransaction'])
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
                'completed_at' => $pp->completed_at?->toIso8601String(),
                'cancelled_at' => $pp->cancelled_at?->toIso8601String(),
                'cancelled_by_name' => $pp->cancelledBy?->name,
                'cancellation_reason' => $pp->cancellation_reason,
                'voided_at' => $pp->voided_at?->toIso8601String(),
                'voided_by_name' => $pp->voidedBy?->name,
                'void_reason' => $pp->void_reason,
                'notes' => $pp->notes,
                'payments' => $pp->payments->map(fn ($pay) => [
                    'id' => (int) $pay->id,
                    'invoice_id' => $pay->invoice_id ? (int) $pay->invoice_id : null,
                    'invoice_number' => $pay->invoice?->invoice_number,
                    'payment_transaction_id' => $pay->payment_transaction_id ? (int) $pay->payment_transaction_id : null,
                    'payment_number' => $pay->paymentTransaction?->payment_number,
                    'amount_paid' => round((float) $pay->amount_paid, 2),
                    'payment_date' => $pay->payment_date?->format('Y-m-d') ?? $pay->created_at?->format('Y-m-d'),
                    'remarks' => (string) $pay->remarks,
                    'payment_method' => (string) $pay->payment_method,
                    'status' => (string) $pay->status,
                    'previous_balance' => round((float) $pay->previous_balance, 2),
                    'new_balance' => round((float) $pay->new_balance, 2),
                    'recorded_by_name' => $pay->recordedBy?->name ?? 'Cashier',
                    'void_reason' => $pay->void_reason,
                    'voided_at' => $pay->voided_at?->toIso8601String(),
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
                'visit_id' => $att->visit_id ? (int) $att->visit_id : null,
                'visit_date' => ($att->visit?->started_at ?? $att->visit?->created_at)?->format('Y-m-d') ?? 'Patient File',
                'attachment_type' => (string) ($att->attachment_type ?? 'document'),
                'caption' => $att->caption,
                'description' => $att->description,
                'file_name' => (string) $att->file_name,
                'file_size' => (int) ($att->file_size ?? 0),
                'mime_type' => (string) ($att->mime_type ?? 'application/octet-stream'),
                'uploader_name' => $att->uploader?->name ?? 'Clinician',
                'uploaded_at' => $att->created_at?->toIso8601String(),
                'view_url' => '/app/patients/'.$patientId.'/documents/'.$att->id,
                'download_url' => '/app/patients/'.$patientId.'/documents/'.$att->id,
            ])
            ->values()
            ->all();

        // Single Source of Truth for all patient financial metrics (Zero React Math)
        $financialSummary = $this->financialSummaryService->forPatient($tenantId, $patientId);

        $treatmentPlanItems = [];
        if ($canReadClinicalNotes && Schema::hasTable('treatment_plan_items')) {
            $treatmentPlanItems = TreatmentPlanItem::where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->with('doctor')
                ->orderByRaw("FIELD(status, 'pending', 'scheduled', 'in_progress', 'completed', 'archived', 'cancelled')")
                ->orderByDesc('planned_date')
                ->orderByDesc('id')
                ->get()
                ->map(fn (TreatmentPlanItem $plan) => [
                    'id' => (int) $plan->id,
                    'planned_date' => $plan->planned_date?->format('Y-m-d'),
                    'completed_date' => $plan->completed_date?->format('Y-m-d'),
                    'procedure_name' => (string) $plan->procedure_name,
                    'finding' => $plan->finding,
                    'tooth_number' => $plan->tooth_number ?: ($plan->raw_tooth_token ?: null),
                    'raw_tooth_token' => $plan->raw_tooth_token,
                    'fee' => round((float) $plan->fee, 2),
                    'discount_percent' => round((float) $plan->discount_percent, 2),
                    'discount_amount' => round((float) $plan->discount_amount, 2),
                    'net_amount' => round((float) $plan->net_amount, 2),
                    'paid_amount' => round((float) $plan->paid_amount, 2),
                    'balance' => round((float) $plan->balance, 2),
                    'status' => (string) $plan->status,
                    'raw_legacy_status' => $plan->raw_legacy_status,
                    'visit_id_completed' => $plan->visit_id_completed ? (int) $plan->visit_id_completed : null,
                    'linked_ledger_id' => $plan->linked_ledger_id ? (int) $plan->linked_ledger_id : null,
                    'doctor_name' => $plan->doctor ? User::formatDoctorName($plan->doctor, 'Clinic Dentist') : null,
                    'notes' => $plan->notes,
                ])
                ->values()
                ->all();
        }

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
        $latestClinicalNote = null;
        if ($canReadClinicalNotes) {
            $latestClinicalNote = ClinicalNote::where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->when($activeVisitId, fn ($q) => $q->where('visit_id', $activeVisitId))
                ->latest('id')
                ->first();
        }

        return [
            'id' => (int) $patient->id,
            'chart_number' => (string) $patient->chart_number,
            'first_name' => (string) $patient->first_name,
            'middle_name' => $patient->middle_name,
            'last_name' => (string) $patient->last_name,
            'suffix' => $patient->suffix,
            'full_name_formatted' => $fullName,
            'date_of_birth' => $patient->dob?->format('Y-m-d') ?? 'N/A',
            'birth_year' => $patient->effectiveBirthYear(),
            'age_years' => $patient->estimatedAge(),
            'estimated_age' => $patient->estimatedAge(),
            'gender' => (string) ($patient->gender ?? 'unspecified'),
            'occupation' => $patient->occupation,
            'phone' => $phone ?? '—',
            'email' => $email,
            'address' => $patient->address,
            'emergency_contact_name' => $patient->emergency_contact_name,
            'emergency_contact_phone' => $emergencyPhone,
            'intake_source' => (string) ($patient->intake_source ?? 'walk_in'),
            'status' => (string) $patient->status,
            'is_pediatric' => ($patient->estimatedAge() ?? 99) < 18,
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
            'has_open_visit' => $hasOpenVisit,
            'active_visit_id' => $activeVisitId ? (int) $activeVisitId : null,
            'chair_state' => $chairState,
            'today_queue_ticket' => $todayQueueTicket ? [
                'id' => (int) $todayQueueTicket->id,
                'queue_code' => (string) $todayQueueTicket->queue_code,
                'status' => (string) $todayQueueTicket->status,
            ] : null,
            'appointments' => $appointments,
            'encounters' => $encounters,
            'odontogram_summary' => $odontogramSummary,
            'index_card' => $indexCard,
            'treatment_plan_items' => $treatmentPlanItems,
            'treatment_plan_totals' => $financialSummary['treatment_plan_totals'] ?? [
                'total_items' => 0,
                'pending_count' => 0,
                'scheduled_count' => 0,
                'completed_count' => 0,
                'cancelled_count' => 0,
                'archived_count' => 0,
                'active_estimate' => 0.0,
                'completed_value' => 0.0,
            ],
            'edit_logs' => $editLogs,
            'ledger_edit_logs' => $editLogs,
            'index_card_totals' => $financialSummary['index_card_totals'],
            'billing' => $billing,
            'billing_totals' => $financialSummary['billing_totals'],
            'active_package' => $activePackage,
            'package_history' => $packageHistory,
            'available_packages' => $availablePackages,
            'package_totals' => $financialSummary['package_totals'],
            'documents' => $documents,
            'treatment_balance_due' => $financialSummary['treatment_balance_due'],
            'billing_balance_due' => $financialSummary['billing_balance_due'],
            'package_remaining_balance' => $financialSummary['package_remaining_balance'],
            'total_outstanding' => $financialSummary['total_outstanding'],
            'financial_status' => $financialSummary['financial_status'] ?? 'UNPAID',
            'ledger_balance' => $financialSummary['ledger_balance'] ?? $financialSummary['treatment_balance_due'],
            'subscription_balance' => $financialSummary['subscription_balance'] ?? $financialSummary['package_remaining_balance'],
            'balance_breakdown' => $financialSummary['balance_breakdown'] ?? 'none',
            'balance_breakdown_label' => $financialSummary['balance_breakdown_label'] ?? 'No Balance Due',
            'allergies_summary' => $allergiesSummary,
            'medical_alerts_summary' => $medicalAlertsSummary,
            'medical_alerts_updated_at' => $canViewAlerts ? $patient->medical_alerts_updated_at?->toIso8601String() : null,
            'medical_alerts_updated_by_name' => $canViewAlerts ? $patient->medicalAlertsUpdatedBy?->name : null,
            'latest_clinical_note' => $latestClinicalNote ? [
                'id' => (int) $latestClinicalNote->id,
                'visit_id' => $latestClinicalNote->visit_id ? (int) $latestClinicalNote->visit_id : null,
                'is_locked' => (bool) $latestClinicalNote->is_locked,
                'locked_at' => $latestClinicalNote->locked_at?->toIso8601String(),
                'version' => (int) $latestClinicalNote->version,
                'subjective' => $latestClinicalNote->subjective,
                'objective' => $latestClinicalNote->objective,
                'assessment' => $latestClinicalNote->assessment,
                'plan' => $latestClinicalNote->plan,
            ] : null,
        ];
    }
}
