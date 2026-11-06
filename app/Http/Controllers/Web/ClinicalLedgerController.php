<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
use App\Models\VisitTreatmentLedger;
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
        $tenantId = (int) TenantContext::current()->getTenantId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Active rows for this visit
        $currentRows = VisitTreatmentLedger::where('visit_id', $patientVisit->id)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->orderBy('sort_order')
            ->orderBy('id')
            ->with(['doctor', 'signer'])
            ->get();

        // Calculate current visit totals
        $visitFee = $currentRows->sum('fee');
        $visitDiscount = $currentRows->sum('discount_amount');
        $visitNet = max(0, $visitFee - $visitDiscount);
        $visitPaid = $currentRows->sum('paid_amount');
        $visitBalance = max(0, $visitNet - $visitPaid);

        // Patient lifetime ledger rows (excluding deleted)
        $patientHistoryRows = VisitTreatmentLedger::where('patient_id', $patientVisit->patient_id)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->where('visit_id', '!=', $patientVisit->id)
            ->orderBy('ledger_date', 'desc')
            ->orderBy('id', 'desc')
            ->with(['doctor', 'signer'])
            ->get();

        // Patient lifetime running totals
        $allActiveRows = VisitTreatmentLedger::where('patient_id', $patientVisit->patient_id)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->get();

        $lifetimeFee = $allActiveRows->sum('fee');
        $lifetimeDiscount = $allActiveRows->sum('discount_amount');
        $lifetimeNet = max(0, $lifetimeFee - $lifetimeDiscount);
        $lifetimePaid = $allActiveRows->sum('paid_amount');
        $runningBalance = max(0, $lifetimeNet - $lifetimePaid);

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
        ]);
    }

    /**
     * Upsert treatment ledger rows for the encounter and update running balance.
     */
    public function save(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        $validated = $request->validate([
            'edit_reason' => ['nullable', 'string', 'max:255'],
            'rows' => ['present', 'array'],
            'rows.*.ledger_date' => ['required', 'date_format:Y-m-d'],
            'rows.*.tooth_number' => ['nullable', 'string', 'max:30'],
            'rows.*.finding' => ['required', 'string', 'max:500'],
            'rows.*.remarks' => ['nullable', 'string', 'max:500'],
            'rows.*.status' => ['nullable', 'string', 'in:planned,in_progress,completed,locked'],
            'rows.*.fee' => ['required', 'numeric', 'min:0'],
            'rows.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.paid_amount' => ['nullable', 'numeric', 'min:0'],
            'rows.*.doctor_id' => ['nullable', 'integer'],
            'rows.*.sort_order' => ['nullable', 'integer'],
        ]);

        $rowsData = $validated['rows'];
        $editReason = $validated['edit_reason'] ?? 'Clinical workspace treatment ledger save';
        $isCompleted = $patientVisit->status === 'completed';

        DB::transaction(function () use ($tenantId, $patientVisit, $actor, $rowsData, $isCompleted, $editReason) {
            // If visit is already completed, capture existing active rows for audit logging
            $existingRows = [];
            if ($isCompleted) {
                $existingRows = VisitTreatmentLedger::where('visit_id', $patientVisit->id)
                    ->where('tenant_id', $tenantId)
                    ->where('is_deleted', false)
                    ->get();
            }

            // Soft-delete current active rows for this visit
            VisitTreatmentLedger::where('visit_id', $patientVisit->id)
                ->where('tenant_id', $tenantId)
                ->where('is_deleted', false)
                ->update([
                    'is_deleted' => true,
                    'deleted_at' => now(),
                    'deleted_by_user_id' => $actor->id,
                ]);

            // Insert new rows
            foreach ($rowsData as $index => $item) {
                $fee = round((float) $item['fee'], 2);
                $discount = round((float) ($item['discount_amount'] ?? 0), 2);
                $paid = round((float) ($item['paid_amount'] ?? 0), 2);
                $docId = ! empty($item['doctor_id']) ? (int) $item['doctor_id'] : ($patientVisit->doctor_id ?: $actor->id);

                $newRow = VisitTreatmentLedger::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $patientVisit->branch_id,
                    'patient_id' => $patientVisit->patient_id,
                    'doctor_id' => $docId,
                    'visit_id' => $patientVisit->id,
                    'ledger_date' => $item['ledger_date'],
                    'tooth_number' => ! empty($item['tooth_number']) ? trim($item['tooth_number']) : null,
                    'finding' => trim($item['finding']),
                    'remarks' => ! empty($item['remarks']) ? trim((string) $item['remarks']) : null,
                    'fee' => $fee,
                    'discount_amount' => $discount,
                    'paid_amount' => $paid,
                    'status' => $item['status'] ?? ($isCompleted ? 'locked' : 'in_progress'),
                    'signed_by_user_id' => $actor->id,
                    'sort_order' => isset($item['sort_order']) ? (int) $item['sort_order'] : $index,
                    'is_deleted' => false,
                ]);

                // If completed visit, log creation audit entry
                if ($isCompleted) {
                    LedgerEditLog::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $patientVisit->branch_id,
                        'ledger_id' => $newRow->id,
                        'visit_id' => $patientVisit->id,
                        'patient_id' => $patientVisit->patient_id,
                        'doctor_id' => $docId,
                        'field_changed' => 'ledger_rows_upsert',
                        'old_value' => null,
                        'new_value' => json_encode($item),
                        'edit_reason' => $editReason,
                        'edited_by_user_id' => $actor->id,
                    ]);
                }
            }

            // If completed visit and previously existing rows existed, log replacement audit
            if ($isCompleted && $existingRows->isNotEmpty()) {
                LedgerEditLog::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $patientVisit->branch_id,
                    'ledger_id' => null,
                    'visit_id' => $patientVisit->id,
                    'patient_id' => $patientVisit->patient_id,
                    'doctor_id' => $patientVisit->doctor_id ?: $actor->id,
                    'field_changed' => 'rows_replaced',
                    'old_value' => json_encode($existingRows->toArray()),
                    'new_value' => json_encode($rowsData),
                    'edit_reason' => $editReason,
                    'edited_by_user_id' => $actor->id,
                ]);
            }
        });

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
            'previous_balance' => round((float) ($row->previous_balance ?? 0), 2),
            'remarks' => $row->remarks,
            'created_at' => $row->created_at?->toIso8601String(),
        ];
    }
}

