<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Clinical\Support\LedgerEditLogPresenter;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\BranchMembership;
use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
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

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'solo_practice';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $canReadLedger = $actor && (
            $isSoloPracticeAdmin
            || $actor->isVerifiedDentist($tenantId)
            || $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)
            || $capabilityResolver->can($actor, 'clinical_records.read_limited', $tenantContext, $branchContext)
            || ($actorRole !== 'doctor' && $capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext))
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

        // Calculate current visit totals
        $visitFee = $currentRows->sum('fee');
        $visitDiscount = $currentRows->sum('discount_amount');
        $visitNet = max(0, $visitFee - $visitDiscount);
        $visitPaid = $currentRows->sum('paid_amount');
        $visitBalance = max(0, $visitNet - $visitPaid);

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
        $lifetimeFee = $allActiveRows->sum('fee');
        $lifetimeDiscount = $allActiveRows->sum('discount_amount');
        $lifetimeNet = max(0, $lifetimeFee - $lifetimeDiscount);
        $lifetimePaid = $allActiveRows->sum('paid_amount');
        $runningBalance = max(0, $lifetimeNet - $lifetimePaid);

        $editLogs = LedgerEditLog::where('tenant_id', $tenantId)
            ->where('patient_id', $patientVisit->patient_id)
            ->with('editor')
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(static fn (LedgerEditLog $log) => LedgerEditLogPresenter::format($log))
            ->values()
            ->all();

        return response()->json([
            'success' => true,
            'visit_id' => $patientVisit->id,
            'rows' => $currentRows->map(fn ($r) => $this->transformRow($r)),
            'visit_totals' => [
                'fee' => round((float) $visitFee, 2),
                'discount' => round((float) $visitDiscount, 2),
                'net' => round((float) $visitNet, 2),
                'paid' => round((float) $visitPaid, 2),
                'balance' => round((float) $visitBalance, 2),
            ],
            'patient_history' => $patientHistoryRows->map(fn ($r) => $this->transformRow($r)),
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

        // Strict Verified Dentist Authority for clinical authoring vs Reception/Admin payment collection
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'solo_practice';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();
        $hasBranchAccess = ! $tenantTracksBranches
            || ($branchContext->isOrgAdminBypass() ?? false)
            || (bool) $actor->getActiveBranchMembership($tenantId, $branchId);

        $canClinicalWrite = ($isSoloPracticeAdmin || $actor->isVerifiedDentist($tenantId)) && $hasBranchAccess;

        $canCollectPayment = $capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext);

        if (! $canClinicalWrite && ! $canCollectPayment) {
            abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Only a verified dentist may author treatment procedures.');
        }

        $validated = $request->validate([
            'edit_reason' => ['nullable', 'string', 'max:255'],
            'rows' => ['present', 'array'],
            'rows.*.id' => ['nullable', 'integer'],
            'rows.*.ledger_date' => ['required', 'date_format:Y-m-d'],
            'rows.*.tooth_number' => ['nullable', 'string', 'max:30'],
            'rows.*.finding' => ['required', 'string', 'max:500'],
            'rows.*.remarks' => ['nullable', 'string', 'max:500'],
            'rows.*.status' => ['nullable', 'string', 'in:planned,in_progress,completed,locked,pending,partial,scheduled'],
            'rows.*.fee' => ['required', 'numeric', 'min:0'],
            'rows.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.paid_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.doctor_id' => ['nullable', 'integer'],
            'rows.*.sort_order' => ['nullable', 'integer'],
            'rows.*.tdy' => ['nullable', 'boolean'],
        ]);

        $rowsData = $validated['rows'];
        $rawEditReason = trim((string) ($validated['edit_reason'] ?? ''));
        $editReason = $rawEditReason !== '' ? $rawEditReason : 'Clinical workspace treatment ledger save';

        // DB-01: Serialize all reads, lock checks, and diffed writes inside a transaction locking the parent visit
        $isPaymentOnlyAction = ! $canClinicalWrite && $canCollectPayment;

        DB::transaction(function () use (
            $tenantId,
            $patientVisit,
            $actor,
            $rowsData,
            $rawEditReason,
            $editReason,
            $canClinicalWrite,
            $canCollectPayment,
            $isPaymentOnlyAction
        ): void {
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

                    $maxPayable = round(max(0.0, (float) $existing->fee - (float) ($existing->discount_amount ?? 0)), 2);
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
                        $existing->paid_amount = $newPaid;
                        $existing->save();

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

                return;
            }

            // Prevent overpayment exceeding net procedure fee (fee - discount)
            foreach ($rowsData as $submitted) {
                $rowFee = round((float) ($submitted['fee'] ?? 0), 2);
                $rowDisc = round((float) ($submitted['discount_amount'] ?? 0), 2);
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

                    $clinicalChanged = trim((string) $oldRow->finding) !== trim((string) $matchingSubmitted['finding'])
                        || round((float) $oldRow->fee, 2) !== round((float) $matchingSubmitted['fee'], 2)
                        || round((float) ($oldRow->discount_amount ?? 0), 2) !== round((float) ($matchingSubmitted['discount_amount'] ?? 0), 2)
                        || trim((string) ($oldRow->tooth_number ?? '')) !== trim((string) ($matchingSubmitted['tooth_number'] ?? ''));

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
            $anyMutationOccurred = false;

            foreach ($rowsData as $index => $item) {
                $fee = round((float) $item['fee'], 2);
                $discount = round((float) ($item['discount_amount'] ?? 0), 2);
                $paid = round((float) ($item['paid_amount'] ?? 0), 2);
                $docId = ! empty($item['doctor_id']) ? (int) $item['doctor_id'] : ($lockedVisit->doctor_id ?: $actor->id);
                $toothNumber = ! empty($item['tooth_number']) ? trim((string) $item['tooth_number']) : null;
                $finding = trim((string) $item['finding']);
                $remarks = isset($item['remarks']) && trim((string) $item['remarks']) !== '' ? trim((string) $item['remarks']) : null;
                $status = $item['status'] ?? ($isCompleted ? 'locked' : 'in_progress');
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
                        'signed_by_user_id' => $actor->id,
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
                        'signed_by_user_id' => $actor->id,
                        'sort_order' => $sortOrder,
                        'is_deleted' => false,
                    ]);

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
        return $this->index($request, $patientVisit->id);
    }

    private function transformRow(VisitTreatmentLedger $row): array
    {
        $fee = (float) $row->fee;
        $discount = (float) $row->discount_amount;
        $net = max(0, $fee - $discount);
        $paid = (float) $row->paid_amount;
        $balance = max(0, $net - $paid);

        return [
            'id' => $row->id,
            'visit_id' => $row->visit_id,
            'ledger_date' => $row->ledger_date?->format('Y-m-d') ?: date('Y-m-d'),
            'tooth_number' => $row->tooth_number,
            'finding' => $row->finding,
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
            'remarks' => $row->remarks,
            'created_at' => $row->created_at?->toIso8601String(),
        ];
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, true);
    }
}
