<?php

namespace App\Domains\Workspace\Repositories;

use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class DigitalIndexCardRepository
{
    /**
     * Retrieve all active treatment ledger rows for a patient within a tenant.
     * Ordered chronologically by ledger_date desc, sort_order asc, id desc.
     */
    public function getPatientLedgerRows(int $patientId, int $tenantId): Collection
    {
        return VisitTreatmentLedger::where('patient_id', $patientId)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer'])
            ->orderBy('ledger_date', 'desc')
            ->orderBy('sort_order', 'asc')
            ->orderBy('id', 'desc')
            ->get();
    }

    /**
     * Retrieve all active treatment ledger rows for a specific visit encounter.
     */
    public function getVisitLedgerRows(int $visitId, int $tenantId): Collection
    {
        return VisitTreatmentLedger::where('visit_id', $visitId)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->with(['doctor', 'signer'])
            ->orderBy('sort_order', 'asc')
            ->orderBy('id', 'asc')
            ->get();
    }

    /**
     * Integer-cents safe shared reducer across visit and lifetime clinical ledger collections.
     *
     * @return array{fee: float, discount: float, net: float, paid: float, balance: float}
     */
    private function sumLedgerRows(Collection $rows): array
    {
        $feeC = 0;
        $discountC = 0;
        $netC = 0;
        $paidC = 0;
        $balanceC = 0;

        foreach ($rows as $row) {
            $pC = max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($row->paid_amount));
            if (VisitTreatmentLedger::isNonCollectibleStatus($row->status)) {
                $paidC += $pC;
                continue;
            }
            $fC = max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($row->fee));
            $dC = min($fC, max(0, \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($row->discount_amount)));
            $nC = max(0, $fC - $dC);
            $feeC += $fC;
            $discountC += $dC;
            $netC += $nC;
            $paidC += $pC;
            $balanceC += max(0, $nC - $pC);
        }

        return [
            'fee' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($feeC),
            'discount' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($discountC),
            'net' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($netC),
            'paid' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($paidC),
            'balance' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($balanceC),
        ];
    }

    /**
     * Calculate visit-level financial totals.
     *
     * @return array{fee: float, discount: float, net: float, paid: float, balance: float}
     */
    public function calculateVisitTotals(int $visitId, int $tenantId): array
    {
        return $this->sumLedgerRows($this->getVisitLedgerRows($visitId, $tenantId));
    }

    /**
     * Calculate patient lifetime financial summary across all encounters.
     *
     * @return array{lifetime_fee: float, lifetime_discount: float, lifetime_net: float, lifetime_paid: float, running_balance: float}
     */
    public function calculateLifetimeTotals(int $patientId, int $tenantId): array
    {
        $sums = $this->sumLedgerRows($this->getPatientLedgerRows($patientId, $tenantId));

        return [
            'lifetime_fee' => $sums['fee'],
            'lifetime_discount' => $sums['discount'],
            'lifetime_net' => $sums['net'],
            'lifetime_paid' => $sums['paid'],
            'running_balance' => $sums['balance'],
        ];
    }

    /**
     * Cancel / soft-delete a treatment ledger row with audit trailing.
     */
    public function cancelLedgerRow(int $rowId, int $tenantId, string $reason, User $actor): bool
    {
        return DB::transaction(function () use ($rowId, $tenantId, $reason, $actor) {
            $row = VisitTreatmentLedger::where('id', $rowId)
                ->where('tenant_id', $tenantId)
                ->where('is_deleted', false)
                ->lockForUpdate()
                ->first();

            if (! $row) {
                return false;
            }

            $oldSnapshot = [
                'finding' => $row->finding,
                'tooth_number' => $row->tooth_number,
                'fee' => (float) $row->fee,
                'discount_amount' => (float) $row->discount_amount,
                'paid_amount' => (float) $row->paid_amount,
                'status' => $row->status,
                'ledger_date' => $row->ledger_date?->format('Y-m-d'),
            ];

            $row->is_deleted = true;
            $row->deleted_at = now();
            $row->deleted_by_user_id = $actor->id;
            $row->save();

            LedgerEditLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $row->branch_id,
                'ledger_id' => $row->id,
                'visit_id' => $row->visit_id,
                'patient_id' => $row->patient_id,
                'doctor_id' => $row->doctor_id ?: $actor->id,
                'field_changed' => 'procedure_cancelled',
                'old_value' => json_encode($oldSnapshot),
                'new_value' => json_encode(['cancelled' => true, 'reason' => $reason]),
                'edit_reason' => $reason ?: 'Procedure row cancelled by user',
                'edited_by_user_id' => $actor->id,
            ]);

            return true;
        });
    }

    /**
     * Record payment allocation directly against a treatment procedure row.
     */
    public function recordPaymentAllocation(
        int $rowId,
        int $tenantId,
        float $amount,
        string $method = 'cash',
        ?string $remarks = null,
        ?User $actor = null
    ): VisitTreatmentLedger {
        return DB::transaction(function () use ($rowId, $tenantId, $amount, $method, $remarks, $actor) {
            $row = VisitTreatmentLedger::where('id', $rowId)
                ->where('tenant_id', $tenantId)
                ->where('is_deleted', false)
                ->lockForUpdate()
                ->firstOrFail();

            $fee = (float) $row->fee;
            $discount = (float) ($row->discount_amount ?? 0);
            $net = max(0.0, $fee - $discount);
            $currentPaid = (float) ($row->paid_amount ?? 0);

            $newPaid = round($currentPaid + $amount, 2);
            if ($newPaid > round($net, 2) + 0.001) {
                abort(422, 'OVERPAYMENT_NOT_ALLOWED: Total paid cannot exceed procedure net fee.');
            }

            $oldPaid = $row->paid_amount;
            $row->paid_amount = $newPaid;
            $row->save();

            LedgerEditLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $row->branch_id,
                'ledger_id' => $row->id,
                'visit_id' => $row->visit_id,
                'patient_id' => $row->patient_id,
                'doctor_id' => $row->doctor_id ?: ($actor?->id ?? 0),
                'field_changed' => 'paid_amount',
                'old_value' => (string) $oldPaid,
                'new_value' => (string) $newPaid,
                'edit_reason' => $remarks ?: "Payment allocated: ₱{$amount} via {$method}",
                'edited_by_user_id' => $actor?->id,
            ]);

            return $row;
        });
    }
}
