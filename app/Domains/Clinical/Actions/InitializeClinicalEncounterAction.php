<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Clinical\Support\LedgerEditLogPresenter;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\PaymentTransaction;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class InitializeClinicalEncounterAction
{
    /**
     * Initializes or loads an authorized clinical encounter and workspace context.
     * Enforces tenant boundaries, role privileges, and provides clinical note scaffolding.
     */
    public function execute(int $visitId, User $actor): array
    {
        $tenantCtx = TenantContext::current();
        if (! $tenantCtx) {
            throw new AccessDeniedHttpException('TENANT_CONTEXT_REQUIRED');
        }

        $branchCtx = BranchContext::current();
        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) ($branchCtx?->getBranchId() ?? 0);

        $visit = PatientVisit::where('id', $visitId)
            ->where('tenant_id', $tenantId)
            ->with([
                'patient',
                'treatingDoctor',
                'scheduledDoctor',
                'queueTicket',
                'appointment',
            ])
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $actorRole = $tenantCtx->getRole() ?: $actor->role;
        $isAdminRole = in_array($actorRole, ['admin', 'org_owner', 'branch_admin'], true)
            || ($branchCtx?->isOrgAdminBypass() ?? false);

        // Branch boundary check (actor must have permission in this branch or be tenant admin)
        if (! $isAdminRole && $branchId && (int) $branchId !== (int) $visit->branch_id) {
            throw new AccessDeniedHttpException('You do not have permission to view encounters for this branch.');
        }

        // Clinical Encounter Workspace Authorization:
        // Only licensed dentists (or an org_owner/admin who also holds a verified DentistProfile in this tenant)
        // may access the clinical encounter workspace. Non-practitioner owners/admins, receptionists/staff,
        // patients, and platform operators are forbidden.
        $tenantOperationsMode = $tenantCtx->getOperationsMode();
        $branchOperationsMode = $branchCtx?->getOperationsMode();
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloAdminOverride = ($effectiveMode === 'solo_practice' && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true));

        $dentistProfile = $actor->getDentistProfile($tenantId);
        $isAuthorizedClinician = $actorRole === 'doctor'
            || $isSoloAdminOverride
            || (in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true) && $dentistProfile && $dentistProfile->isVerified());

        if (! $isAuthorizedClinician) {
            throw new AccessDeniedHttpException('UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS: Clinical encounter workspace is restricted to licensed dentists.');
        }

        // Professional Credential Governance:
        // Revoking standing immediately blocks new/in-progress clinical encounters while preserving historical completed encounters.
        // In Solo Practice mode, standing requirements are waived (parity with CompleteClinicalEncounterAction).
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        if (! $isSoloPractice && $actorRole === 'doctor' && $visit->status !== 'completed') {
            if (! $dentistProfile || ! $dentistProfile->isVerified()) {
                throw new AccessDeniedHttpException('DOCTOR_CREDENTIALS_REVOKED: Clinical encounters require active, verified professional standing.');
            }
        }

        // Initialize Clinical Note if not already created
        $note = DB::transaction(function () use ($visit) {
            return ClinicalNote::firstOrCreate(
                [
                    'tenant_id' => $visit->tenant_id,
                    'visit_id' => $visit->id,
                ],
                [
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'doctor_id' => $visit->treating_doctor_id,
                    'subjective' => ($visit->chief_complaint ?: $visit->appointment?->purpose) ?? '',
                    'objective' => '',
                    'assessment' => '',
                    'plan' => '',
                    'is_locked' => $visit->status === 'completed',
                    'version' => 1,
                ]
            );
        });

        $note->load(['amendments.doctor', 'doctor', 'lockedByUser']);

        // Load Attachments (S1-09.2)
        $attachments = VisitAttachment::where('visit_id', $visit->id)
            ->where('tenant_id', $tenantId)
            ->with('uploader')
            ->orderBy('created_at', 'asc')
            ->get();

        // Load Treatment Ledger Rows & Running Balance in 1 consolidated fetch (PERF-06)
        $allActiveLedger = VisitTreatmentLedger::where('patient_id', $visit->patient_id)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer', 'visit:id,clinical_summary'])
            ->get();

        $currentLedgerRows = $allActiveLedger
            ->where('visit_id', $visit->id)
            ->sortBy([
                ['sort_order', 'asc'],
                ['id', 'asc'],
            ])
            ->values();

        $sumRows = static function ($rows): array {
            $feeC = 0;
            $discC = 0;
            $netC = 0;
            $paidC = 0;
            $balC = 0;
            foreach ($rows as $r) {
                $pC = max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($r->paid_amount));
                if (\App\Models\VisitTreatmentLedger::isNonCollectibleStatus($r->status)) {
                    $paidC += $pC;
                    continue;
                }
                $fC = max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($r->fee));
                $dC = min($fC, max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($r->discount_amount)));
                $nC = max(0, $fC - $dC);
                $feeC += $fC;
                $discC += $dC;
                $netC += $nC;
                $paidC += $pC;
                $balC += max(0, $nC - $pC);
            }

            return [
                'fee' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($feeC),
                'discount' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($discC),
                'net' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($netC),
                'paid' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($paidC),
                'balance' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($balC),
            ];
        };

        $visitMetrics = $sumRows($currentLedgerRows);
        $visitFee = $visitMetrics['fee'];
        $visitDiscount = $visitMetrics['discount'];
        $visitNet = $visitMetrics['net'];
        $visitPaid = $visitMetrics['paid'];
        $visitBalance = $visitMetrics['balance'];

        $patientHistoryLedger = $allActiveLedger
            ->where('visit_id', '!=', $visit->id)
            ->sort(function (VisitTreatmentLedger $a, VisitTreatmentLedger $b): int {
                $dateCmp = strcmp(
                    (string) ($b->ledger_date?->format('Y-m-d') ?? ''),
                    (string) ($a->ledger_date?->format('Y-m-d') ?? '')
                );

                return $dateCmp !== 0 ? $dateCmp : ($b->id <=> $a->id);
            })
            ->values();

        $lifetimeMetrics = $sumRows($allActiveLedger);
        $lifetimeFee = $lifetimeMetrics['fee'];
        $lifetimeDiscount = $lifetimeMetrics['discount'];
        $lifetimeNet = $lifetimeMetrics['net'];
        $lifetimePaid = $lifetimeMetrics['paid'];
        $runningBalance = $lifetimeMetrics['balance'];

        $editLogs = LedgerEditLog::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->with('editor')
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(static fn (LedgerEditLog $log) => LedgerEditLogPresenter::format($log))
            ->values()
            ->all();

        // Load 52-Tooth Odontogram Chart (32 Permanent + 20 Primary, S1-10.1, Manual pp. 68–79)
        $odontogramAction = new GetPatientOdontogramAction();
        $odontogramData = $odontogramAction->execute($visit->patient_id, $tenantId);

        // The Digital Index Card is the only supported clinical workspace presentation. Any legacy
        // `tenants.default_clinical_chart` value ('odontogram' | 'split' | ...) is intentionally ignored (never read),
        // so a stale preference can never open an unsupported view. Historical odontogram data is preserved untouched.
        $defaultClinicalChart = 'digital_index_card';

        // Previous outstanding balance before this visit (cents-safe, excludes non-collectible plan/cancelled rows)
        $previousBalance = $sumRows($patientHistoryLedger)['balance'];

        $cryptoService = app(PatientCryptoService::class);
        $allergiesText = $cryptoService->decryptClinicalText($visit->patient?->allergies_ciphertext) ?? '';
        $medicalAlertsText = $cryptoService->decryptClinicalText($visit->patient?->medical_alerts_ciphertext) ?? '';
        $emergencyContactPhone = $visit->patient?->emergency_contact_phone_ciphertext
            ? $cryptoService->decryptEmergencyPhone($visit->patient->emergency_contact_phone_ciphertext)
            : null;

        $treatingDoctorProfile = $visit->treatingDoctor?->getDentistProfile($tenantId);
        $signerUser = $note->lockedByUser ?? $note->doctor;
        $signerProfile = $note->is_locked ? $signerUser?->getDentistProfile($tenantId) : null;

        // Longitudinal Patient History across Clinic Visits (Tab 3 & Tab 2 Safety Context)
        $pastVisits = PatientVisit::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->where('status', '!=', 'cancelled')
            ->with([
                'treatingDoctor',
                'branch',
                'clinicalNote.amendments',
                'treatmentLedgers',
                'attachments',
            ])
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->limit(20)
            ->get()
            ->map(function (PatientVisit $pastVisit) use ($visit) {
                $pastNote = $pastVisit->clinicalNote;

                return [
                    'id' => (int) $pastVisit->id,
                    'is_current' => (int) $pastVisit->id === (int) $visit->id,
                    'visit_type' => $pastVisit->visit_type,
                    'status' => $pastVisit->status,
                    'started_at' => \App\Support\ClinicTimezone::toIso8601($pastVisit->started_at),
                    'completed_at' => \App\Support\ClinicTimezone::toIso8601($pastVisit->completed_at),
                    'chief_complaint' => $pastVisit->chief_complaint,
                    'clinical_summary' => $pastVisit->clinical_summary,
                    'doctor_name' => $pastVisit->treatingDoctor
                        ? User::formatDoctorName($pastVisit->treatingDoctor)
                        : 'Attending Dentist',
                    'branch_name' => $pastVisit->branch?->name ?? 'Main Clinic',
                    'soap_summary' => $pastNote ? [
                        'subjective' => $pastNote->subjective ?? '',
                        'objective' => $pastNote->objective ?? '',
                        'assessment' => $pastNote->assessment ?? '',
                        'plan' => $pastNote->plan ?? '',
                        'is_locked' => (bool) $pastNote->is_locked,
                    ] : null,
                    'amendments_count' => $pastNote ? $pastNote->amendments->count() : 0,
                    'procedures' => $pastVisit->treatmentLedgers->map(fn ($row) => [
                        'id' => (int) $row->id,
                        'procedure_name' => $row->finding,
                        'tooth_numbers' => $row->tooth_number,
                        'status' => $row->status ?? 'in_progress',
                        'final_price' => round(max(0, (float) $row->fee - (float) $row->discount_amount), 2),
                        'paid_amount' => round((float) $row->paid_amount, 2),
                    ])->values()->all(),
                    'attachments' => $pastVisit->attachments->map(fn ($att) => [
                        'id' => (int) $att->id,
                        'visit_id' => (int) $pastVisit->id,
                        'attachment_type' => $att->attachment_type,
                        'caption' => $att->caption,
                        'file_name' => $att->file_name,
                        'file_size' => (int) $att->file_size,
                        'mime_type' => $att->mime_type,
                        'view_url' => route('app.clinical.attachments.show', ['visit' => $pastVisit->id, 'attachment' => $att->id]),
                        'uploaded_at' => \App\Support\ClinicTimezone::toIso8601($att->created_at),
                    ])->values()->all(),
                ];
            })
            ->values()
            ->all();

        $pendingLedgerPlans = $allActiveLedger
            ->where('status', 'planned')
            ->sortByDesc('id')
            ->take(25)
            ->values()
            ->map(fn ($row) => [
                'source' => 'ledger',
                'id' => (int) $row->id,
                'visit_id' => (int) $row->visit_id,
                'tooth_number' => $row->tooth_number,
                'procedure_name' => $row->finding,
                'fee' => round(max(0, (float) $row->fee - (float) $row->discount_amount), 2),
                'notes' => $row->remarks,
            ]);

        $proposedToothPlans = PatientToothRecord::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->where('is_active', true)
            ->where('treatment_status', 'proposed')
            ->orderByDesc('recorded_at')
            ->limit(25)
            ->get()
            ->map(fn ($row) => [
                'source' => 'odontogram',
                'id' => (int) $row->id,
                'visit_id' => $row->visit_id ? (int) $row->visit_id : null,
                'tooth_number' => (string) $row->tooth_number,
                'procedure_name' => $row->procedure_name ?: ucfirst(str_replace('_', ' ', $row->condition)),
                'fee' => null,
                'notes' => $row->notes,
            ]);

        $followUps = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->orderByDesc('recommended_due_date')
            ->orderByDesc('id')
            ->limit(15)
            ->get()
            ->map(fn ($fu) => [
                'id' => (int) $fu->id,
                'followup_type' => $fu->followup_type,
                'recommended_due_date' => $fu->recommended_due_date?->format('Y-m-d'),
                'interval_label' => $fu->interval_label,
                'status' => $fu->status,
                'notes' => $fu->notes,
            ])
            ->values()
            ->all();

        $historicalAttachments = VisitAttachment::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(30)
            ->get()
            ->map(fn ($att) => [
                'id' => (int) $att->id,
                'visit_id' => $att->visit_id ? (int) $att->visit_id : null,
                'attachment_type' => $att->attachment_type,
                'caption' => $att->caption,
                'file_name' => $att->file_name,
                'file_size' => (int) $att->file_size,
                'mime_type' => $att->mime_type,
                'view_url' => $att->visit_id
                    ? route('app.clinical.attachments.show', ['visit' => $att->visit_id, 'attachment' => $att->id])
                    : route('app.patients.documents.show', ['patient' => $visit->patient_id, 'document' => $att->id]),
                'uploaded_at' => \App\Support\ClinicTimezone::toIso8601($att->created_at),
            ])
            ->values()
            ->all();

        $activePackage = \App\Models\PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->where('status', 'ACTIVE')
            ->with('package')
            ->first();

        // Retrieve formal billing invoices for patient records / DCC billing tab parity
        $invoices = Invoice::where('tenant_id', $tenantId)
            ->where('patient_id', $visit->patient_id)
            ->with(['items', 'payments.recordedBy', 'doctor'])
            ->orderByDesc('id')
            ->get();

        $billing = [];
        $verifiedSubC = 0;
        $verifiedDiscC = 0;
        $verifiedTotC = 0;
        $verifiedPaidC = 0;
        $verifiedDueC = 0;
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
            if (! $isVoid) {
                $verifiedSubC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($sub);
                $verifiedDiscC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($disc);
                $verifiedTotC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($tot);
                $verifiedPaidC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($pd);
                $verifiedDueC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($bal);
            }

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
                    'payment_method' => (string) $tx->payment_method,
                    'amount' => round((float) $tx->amount, 2),
                    'payment_date' => ($tx->recorded_at ?? $tx->created_at)?->format('Y-m-d h:i A') ?? 'N/A',
                    'recorded_by' => $tx->recordedBy?->name ?? 'Staff',
                ])->values()->all(),
            ];
        }

        $billingTotals = [
            'subtotal' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($verifiedSubC),
            'discount' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($verifiedDiscC),
            'total' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($verifiedTotC),
            'paid' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($verifiedPaidC),
            'balance_due' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($verifiedDueC),
        ];

        $financialSummary = app(\App\Domains\Billing\Services\PatientFinancialSummaryService::class)
            ->forPatient($tenantId, (int) $visit->patient_id);

        $branch = \App\Models\Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($visit->branch_id);

        $branchDentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->leftJoin('branch_memberships', function ($join) use ($visit) {
                $join->on('branch_memberships.user_id', '=', 'users.id')
                    ->where('branch_memberships.branch_id', '=', $visit->branch_id);
            })
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('dentist_profiles.verification_status', 'verified')
            ->where('dentist_profiles.status', 'active')
            ->where(function ($q) {
                $q->where('branch_memberships.status', 'active')
                    ->orWhereNull('branch_memberships.id');
            })
            ->select([
                'users.id',
                'users.first_name',
                'users.last_name',
                'dentist_profiles.specialization',
                'dentist_profiles.license_number',
            ])
            ->distinct()
            ->orderBy('users.first_name')
            ->get()
            ->map(fn ($doc) => [
                'id' => (int) $doc->id,
                'name' => User::formatDoctorName($doc),
                'specialization' => $doc->specialization ?? 'General Clinical Dentistry',
                'license_number' => $doc->license_number ?? '',
            ])
            ->values()
            ->all();

        $treatingDoctorId = (int) ($visit->treatingDoctor?->id ?? $visit->treating_doctor_id);
        if ($treatingDoctorId > 0 && ! collect($branchDentists)->contains('id', $treatingDoctorId)) {
            array_unshift($branchDentists, [
                'id' => $treatingDoctorId,
                'name' => $visit->treatingDoctor ? User::formatDoctorName($visit->treatingDoctor) : 'Attending Dentist',
                'specialization' => $treatingDoctorProfile?->specialization ?? 'General Clinical Dentistry',
                'license_number' => $treatingDoctorProfile?->license_number ?? '',
            ]);
        }

        return [
            'default_clinical_chart' => $defaultClinicalChart,
            'branch' => [
                'id' => (int) $visit->branch_id,
                'name' => $branch?->name ?? 'Active Branch',
            ],
            'branch_dentists' => $branchDentists,
            'billing' => $billing,
            'billing_totals' => $billingTotals,
            'financial_summary' => $financialSummary,
            'active_package' => $activePackage ? [
                'id' => (int) $activePackage->id,
                'package_name' => $activePackage->package?->package_name ?? 'Treatment Package',
                'payment_type' => $activePackage->package?->payment_type ?? 'Installment',
                'contract_amount' => (float) $activePackage->contract_amount,
                'discount_percent' => (float) $activePackage->discount_percent,
                'discount_amount' => (float) $activePackage->discount_amount,
                'total_payable' => (float) $activePackage->total_payable,
                'amount_paid' => (float) $activePackage->amount_paid,
                'remaining_balance' => (float) $activePackage->remaining_balance,
                'status' => $activePackage->status,
            ] : null,
            'visit' => [
                'id' => $visit->id,
                'tenant_id' => $visit->tenant_id,
                'branch_id' => $visit->branch_id,
                'status' => $visit->status,
                'visit_type' => $visit->visit_type,
                'started_at' => \App\Support\ClinicTimezone::toIso8601($visit->started_at),
                'completed_at' => \App\Support\ClinicTimezone::toIso8601($visit->completed_at),
                'chief_complaint' => $visit->chief_complaint,
                'clinical_summary' => $visit->clinical_summary,
                'notes' => $visit->notes,
                'follow_up_decision' => $visit->follow_up_decision,
                'follow_up_date' => $visit->follow_up_date?->format('Y-m-d'),
                'follow_up_notes' => $visit->follow_up_notes,
                'receipt_number' => $visit->receipt_number,
                'total_billed' => (float) ($visit->total_billed ?? 0),
                'total_paid' => (float) ($visit->total_paid ?? 0),
                'balance_due' => (float) ($visit->balance_due ?? 0),
            ],
            'patient' => [
                'id' => $visit->patient?->id ?? $visit->patient_id,
                'name' => $visit->patient?->full_name ?? 'Patient',
                'first_name' => $visit->patient?->first_name ?? '',
                'last_name' => $visit->patient?->last_name ?? '',
                'chart_number' => $visit->patient?->chart_number,
                'date_of_birth' => $visit->patient?->dob?->format('Y-m-d'),
                'gender' => $visit->patient?->gender,
                'contact_number' => $visit->patient?->phone,
                'emergency_contact' => $visit->patient?->emergency_contact_name,
                'emergency_contact_phone' => $emergencyContactPhone,
                'allergies' => $this->splitClinicalList($allergiesText),
                'medical_alerts' => $this->splitClinicalList($medicalAlertsText),
                'allergies_text' => $allergiesText,
                'medical_alerts_text' => $medicalAlertsText,
                'medical_alerts_updated_at' => $visit->patient?->medical_alerts_updated_at?->toIso8601String(),
                'billing' => $billing,
                'billing_totals' => $billingTotals,
            ],
            'treating_doctor' => [
                'id' => $visit->treatingDoctor?->id ?? $visit->treating_doctor_id,
                'name' => $visit->treatingDoctor?->name ?? 'Attending Dentist',
                'email' => $visit->treatingDoctor?->email,
                'license_number' => $treatingDoctorProfile?->license_number,
                'specialization' => $treatingDoctorProfile?->specialization,
                'can_prescribe' => (bool) ($treatingDoctorProfile?->can_prescribe ?? false),
                'verification_status' => $treatingDoctorProfile?->verification_status ?? 'unverified',
                'is_verified' => (bool) ($treatingDoctorProfile?->isVerified() ?? false),
            ],
            'scheduled_doctor' => [
                'id' => $visit->scheduledDoctor?->id ?? $visit->treatingDoctor?->id,
                'name' => $visit->scheduledDoctor?->name ?? $visit->treatingDoctor?->name ?? 'Attending Dentist',
                'email' => $visit->scheduledDoctor?->email ?? $visit->treatingDoctor?->email,
            ],
            'queue_ticket' => $visit->queueTicket ? [
                'id' => $visit->queueTicket->id,
                'queue_code' => $visit->queueTicket->queue_code,
                'ticket_number' => $visit->queueTicket->ticket_number,
                'status' => $visit->queueTicket->status,
                'is_walk_in' => (bool) $visit->queueTicket->is_walk_in,
                'checkin_time' => \App\Support\ClinicTimezone::toIso8601($visit->queueTicket->checkin_time),
            ] : null,
            'appointment' => $visit->appointment ? [
                'id' => $visit->appointment->id,
                'scheduled_start_at' => \App\Support\ClinicTimezone::wallClockToIso8601($visit->appointment->scheduled_start_at),
                'scheduled_end_at' => \App\Support\ClinicTimezone::wallClockToIso8601($visit->appointment->scheduled_end_at),
                'service_name' => $visit->appointment->purpose ?? $visit->appointment->service_name ?? 'Consultation',
                'purpose' => $visit->appointment->purpose ?? 'Consultation',
            ] : null,
            'clinical_note' => [
                'id' => $note->id,
                'subjective' => $note->subjective ?? '',
                'objective' => $note->objective ?? '',
                'assessment' => $note->assessment ?? '',
                'plan' => $note->plan ?? '',
                'is_locked' => (bool) $note->is_locked,
                'locked_at' => \App\Support\ClinicTimezone::toIso8601($note->locked_at),
                'signed_by_name' => $note->is_locked && $signerUser ? User::formatDoctorName($signerUser) : null,
                'signed_by_license' => $signerProfile?->license_number,
                'version' => $note->version,
                'amendments' => $note->amendments->map(fn ($a) => [
                    'id' => $a->id,
                    'amendment_text' => $a->amendment_text,
                    'reason' => $a->reason,
                    'signed_at' => \App\Support\ClinicTimezone::toIso8601($a->signed_at),
                    'doctor_name' => $a->doctor?->name ?? 'Attending Dentist',
                ])->values()->all(),
            ],
            'attachments' => $attachments->map(fn ($att) => [
                'id' => $att->id,
                'attachment_type' => $att->attachment_type,
                'caption' => $att->caption,
                'description' => $att->description,
                'file_name' => $att->file_name,
                'file_size' => $att->file_size,
                'mime_type' => $att->mime_type,
                'view_url' => route('app.clinical.attachments.show', ['visit' => $visit->id, 'attachment' => $att->id]),
                'uploaded_at' => \App\Support\ClinicTimezone::toIso8601($att->created_at),
                'uploader_name' => $att->uploader?->name,
            ])->values()->all(),
            'ledger' => [
                'rows' => $currentLedgerRows->map(fn ($r) => [
                    'id' => $r->id,
                    'visit_id' => $r->visit_id,
                    'ledger_date' => $r->ledger_date?->format('Y-m-d') ?: date('Y-m-d'),
                    'tooth_number' => $r->tooth_number,
                    'finding' => $r->finding,
                    'fee' => round((float) $r->fee, 2),
                    'discount_amount' => round((float) $r->discount_amount, 2),
                    'net_fee' => round(max(0, (float) $r->fee - (float) $r->discount_amount), 2),
                    'paid_amount' => round((float) $r->paid_amount, 2),
                    'balance' => round(max(0, ((float) $r->fee - (float) $r->discount_amount) - (float) $r->paid_amount), 2),
                    'doctor_id' => $r->doctor_id,
                    'doctor_name' => $r->doctor?->name,
                    'signed_by_user_id' => $r->signed_by_user_id,
                    'signed_by_name' => $r->signer?->name,
                    'sort_order' => $r->sort_order,
                    'status' => $r->status ?? ($visit->status === 'completed' ? 'locked' : 'in_progress'),
                    'tdy' => (bool) ($r->tdy ?? false),
                    'previous_balance' => round((float) ($r->previous_balance ?? $previousBalance), 2),
                    'remarks' => $r->remarks ?? $visit->clinical_summary ?? '',
                    'source' => ($r->created_at && $r->created_at->lt('2026-10-01')) ? 'legacy_v1' : 'v2_cloud',
                    'created_at' => \App\Support\ClinicTimezone::toIso8601($r->created_at),
                ])->values()->all(),
                'visit_totals' => [
                    'fee' => round($visitFee, 2),
                    'discount' => round($visitDiscount, 2),
                    'net' => round($visitNet, 2),
                    'paid' => round($visitPaid, 2),
                    'balance' => round($visitBalance, 2),
                ],
                'patient_history' => $patientHistoryLedger->map(fn ($r) => [
                    'id' => $r->id,
                    'visit_id' => $r->visit_id,
                    'ledger_date' => $r->ledger_date?->format('Y-m-d') ?: date('Y-m-d'),
                    'tooth_number' => $r->tooth_number,
                    'finding' => $r->finding,
                    'fee' => round((float) $r->fee, 2),
                    'discount_amount' => round((float) $r->discount_amount, 2),
                    'net_fee' => round(max(0, (float) $r->fee - (float) $r->discount_amount), 2),
                    'paid_amount' => round((float) $r->paid_amount, 2),
                    'balance' => round(max(0, ((float) $r->fee - (float) $r->discount_amount) - (float) $r->paid_amount), 2),
                    'doctor_id' => $r->doctor_id,
                    'doctor_name' => $r->doctor?->name,
                    'signed_by_user_id' => $r->signed_by_user_id,
                    'signed_by_name' => $r->signer?->name,
                    'sort_order' => $r->sort_order,
                    'status' => $r->status ?? 'completed',
                    'tdy' => (bool) ($r->tdy ?? false),
                    'previous_balance' => round((float) ($r->previous_balance ?? 0), 2),
                    'remarks' => $r->remarks ?? $r->visit?->clinical_summary ?? 'Routine consultation',
                    'source' => ($r->created_at && $r->created_at->lt('2026-10-01')) ? 'legacy_v1' : 'v2_cloud',
                    'created_at' => \App\Support\ClinicTimezone::toIso8601($r->created_at),
                ])->values()->all(),
                'patient_balance_summary' => [
                    'previous_balance' => round($previousBalance, 2),
                    'lifetime_fee' => round($lifetimeFee, 2),
                    'lifetime_discount' => round($lifetimeDiscount, 2),
                    'lifetime_net' => round($lifetimeNet, 2),
                    'lifetime_paid' => round($lifetimePaid, 2),
                    'running_balance' => round($runningBalance, 2),
                ],
                'edit_logs' => $editLogs,
                'procedure_templates' => app(GetProcedureTemplatesAction::class)->execute(
                    tenantId: $tenantId,
                    doctorId: $visit->treating_doctor_id ? (int) $visit->treating_doctor_id : null,
                    branchId: $branchId > 0 ? $branchId : null
                ),
            ],
            'odontogram' => $odontogramData,
            'patient_history' => [
                'past_visits' => $pastVisits,
                'pending_treatment_plans' => $pendingLedgerPlans->concat($proposedToothPlans)->values()->all(),
                'follow_ups' => $followUps,
                'historical_attachments' => $historicalAttachments,
            ],
        ];
    }

    /**
     * @return array<int, string>
     */
    private function splitClinicalList(?string $plaintext): array
    {
        if ($plaintext === null || trim($plaintext) === '') {
            return [];
        }

        $items = preg_split('/[\r\n,;]+/', trim($plaintext)) ?: [];

        return array_values(array_filter(array_map('trim', $items), static fn (string $v) => $v !== ''));
    }
}
