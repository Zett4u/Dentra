<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Billing\Services\PaymentReceiptPayloadBuilder;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Clinical\Support\LedgerEditLogPresenter;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use App\Support\ClinicTimezone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ClinicalLedgerController extends Controller
{
    /**
     * Retrieve current visit treatment ledger rows and patient lifetime financial summary.
     */
    public function index(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch Isolation: Restrict to current branch unless org admin bypass
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $actor = $request->user();
        $actorRole = $tenantContext->getRole() ?: $actor?->role;
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $patientVisit->loadMissing('patient');

        $canReadClinical = $actor && (
            $isSoloPracticeAdmin
            || ($actor->isVerifiedDentist($tenantId) && ! ($branchContext->isOrgAdminBypass() ?? false))
            || $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext, $patientVisit->patient)
        );

        $canReadLedger = $actor && (
            $canReadClinical
            || $capabilityResolver->can($actor, 'clinical_records.read_limited', $tenantContext, $branchContext, $patientVisit->patient)
            || ($actorRole !== 'doctor' && $capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext, $patientVisit->patient))
        );
        if (! $canReadLedger) {
            abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Caller is not authorized to view clinical treatment ledger.');
        }

        // Single consolidated patient ledger fetch (PERF-06)
        $allActiveRows = VisitTreatmentLedger::where('patient_id', $patientVisit->patient_id)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer'])
            ->get();

        // Active rows for this visit
        $currentRows = $allActiveRows
            ->where('visit_id', $patientVisit->id)
            ->sortBy([
                ['sort_order', 'asc'],
                ['id', 'asc'],
            ])
            ->values();

        $sumRowMetrics = static function ($collection): array {
            $feeCents = 0;
            $discCents = 0;
            $netCents = 0;
            $paidCents = 0;
            $balCents = 0;

            foreach ($collection as $r) {
                $pCents = max(0, PatientFinancialSummaryService::toCents($r->paid_amount));
                if (strtolower(trim((string) ($r->status ?? ''))) === 'cancelled') {
                    $paidCents += $pCents;

                    continue;
                }
                $fCents = max(0, PatientFinancialSummaryService::toCents($r->fee));
                $dCents = min($fCents, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                $nCents = max(0, $fCents - $dCents);
                $bCents = max(0, $nCents - $pCents);

                $feeCents += $fCents;
                $discCents += $dCents;
                $netCents += $nCents;
                $paidCents += $pCents;
                $balCents += $bCents;
            }

            return [
                'fee' => PatientFinancialSummaryService::fromCents($feeCents),
                'discount' => PatientFinancialSummaryService::fromCents($discCents),
                'net' => PatientFinancialSummaryService::fromCents($netCents),
                'paid' => PatientFinancialSummaryService::fromCents($paidCents),
                'balance' => PatientFinancialSummaryService::fromCents($balCents),
            ];
        };

        // Calculate current visit totals
        $visitTotals = $sumRowMetrics($currentRows);
        $visitFee = $visitTotals['fee'];
        $visitDiscount = $visitTotals['discount'];
        $visitNet = $visitTotals['net'];
        $visitPaid = $visitTotals['paid'];
        $visitBalance = $visitTotals['balance'];

        // Patient lifetime ledger rows (excluding deleted and current visit)
        $patientHistoryRows = $allActiveRows
            ->where('visit_id', '!=', $patientVisit->id)
            ->sort(function (VisitTreatmentLedger $a, VisitTreatmentLedger $b): int {
                $dateCmp = strcmp(
                    (string) ($b->ledger_date?->format('Y-m-d') ?? ''),
                    (string) ($a->ledger_date?->format('Y-m-d') ?? '')
                );

                return $dateCmp !== 0 ? $dateCmp : ($b->id <=> $a->id);
            })
            ->values();

        // Patient lifetime running totals
        $lifetimeTotals = $sumRowMetrics($allActiveRows);
        $lifetimeFee = $lifetimeTotals['fee'];
        $lifetimeDiscount = $lifetimeTotals['discount'];
        $lifetimeNet = $lifetimeTotals['net'];
        $lifetimePaid = $lifetimeTotals['paid'];
        $runningBalance = $lifetimeTotals['balance'];

        $editLogs = LedgerEditLog::where('tenant_id', $tenantId)
            ->where('patient_id', $patientVisit->patient_id)
            ->with('editor')
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(static fn (LedgerEditLog $log) => LedgerEditLogPresenter::format($log, $canReadClinical))
            ->values()
            ->all();

        return response()->json([
            'success' => true,
            'visit_id' => $patientVisit->id,
            'rows' => $currentRows->map(fn ($r) => $this->transformRow($r, $canReadClinical)),
            'visit_totals' => [
                'fee' => round((float) $visitFee, 2),
                'discount' => round((float) $visitDiscount, 2),
                'net' => round((float) $visitNet, 2),
                'paid' => round((float) $visitPaid, 2),
                'balance' => round((float) $visitBalance, 2),
            ],
            'patient_history' => $patientHistoryRows->map(fn ($r) => $this->transformRow($r, $canReadClinical)),
            'patient_balance_summary' => [
                'lifetime_fee' => round((float) $lifetimeFee, 2),
                'lifetime_discount' => round((float) $lifetimeDiscount, 2),
                'lifetime_net' => round((float) $lifetimeNet, 2),
                'lifetime_paid' => round((float) $lifetimePaid, 2),
                'running_balance' => round((float) $runningBalance, 2),
            ],
            'edit_logs' => $editLogs,
        ]);
    }

    /**
     * Upsert treatment ledger rows for the encounter and update running balance.
     */
    public function save(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        // DEF-S4-01: Enforce operational write subscription restriction (e.g. Expired Clinic B)
        $this->assertClinicalWriteAllowed($tenantId);

        $actor = $request->user();
        if (! $actor) {
            abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Authentication required.');
        }

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch Isolation: Restrict to current branch unless org admin bypass
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        $patientVisit->loadMissing('patient');
        if ($patientVisit->patient && ($patientVisit->patient->isArchived() || $patientVisit->patient->isDeceased())) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot modify treatment ledger for an archived or deceased patient.');
        }

        $capabilityResolver = app(CapabilityResolver::class);

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();
        $hasBranchAccess = ! $tenantTracksBranches
            || ($branchContext->isOrgAdminBypass() ?? false)
            || (bool) $actor->getActiveBranchMembership($tenantId, $branchId);

        $canClinicalWrite = DentistProfile::canOperateClinicalWorkflow($tenantId, (int) $actor->id, $branchId, true)
            && $capabilityResolver->can($actor, 'clinical_records.write', $tenantContext, $branchContext, $patientVisit->patient);

        $canClinicalSign = $canClinicalWrite
            && ($actor->isVerifiedDentist($tenantId) && ! ($branchContext->isOrgAdminBypass() ?? false))
            && $capabilityResolver->can($actor, 'clinical_records.sign', $tenantContext, $branchContext, $patientVisit->patient);

        $canCollectPayment = $capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext);

        if (! $canClinicalWrite && ! $canCollectPayment) {
            abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Only a verified dentist or authorized All-in-One account may author treatment procedures.');
        }

        $validated = $request->validate([
            'edit_reason' => ['nullable', 'string', 'max:255'],
            'payment_method' => ['nullable', 'string', 'in:cash,card,credit_card,debit_card,gcash,maya,bank_transfer,check,other'],
            'idempotency_key' => ['nullable', 'string', 'max:120'],
            'rows' => ['present', 'array'],
            'rows.*.id' => ['nullable', 'integer'],
            'rows.*.ledger_date' => ['required', 'date_format:Y-m-d'],
            'rows.*.tooth_number' => ['nullable', 'string', 'max:30'],
            'rows.*.finding' => ['required', 'string', 'max:500'],
            'rows.*.remarks' => ['nullable', 'string', 'max:500'],
            'rows.*.status' => ['nullable', 'string', 'in:planned,in_progress,completed,locked,pending,partial,scheduled,cancelled'],
            'rows.*.fee' => ['required', 'numeric', 'min:0'],
            'rows.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.paid_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.doctor_id' => ['nullable', 'integer'],
            'rows.*.sort_order' => ['nullable', 'integer'],
            'rows.*.tdy' => ['nullable', 'boolean'],
        ]);

        $rowsData = $validated['rows'];
        $submittedDoctorIds = collect($rowsData)
            ->pluck('doctor_id')
            ->filter(fn ($id): bool => ! empty($id))
            ->map(fn ($id): int => (int) $id)
            ->unique()
            ->values();
        if ($submittedDoctorIds->isNotEmpty()) {
            $validDoctorCount = TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->whereIn('user_id', $submittedDoctorIds->all())
                ->count();
            if ($validDoctorCount !== $submittedDoctorIds->count()) {
                abort(422, 'INVALID_DOCTOR_REFERENCE: Selected practitioner does not belong to this clinic.');
            }
        }
        $rawEditReason = trim((string) ($validated['edit_reason'] ?? ''));
        $editReason = $rawEditReason !== '' ? $rawEditReason : 'Clinical workspace treatment ledger save';
        $rawMethod = strtolower(trim((string) ($validated['payment_method'] ?? 'cash')));
        $normalizedPaymentMethod = match ($rawMethod) {
            'card', 'credit_card', 'debit_card' => 'card',
            'gcash' => 'gcash',
            'bank_transfer' => 'bank_transfer',
            'maya', 'check', 'other' => 'other',
            default => 'cash',
        };

        // DB-01: Serialize all reads, lock checks, and diffed writes inside a transaction locking the parent visit
        $isPaymentOnlyAction = ! $canClinicalWrite && $canCollectPayment;
        $idempotencyKey = ! empty($validated['idempotency_key']) ? trim((string) $validated['idempotency_key']) : null;
        $receiptPayload = null;

        DB::transaction(function () use (
            $tenantId,
            $patientVisit,
            $actor,
            $rowsData,
            $rawEditReason,
            $editReason,
            $normalizedPaymentMethod,
            $idempotencyKey,
            $canClinicalWrite,
            $canClinicalSign,
            $isPaymentOnlyAction,
            &$receiptPayload
        ): void {
            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                $escapedKey = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $idempotencyKey);
                $dupTx = PaymentTransaction::where('tenant_id', $tenantId)
                    ->whereRaw("notes LIKE ? ESCAPE '!'", ["%[idempotency:{$escapedKey}]%"])
                    ->exists();
                if ($dupTx) {
                    abort(422, "Duplicate payment submission rejected for idempotency key '{$idempotencyKey}'.");
                }
            }
            /** @var PatientVisit $lockedVisit */
            $lockedVisit = PatientVisit::where('id', $patientVisit->id)
                ->where('tenant_id', $tenantId)
                ->lockForUpdate()
                ->firstOrFail();

            $isCompleted = $lockedVisit->status === 'completed';

            $existingRows = VisitTreatmentLedger::where('visit_id', $lockedVisit->id)
                ->where('tenant_id', $tenantId)
                ->where('is_deleted', false)
                ->orderBy('sort_order')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            $existingById = $existingRows->keyBy('id');

            $paymentDelta = 0.0;
            $rowPaymentIncrements = [];
            $anyMutationOccurred = false;

            // Staff Payment-Only Protection (Legacy V1 Parity)
            if ($isPaymentOnlyAction) {
                if (count($rowsData) !== $existingRows->count()) {
                    abort(403, 'UNAUTHORIZED_CLINICAL_MODIFICATION: Staff members are restricted to recording payment allocations and cannot add or remove clinical procedures.');
                }

                $seenIds = [];
                foreach ($rowsData as $submitted) {
                    $rowId = isset($submitted['id']) ? (int) $submitted['id'] : 0;
                    if ($rowId <= 0 || ! $existingById->has($rowId) || isset($seenIds[$rowId])) {
                        abort(403, 'UNAUTHORIZED_CLINICAL_MODIFICATION: Staff members cannot create new clinical procedures.');
                    }
                    $seenIds[$rowId] = true;

                    $existing = $existingById->get($rowId);
                    $existingDate = $existing->ledger_date?->format('Y-m-d') ?? '';
                    if (
                        trim((string) $existing->finding) !== trim((string) $submitted['finding']) ||
                        trim((string) ($existing->tooth_number ?? '')) !== trim((string) ($submitted['tooth_number'] ?? '')) ||
                        round((float) $existing->fee, 2) !== round((float) $submitted['fee'], 2) ||
                        round((float) ($existing->discount_amount ?? 0), 2) !== round((float) ($submitted['discount_amount'] ?? 0), 2) ||
                        $existingDate !== $submitted['ledger_date']
                    ) {
                        abort(403, 'UNAUTHORIZED_CLINICAL_MODIFICATION: Staff members are restricted to recording payment allocations and cannot modify clinical findings, tooth numbers, or treatment fees.');
                    }

                    $maxPayable = round(max(0.0, (float) $existing->fee - min((float) $existing->fee, (float) ($existing->discount_amount ?? 0))), 2);
                    $submittedPaid = round((float) ($submitted['paid_amount'] ?? 0), 2);
                    if ($submittedPaid > $maxPayable + 0.001) {
                        abort(422, 'OVERPAYMENT_NOT_ALLOWED: Paid amount cannot exceed net procedure fee.');
                    }
                }

                foreach ($rowsData as $item) {
                    $existing = $existingById->get((int) $item['id']);
                    $newPaid = round((float) ($item['paid_amount'] ?? 0), 2);
                    $oldPaid = round((float) $existing->paid_amount, 2);

                    if ($newPaid !== $oldPaid) {
                        $delta = round($newPaid - $oldPaid, 2);
                        $paymentDelta = round($paymentDelta + $delta, 2);
                        if ($delta > 0.001) {
                            $rowPaymentIncrements[(int) $existing->id] = $delta;
                        }
                        $existing->paid_amount = $newPaid;

                        // Keep row status aligned with financial settlement balance
                        $feeCents = max(0, PatientFinancialSummaryService::toCents($existing->fee));
                        $discCents = min($feeCents, max(0, PatientFinancialSummaryService::toCents($existing->discount_amount)));
                        $netCents = max(0, $feeCents - $discCents);
                        $paidCents = max(0, PatientFinancialSummaryService::toCents($newPaid));
                        $balCents = max(0, $netCents - $paidCents);
                        if ($netCents > 0 && $balCents === 0) {
                            $existing->status = ($existing->status === 'locked') ? 'locked' : 'completed';
                        } elseif ($balCents > 0 && $paidCents > 0) {
                            $existing->status = 'partial';
                        }

                        $existing->save();
                        $anyMutationOccurred = true;

                        LedgerEditLog::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'ledger_id' => $existing->id,
                            'visit_id' => $lockedVisit->id,
                            'patient_id' => $lockedVisit->patient_id,
                            'doctor_id' => $existing->doctor_id ?: $lockedVisit->doctor_id,
                            'field_changed' => 'paid_amount',
                            'old_value' => (string) $oldPaid,
                            'new_value' => (string) $newPaid,
                            'edit_reason' => $editReason,
                            'edited_by_user_id' => $actor->id,
                        ]);
                    }
                }
            } else {
                // Prevent overpayment exceeding net procedure fee (fee - clamped discount)
                foreach ($rowsData as $submitted) {
                    $rowFee = round((float) ($submitted['fee'] ?? 0), 2);
                    $rowDisc = min($rowFee, max(0.0, round((float) ($submitted['discount_amount'] ?? 0), 2)));
                    $rowNet = round(max(0.0, $rowFee - $rowDisc), 2);
                    $rowPaid = round((float) ($submitted['paid_amount'] ?? 0), 2);
                    $priorRow = ! empty($submitted['id']) ? $existingById->get((int) $submitted['id']) : null;
                    $priorPaid = $priorRow ? round((float) $priorRow->paid_amount, 2) : 0.0;
                    $isAmendedHistoricalPayment = $priorRow
                        && in_array($priorRow->status, ['completed', 'locked'], true)
                        && $rawEditReason !== ''
                        && $rowPaid <= $priorPaid
                        && $rowPaid <= $rowFee;

                    if (! $isAmendedHistoricalPayment && $rowPaid > $rowNet + 0.001) {
                        abort(422, 'OVERPAYMENT_NOT_ALLOWED: Paid amount cannot exceed net procedure fee.');
                    }
                }

                // Lock enforcement on completed/locked rows (both modifications AND deletions/omissions)
                $submittedById = collect($rowsData)
                    ->filter(static fn (array $r) => ! empty($r['id']))
                    ->keyBy(static fn (array $r) => (int) $r['id']);

                foreach ($existingRows as $oldRow) {
                    if (in_array($oldRow->status, ['completed', 'locked'], true)) {
                        $matchingSubmitted = $submittedById->get((int) $oldRow->id);

                        if (! $matchingSubmitted) {
                            if ($rawEditReason === '') {
                                abort(422, 'COMPLETED_ROW_LOCKED: Completed clinical procedures are locked and cannot be deleted without an explicit amendment reason.');
                            }

                            continue;
                        }

                        $submittedStatus = (string) ($matchingSubmitted['status'] ?? $oldRow->status);
                        $clinicalChanged = trim((string) $oldRow->finding) !== trim((string) $matchingSubmitted['finding'])
                            || round((float) $oldRow->fee, 2) !== round((float) $matchingSubmitted['fee'], 2)
                            || round((float) ($oldRow->discount_amount ?? 0), 2) !== round((float) ($matchingSubmitted['discount_amount'] ?? 0), 2)
                            || trim((string) ($oldRow->tooth_number ?? '')) !== trim((string) ($matchingSubmitted['tooth_number'] ?? ''))
                            || $submittedStatus !== (string) $oldRow->status;

                        if ($clinicalChanged && ! $isCompleted && $rawEditReason === '') {
                            abort(422, 'COMPLETED_ROW_LOCKED: Completed clinical procedures are locked. An explicit amendment reason is required to alter finalized treatments.');
                        }
                    }
                }

                // If visit is already completed, require an explicit edit reason
                if ($isCompleted && $canClinicalWrite && $rawEditReason === '') {
                    abort(422, 'AMENDMENT_REASON_REQUIRED: Modifying treatment rows for a finalized encounter requires an audit reason.');
                }

                // Diff existing rows cleanly in-place (prevents ID churn on unchanged rows and avoids log spam)
                $retainedIds = [];

                foreach ($rowsData as $index => $item) {
                    $fee = round((float) $item['fee'], 2);
                    $discount = min($fee, max(0.0, round((float) ($item['discount_amount'] ?? 0), 2)));
                    $paid = round((float) ($item['paid_amount'] ?? 0), 2);
                    $docId = ! empty($item['doctor_id']) ? (int) $item['doctor_id'] : ($lockedVisit->doctor_id ?: $actor->id);
                    $toothNumber = ! empty($item['tooth_number']) ? trim((string) $item['tooth_number']) : null;
                    $finding = trim((string) $item['finding']);
                    $remarks = isset($item['remarks']) && trim((string) $item['remarks']) !== '' ? trim((string) $item['remarks']) : null;
                    $status = $item['status'] ?? ($isCompleted ? 'locked' : 'in_progress');
                    $feeCents = max(0, PatientFinancialSummaryService::toCents($fee));
                    $discCents = min($feeCents, max(0, PatientFinancialSummaryService::toCents($discount)));
                    $netCents = max(0, $feeCents - $discCents);
                    $paidCents = max(0, PatientFinancialSummaryService::toCents($paid));
                    $balCents = max(0, $netCents - $paidCents);
                    if ($status !== 'cancelled' && $paidCents > 0) {
                        if ($netCents > 0 && $balCents === 0) {
                            $status = ($status === 'locked') ? 'locked' : 'completed';
                        } elseif ($balCents > 0) {
                            $status = 'partial';
                        }
                    }
                    $tdy = (bool) ($item['tdy'] ?? false);
                    $sortOrder = isset($item['sort_order']) ? (int) $item['sort_order'] : $index;
                    $ledgerDate = (string) $item['ledger_date'];

                    $submittedId = ! empty($item['id']) ? (int) $item['id'] : null;
                    $priorRow = ($submittedId !== null && ! in_array($submittedId, $retainedIds, true))
                        ? $existingById->get($submittedId)
                        : null;

                    if ($priorRow !== null) {
                        $retainedIds[] = (int) $priorRow->id;
                        $existingDate = $priorRow->ledger_date?->format('Y-m-d') ?? '';
                        $hasChanged = $existingDate !== $ledgerDate
                            || trim((string) ($priorRow->tooth_number ?? '')) !== (string) ($toothNumber ?? '')
                            || trim((string) $priorRow->finding) !== $finding
                            || trim((string) ($priorRow->remarks ?? '')) !== (string) ($remarks ?? '')
                            || round((float) $priorRow->fee, 2) !== $fee
                            || round((float) ($priorRow->discount_amount ?? 0), 2) !== $discount
                            || round((float) ($priorRow->paid_amount ?? 0), 2) !== $paid
                            || (string) ($priorRow->status ?? 'in_progress') !== (string) $status
                            || (bool) ($priorRow->tdy ?? false) !== $tdy
                            || (int) ($priorRow->sort_order ?? 0) !== $sortOrder
                            || (int) $priorRow->doctor_id !== $docId;

                        if (! $hasChanged) {
                            continue;
                        }

                        $oldPaid = round((float) $priorRow->paid_amount, 2);
                        $delta = round($paid - $oldPaid, 2);
                        $paymentDelta = round($paymentDelta + $delta, 2);
                        if ($delta > 0.001) {
                            $rowPaymentIncrements[(int) $priorRow->id] = $delta;
                        }

                        $oldSnapshot = [
                            'finding' => $priorRow->finding,
                            'tooth_number' => $priorRow->tooth_number,
                            'fee' => (float) $priorRow->fee,
                            'discount_amount' => (float) $priorRow->discount_amount,
                            'paid_amount' => (float) $priorRow->paid_amount,
                            'status' => $priorRow->status,
                            'remarks' => $priorRow->remarks,
                            'ledger_date' => $existingDate,
                        ];

                        $priorRow->fill([
                            'doctor_id' => $docId,
                            'ledger_date' => $ledgerDate,
                            'tooth_number' => $toothNumber,
                            'finding' => $finding,
                            'remarks' => $remarks,
                            'fee' => $fee,
                            'discount_amount' => $discount,
                            'paid_amount' => $paid,
                            'status' => $status,
                            'tdy' => $tdy,
                            'signed_by_user_id' => $canClinicalSign ? $actor->id : $priorRow->signed_by_user_id,
                            'sort_order' => $sortOrder,
                        ]);
                        $priorRow->save();

                        $anyMutationOccurred = true;
                        LedgerEditLog::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'ledger_id' => $priorRow->id,
                            'visit_id' => $lockedVisit->id,
                            'patient_id' => $lockedVisit->patient_id,
                            'doctor_id' => $docId,
                            'field_changed' => $isCompleted ? 'ledger_rows_upsert' : 'procedure_updated',
                            'old_value' => json_encode($oldSnapshot),
                            'new_value' => json_encode($item),
                            'edit_reason' => $editReason,
                            'edited_by_user_id' => $actor->id,
                        ]);
                    } else {
                        $paymentDelta = round($paymentDelta + $paid, 2);
                        $newRow = VisitTreatmentLedger::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'patient_id' => $lockedVisit->patient_id,
                            'doctor_id' => $docId,
                            'visit_id' => $lockedVisit->id,
                            'ledger_date' => $ledgerDate,
                            'tooth_number' => $toothNumber,
                            'finding' => $finding,
                            'remarks' => $remarks,
                            'fee' => $fee,
                            'discount_amount' => $discount,
                            'paid_amount' => $paid,
                            'status' => $status,
                            'tdy' => $tdy,
                            'signed_by_user_id' => $canClinicalSign ? $actor->id : null,
                            'sort_order' => $sortOrder,
                            'is_deleted' => false,
                        ]);

                        if ($paid > 0.001) {
                            $rowPaymentIncrements[(int) $newRow->id] = $paid;
                        }

                        $anyMutationOccurred = true;
                        LedgerEditLog::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'ledger_id' => $newRow->id,
                            'visit_id' => $lockedVisit->id,
                            'patient_id' => $lockedVisit->patient_id,
                            'doctor_id' => $docId,
                            'field_changed' => $isCompleted ? 'ledger_rows_upsert' : 'procedure_added',
                            'old_value' => null,
                            'new_value' => json_encode($item),
                            'edit_reason' => $editReason,
                            'edited_by_user_id' => $actor->id,
                        ]);
                    }
                }

                // Soft-delete only rows actually removed from the submitted payload
                foreach ($existingRows as $oldRow) {
                    if (in_array((int) $oldRow->id, $retainedIds, true)) {
                        continue;
                    }

                    $paymentDelta = round($paymentDelta - round((float) $oldRow->paid_amount, 2), 2);
                    $oldRow->is_deleted = true;
                    $oldRow->deleted_at = now();
                    $oldRow->deleted_by_user_id = $actor->id;
                    $oldRow->save();

                    $anyMutationOccurred = true;
                    LedgerEditLog::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $lockedVisit->branch_id,
                        'ledger_id' => $oldRow->id,
                        'visit_id' => $lockedVisit->id,
                        'patient_id' => $lockedVisit->patient_id,
                        'doctor_id' => $oldRow->doctor_id ?: ($lockedVisit->doctor_id ?: $actor->id),
                        'field_changed' => 'procedure_deleted',
                        'old_value' => json_encode([
                            'finding' => $oldRow->finding,
                            'tooth_number' => $oldRow->tooth_number,
                            'fee' => (float) $oldRow->fee,
                            'discount_amount' => (float) $oldRow->discount_amount,
                            'paid_amount' => (float) $oldRow->paid_amount,
                        ]),
                        'new_value' => null,
                        'edit_reason' => $editReason,
                        'edited_by_user_id' => $actor->id,
                    ]);
                }

                // If completed visit and rows actually mutated, log replacement audit summary
                if ($isCompleted && $anyMutationOccurred && $existingRows->isNotEmpty()) {
                    LedgerEditLog::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $lockedVisit->branch_id,
                        'ledger_id' => null,
                        'visit_id' => $lockedVisit->id,
                        'patient_id' => $lockedVisit->patient_id,
                        'doctor_id' => $lockedVisit->doctor_id ?: $actor->id,
                        'field_changed' => 'rows_replaced',
                        'old_value' => json_encode($existingRows->toArray()),
                        'new_value' => json_encode($rowsData),
                        'edit_reason' => $editReason,
                        'edited_by_user_id' => $actor->id,
                    ]);
                }
            }

            if ($anyMutationOccurred || abs($paymentDelta) > 0.001) {
                $freshVisitRows = VisitTreatmentLedger::where('visit_id', $lockedVisit->id)
                    ->where('tenant_id', $tenantId)
                    ->where('is_deleted', false)
                    ->orderBy('sort_order')
                    ->orderBy('id')
                    ->get();

                $visitSubtotalCents = 0;
                $visitDiscountCents = 0;
                $visitNetCents = 0;
                $visitPaidCents = 0;

                foreach ($freshVisitRows as $r) {
                    $pCents = max(0, PatientFinancialSummaryService::toCents($r->paid_amount));
                    if (strtolower(trim((string) ($r->status ?? ''))) === 'cancelled') {
                        $visitPaidCents += $pCents;

                        continue;
                    }
                    $fCents = max(0, PatientFinancialSummaryService::toCents($r->fee));
                    $dCents = min($fCents, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                    $nCents = max(0, $fCents - $dCents);

                    $visitSubtotalCents += $fCents;
                    $visitDiscountCents += $dCents;
                    $visitNetCents += $nCents;
                    $visitPaidCents += $pCents;
                }

                $visitSubtotal = PatientFinancialSummaryService::fromCents($visitSubtotalCents);
                $visitDiscount = PatientFinancialSummaryService::fromCents($visitDiscountCents);
                $visitNet = PatientFinancialSummaryService::fromCents($visitNetCents);
                $visitPaid = PatientFinancialSummaryService::fromCents($visitPaidCents);

                $clinicalInvoice = Invoice::where('tenant_id', $tenantId)
                    ->where('visit_id', $lockedVisit->id)
                    ->whereNotIn('invoice_status', ['void', 'voided'])
                    ->whereHas('items', fn ($q) => $q->where('source_type', 'service'))
                    ->orderByDesc('id')
                    ->lockForUpdate()
                    ->first();

                if ($clinicalInvoice) {
                    $pkgItemsTotal = round((float) InvoiceItem::where('tenant_id', $tenantId)
                        ->where('invoice_id', $clinicalInvoice->id)
                        ->where('source_type', 'package')
                        ->sum('line_total'), 2);

                    if (! $isPaymentOnlyAction) {
                        InvoiceItem::where('tenant_id', $tenantId)
                            ->where('invoice_id', $clinicalInvoice->id)
                            ->where('source_type', 'service')
                            ->delete();

                        foreach ($freshVisitRows as $r) {
                            if (strtolower(trim((string) ($r->status ?? ''))) === 'cancelled') {
                                continue;
                            }
                            $f = max(0, PatientFinancialSummaryService::toCents($r->fee));
                            $d = min($f, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                            $lineTotal = PatientFinancialSummaryService::fromCents(max(0, $f - $d));

                            InvoiceItem::create([
                                'tenant_id' => $tenantId,
                                'invoice_id' => $clinicalInvoice->id,
                                'source_type' => 'service',
                                'source_id' => $r->id,
                                'service_name_snapshot' => $r->finding ?: 'General Dental Procedure',
                                'tooth_number_snapshot' => $r->tooth_number,
                                'unit_price_snapshot' => PatientFinancialSummaryService::fromCents($f),
                                'quantity' => 1,
                                'discount_amount' => PatientFinancialSummaryService::fromCents($d),
                                'line_total' => $lineTotal,
                            ]);
                        }
                    }

                    $newInvoiceSubtotal = round($visitSubtotal + $pkgItemsTotal, 2);
                    $newInvoiceTotal = max(0.0, round($visitNet + $pkgItemsTotal, 2));
                    $prevInvoicePaid = round((float) $clinicalInvoice->amount_paid, 2);
                    $prevPaymentStatus = $clinicalInvoice->payment_status ?: 'unpaid';
                    $rawUpdatedPaid = max(0.0, round($prevInvoicePaid + $paymentDelta, 2));
                    $newInvoicePaid = $paymentDelta > 0.001
                        ? min($newInvoiceTotal, $rawUpdatedPaid)
                        : $rawUpdatedPaid;
                    $newInvoiceBalance = max(0.0, round($newInvoiceTotal - $newInvoicePaid, 2));

                    if ($newInvoicePaid <= 0.001) {
                        $newPaymentStatus = 'unpaid';
                    } elseif ($newInvoicePaid > $newInvoiceTotal + 0.001) {
                        $newPaymentStatus = 'credit';
                    } elseif ($newInvoiceTotal > 0.001 && $newInvoicePaid >= $newInvoiceTotal - 0.001) {
                        $newPaymentStatus = 'paid';
                    } else {
                        $newPaymentStatus = 'partial';
                    }

                    $clinicalInvoice->update([
                        'subtotal' => $newInvoiceSubtotal,
                        'discount_amount' => $visitDiscount,
                        'total_amount' => $newInvoiceTotal,
                        'amount_paid' => $newInvoicePaid,
                        'balance_due' => $newInvoiceBalance,
                        'payment_status' => $newPaymentStatus,
                    ]);

                    $createdReceiptTx = null;
                    $appliedDelta = round($newInvoicePaid - $prevInvoicePaid, 2);
                    $idemSuffix = $idempotencyKey ? " [idempotency:{$idempotencyKey}]" : '';
                    if ($appliedDelta > 0.001) {
                        $paymentNumber = app(TenantSequenceService::class)->nextNumber($tenantId, 'payment');
                        $createdReceiptTx = PaymentTransaction::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'invoice_id' => $clinicalInvoice->id,
                            'payment_number' => $paymentNumber,
                            'action' => 'payment',
                            'amount' => $appliedDelta,
                            'payment_method' => $normalizedPaymentMethod,
                            'reference_number' => null,
                            'previous_payment_status' => $prevPaymentStatus,
                            'new_payment_status' => $newPaymentStatus,
                            'recorded_by_user_id' => $actor->id,
                            'reason' => $editReason,
                            'notes' => 'Recorded via Digital Index Card row payment'.$idemSuffix,
                            'recorded_at' => now(),
                        ]);
                    } elseif ($appliedDelta < -0.001) {
                        $refundNumber = app(TenantSequenceService::class)->nextNumber($tenantId, 'payment');
                        PaymentTransaction::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $lockedVisit->branch_id,
                            'invoice_id' => $clinicalInvoice->id,
                            'payment_number' => $refundNumber,
                            'action' => 'refund',
                            'amount' => abs($appliedDelta),
                            'payment_method' => $normalizedPaymentMethod,
                            'reference_number' => null,
                            'previous_payment_status' => $prevPaymentStatus,
                            'new_payment_status' => $newPaymentStatus,
                            'recorded_by_user_id' => $actor->id,
                            'reason' => $editReason,
                            'notes' => 'Audited ledger payment adjustment / reversal'.$idemSuffix,
                            'recorded_at' => now(),
                        ]);
                    }
                } elseif ($paymentDelta > 0.001 && ($visitNet > 0.001 || $visitPaid > 0.001)) {
                    // Ensure every ledger payment creates an official Invoice & PaymentTransaction
                    $clinicalInvoice = app(CreateInvoiceFromVisitAction::class)->execute($lockedVisit, $actor, [
                        'payment_method' => $normalizedPaymentMethod,
                        'idempotency_key' => $idempotencyKey,
                    ]);
                    $createdReceiptTx = PaymentTransaction::where('tenant_id', $tenantId)
                        ->where('invoice_id', $clinicalInvoice->id)
                        ->where('action', 'payment')
                        ->orderByDesc('id')
                        ->first();
                }

                if ($paymentDelta > 0.001 && $clinicalInvoice) {
                    $paidRows = $freshVisitRows
                        ->filter(fn ($r) => isset($rowPaymentIncrements[(int) $r->id]) && $rowPaymentIncrements[(int) $r->id] > 0.001)
                        ->values();
                    if ($paidRows->isEmpty()) {
                        $paidRows = $freshVisitRows
                            ->filter(fn ($r) => strtolower(trim((string) ($r->status ?? ''))) !== 'cancelled' && (float) $r->paid_amount > 0.001)
                            ->values();
                    }

                    $serviceAllocations = [];
                    foreach ($paidRows as $r) {
                        $rFee = round((float) $r->fee, 2);
                        $rDisc = min($rFee, max(0.0, round((float) ($r->discount_amount ?? 0), 2)));
                        $rNet = max(0.0, round($rFee - $rDisc, 2));
                        $rPaid = round((float) $r->paid_amount, 2);
                        $rBal = max(0.0, round($rNet - $rPaid, 2));
                        $deltaPaid = round((float) ($rowPaymentIncrements[(int) $r->id] ?? $rPaid), 2);
                        $serviceAllocations[] = [
                            'invoice_id' => (int) $clinicalInvoice->id,
                            'invoice_number' => $clinicalInvoice->invoice_number,
                            'tooth_number' => $r->tooth_number,
                            'procedure_name' => $r->finding,
                            'base_fee' => $rFee,
                            'discount_amount' => $rDisc,
                            'net_fee' => $rNet,
                            'previously_paid' => round(max(0.0, $rPaid - $deltaPaid), 2),
                            'paid_amount' => $deltaPaid,
                            'remaining_balance' => $rBal,
                        ];
                    }

                    $lockedVisit->loadMissing(['patient', 'treatingDoctor', 'branch']);
                    $visitPatient = $lockedVisit->patient;
                    $visitDoctor = $lockedVisit->treatingDoctor;
                    $allocTotalBilled = round(array_sum(array_column($serviceAllocations, 'net_fee')), 2);
                    $allocRemaining = round(array_sum(array_column($serviceAllocations, 'remaining_balance')), 2);
                    $receiptPaymentStatus = $allocRemaining <= 0.001 ? 'PAID IN FULL' : 'PARTIALLY PAID';

                    $receiptPayload = app(PaymentReceiptPayloadBuilder::class)->build(
                        $serviceAllocations,
                        [],
                        [
                            'receipt_number' => $createdReceiptTx?->payment_number ?? $clinicalInvoice->invoice_number,
                            'payment_number' => $createdReceiptTx?->payment_number,
                            'invoice_id' => (int) $clinicalInvoice->id,
                            'visit_id' => (int) $lockedVisit->id,
                            'receipt_date' => ClinicTimezone::now(ClinicTimezone::resolve($lockedVisit->branch, $tenantId)),
                            'patient_id' => $lockedVisit->patient_id,
                            'patient_name' => $visitPatient ? "{$visitPatient->first_name} {$visitPatient->last_name}" : 'Patient',
                            'patient_email' => $visitPatient?->email,
                            'doctor_name' => $visitDoctor?->name ?? 'Attending Dentist',
                            'payment_method' => $normalizedPaymentMethod,
                            'total_billed' => $allocTotalBilled,
                            'remaining_service_balance' => $allocRemaining,
                            'remaining_package_balance' => 0.0,
                            'balance_due' => $allocRemaining,
                            'payment_status' => $receiptPaymentStatus,
                        ]
                    );
                }

                $lockedVisit->update([
                    'total_billed' => $visitNet,
                    'total_paid' => $visitPaid,
                    'balance_due' => max(0.0, round($visitNet - $visitPaid, 2)),
                ]);
            }
        });

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: $isPaymentOnlyAction ? 'clinical_ledger.payment_recorded' : 'clinical_ledger.procedure_saved',
            tenantId: $tenantId,
            resourceType: 'patient_visit',
            resourceId: $patientVisit->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'row_count' => count($rowsData),
            ]
        );

        // Return refreshed data
        $response = $this->index($request, $patientVisit->id);
        if ($receiptPayload !== null) {
            $payload = $response->getData(true);
            $payload['receipt'] = $receiptPayload;
            $payload['show_receipt'] = true;

            return response()->json($payload);
        }

        return $response;
    }

    private function transformRow(VisitTreatmentLedger $row, bool $canReadClinical = true): array
    {
        $fee = round((float) $row->fee, 2);
        $discount = min($fee, max(0.0, round((float) $row->discount_amount, 2)));
        $net = max(0, $fee - $discount);
        $paid = (float) $row->paid_amount;
        $balance = max(0, $net - $paid);

        return [
            'id' => $row->id,
            'visit_id' => $row->visit_id,
            'ledger_date' => $row->ledger_date?->format('Y-m-d') ?: date('Y-m-d'),
            'tooth_number' => $canReadClinical ? $row->tooth_number : null,
            'finding' => $canReadClinical ? $row->finding : '[REDACTED_CLINICAL_PHI]',
            'fee' => round($fee, 2),
            'discount_amount' => round($discount, 2),
            'net_fee' => round($net, 2),
            'paid_amount' => round($paid, 2),
            'balance' => round($balance, 2),
            'doctor_id' => $row->doctor_id,
            'doctor_name' => $row->doctor?->name,
            'signed_by_user_id' => $row->signed_by_user_id,
            'signed_by_name' => $row->signer?->name,
            'sort_order' => $row->sort_order,
            'status' => $row->status ?? 'in_progress',
            'tdy' => (bool) ($row->tdy ?? false),
            'previous_balance' => round((float) ($row->previous_balance ?? 0), 2),
            'remarks' => $canReadClinical ? $row->remarks : null,
            'created_at' => $row->created_at?->toIso8601String(),
        ];
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, true);
    }
}
