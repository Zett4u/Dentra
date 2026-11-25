<?php

namespace App\Domains\Billing\Services;

use App\Models\Invoice;
use App\Models\PatientPackage;
use App\Models\VisitTreatmentLedger;

class PatientFinancialSummaryService
{
    /**
     * Compute comprehensive financial metrics for a single patient.
     * Single source of truth across Patient Records, DCC, and Billing.
     *
     * @return array{
     *     index_card_totals: array{fee: float, discount: float, net: float, paid: float, balance: float},
     *     billing_totals: array{subtotal: float, discount: float, total: float, paid: float, balance_due: float},
     *     package_totals: array{contract_amount: float, discount_amount: float, total_payable: float, amount_paid: float, remaining_balance: float},
     *     treatment_balance_due: float,
     *     billing_balance_due: float,
     *     package_remaining_balance: float,
     *     total_outstanding: float
     * }
     */
    public function forPatient(int $tenantId, int $patientId): array
    {
        $batch = $this->forPatients($tenantId, [$patientId]);

        return $batch[$patientId] ?? $this->emptySummary();
    }

    /**
     * Batch variant for Directory, Follow-Up Center, and multi-patient views.
     * Prevents N+1 queries by executing consolidated queries grouped by patient_id.
     *
     * @param  int  $tenantId
     * @param  array<int>  $patientIds
     * @return array<int, array<string, mixed>>
     */
    public function forPatients(int $tenantId, array $patientIds): array
    {
        $patientIds = array_values(array_unique(array_filter(array_map('intval', $patientIds))));

        if (empty($patientIds)) {
            return [];
        }

        // Initialize default empty summaries for every requested patient
        $summaries = [];
        foreach ($patientIds as $pid) {
            $summaries[$pid] = $this->emptySummary();
        }

        // 1. Treatment Ledger Rows
        $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
            ->whereIn('patient_id', $patientIds)
            ->where('is_deleted', false)
            ->get(['id', 'patient_id', 'visit_id', 'fee', 'discount_amount', 'paid_amount']);

        $patientLedgerGrouped = $ledgerRows->groupBy('patient_id');

        // 2. Formal Invoices (non-void)
        $invoices = Invoice::where('tenant_id', $tenantId)
            ->whereIn('patient_id', $patientIds)
            ->whereNotIn('invoice_status', ['void', 'voided'])
            ->get(['id', 'patient_id', 'visit_id', 'subtotal', 'discount_amount', 'total_amount', 'amount_paid', 'balance_due']);

        $patientInvoiceGrouped = $invoices->groupBy('patient_id');

        // 3. Active Patient Packages
        $activePackages = PatientPackage::where('tenant_id', $tenantId)
            ->whereIn('patient_id', $patientIds)
            ->where('status', 'ACTIVE')
            ->get(['id', 'patient_id', 'contract_amount', 'discount_amount', 'total_payable', 'amount_paid', 'remaining_balance']);

        $patientPackageGrouped = $activePackages->groupBy('patient_id');

        foreach ($patientIds as $pid) {
            $pLedger = $patientLedgerGrouped->get($pid, collect());
            $pInvoices = $patientInvoiceGrouped->get($pid, collect());
            $pPackages = $patientPackageGrouped->get($pid, collect());

            // 1. Index Card Totals
            $totalFee = 0.0;
            $totalDiscount = 0.0;
            $totalNet = 0.0;
            $totalPaid = 0.0;
            $totalBalance = 0.0;
            $visitLedgerBalances = [];

            foreach ($pLedger as $row) {
                $fee = round((float) $row->fee, 2);
                $discount = min($fee, max(0.00, round((float) $row->discount_amount, 2)));
                $net = round(max(0.00, $fee - $discount), 2);
                $paid = round((float) $row->paid_amount, 2);
                $balance = round(max(0.00, $net - $paid), 2);

                $totalFee += $fee;
                $totalDiscount += $discount;
                $totalNet += $net;
                $totalPaid += $paid;
                $totalBalance += $balance;

                $vId = (int) ($row->visit_id ?? 0);
                $visitLedgerBalances[$vId] = round(($visitLedgerBalances[$vId] ?? 0.0) + $balance, 2);
            }

            // 2. Billing / Invoice Totals
            $billingSubtotal = 0.0;
            $billingDiscount = 0.0;
            $billingTotal = 0.0;
            $billingPaid = 0.0;
            $billingBalance = 0.0;
            $visitInvoiceBalances = [];
            $standaloneInvoiceBalance = 0.0;

            foreach ($pInvoices as $inv) {
                $sub = round((float) $inv->subtotal, 2);
                $disc = round((float) $inv->discount_amount, 2);
                $tot = round((float) $inv->total_amount, 2);
                $pd = round((float) $inv->amount_paid, 2);
                $bal = round((float) $inv->balance_due, 2);

                $billingSubtotal += $sub;
                $billingDiscount += $disc;
                $billingTotal += $tot;
                $billingPaid += $pd;
                $billingBalance += $bal;

                if ($inv->visit_id) {
                    $vId = (int) $inv->visit_id;
                    $visitInvoiceBalances[$vId] = round(($visitInvoiceBalances[$vId] ?? 0.0) + $bal, 2);
                } else {
                    $standaloneInvoiceBalance = round($standaloneInvoiceBalance + $bal, 2);
                }
            }

            // 3. Package Totals
            $pkgContract = 0.0;
            $pkgDiscount = 0.0;
            $pkgPayable = 0.0;
            $pkgPaid = 0.0;
            $pkgRemaining = 0.0;

            foreach ($pPackages as $pkg) {
                $pkgContract += round((float) $pkg->contract_amount, 2);
                $pkgDiscount += round((float) $pkg->discount_amount, 2);
                $pkgPayable += round((float) $pkg->total_payable, 2);
                $pkgPaid += round((float) $pkg->amount_paid, 2);
                $pkgRemaining += round(max(0.00, (float) $pkg->remaining_balance), 2);
            }

            // 4. Deduplicated Total Outstanding Balance
            $allVisitIds = array_unique(array_merge(array_keys($visitLedgerBalances), array_keys($visitInvoiceBalances)));
            $clinicalAndInvoiceBalance = $standaloneInvoiceBalance;

            foreach ($allVisitIds as $vId) {
                $ledgerVal = $visitLedgerBalances[$vId] ?? 0.0;
                $invoiceVal = $visitInvoiceBalances[$vId] ?? 0.0;
                $clinicalAndInvoiceBalance = round($clinicalAndInvoiceBalance + max($ledgerVal, $invoiceVal), 2);
            }

            $pkgRemainingRounded = round($pkgRemaining, 2);
            $totalOutstanding = round($clinicalAndInvoiceBalance + $pkgRemainingRounded, 2);

            $isLedgerDue = $clinicalAndInvoiceBalance > 0;
            $isSubscriptionDue = $pkgRemainingRounded > 0;
            $balanceBreakdown = $isLedgerDue && $isSubscriptionDue
                ? 'both'
                : ($isLedgerDue ? 'ledger_only' : ($isSubscriptionDue ? 'subscription_only' : 'none'));
            $balanceBreakdownLabel = $isLedgerDue && $isSubscriptionDue
                ? 'Ledger & Subscription'
                : ($isLedgerDue ? 'Ledger Only' : ($isSubscriptionDue ? 'Subscription Only' : 'No Balance Due'));

            $summaries[$pid] = [
                'index_card_totals' => [
                    'fee' => round($totalFee, 2),
                    'discount' => round($totalDiscount, 2),
                    'net' => round($totalNet, 2),
                    'paid' => round($totalPaid, 2),
                    'balance' => round($totalBalance, 2),
                ],
                'billing_totals' => [
                    'subtotal' => round($billingSubtotal, 2),
                    'discount' => round($billingDiscount, 2),
                    'total' => round($billingTotal, 2),
                    'paid' => round($billingPaid, 2),
                    'balance_due' => round($billingBalance, 2),
                ],
                'package_totals' => [
                    'contract_amount' => round($pkgContract, 2),
                    'discount_amount' => round($pkgDiscount, 2),
                    'total_payable' => round($pkgPayable, 2),
                    'amount_paid' => round($pkgPaid, 2),
                    'remaining_balance' => $pkgRemainingRounded,
                ],
                'treatment_balance_due' => round($totalBalance, 2),
                'billing_balance_due' => round($billingBalance, 2),
                'package_remaining_balance' => $pkgRemainingRounded,
                'total_outstanding' => $totalOutstanding,
                'ledger_balance' => $clinicalAndInvoiceBalance,
                'subscription_balance' => $pkgRemainingRounded,
                'balance_breakdown' => $balanceBreakdown,
                'balance_breakdown_label' => $balanceBreakdownLabel,
            ];
        }

        return $summaries;
    }

    /**
     * Return empty zeroed summary schema.
     *
     * @return array<string, mixed>
     */
    private function emptySummary(): array
    {
        return [
            'index_card_totals' => [
                'fee' => 0.0,
                'discount' => 0.0,
                'net' => 0.0,
                'paid' => 0.0,
                'balance' => 0.0,
            ],
            'billing_totals' => [
                'subtotal' => 0.0,
                'discount' => 0.0,
                'total' => 0.0,
                'paid' => 0.0,
                'balance_due' => 0.0,
            ],
            'package_totals' => [
                'contract_amount' => 0.0,
                'discount_amount' => 0.0,
                'total_payable' => 0.0,
                'amount_paid' => 0.0,
                'remaining_balance' => 0.0,
            ],
            'treatment_balance_due' => 0.0,
            'billing_balance_due' => 0.0,
            'package_remaining_balance' => 0.0,
            'total_outstanding' => 0.0,
            'ledger_balance' => 0.0,
            'subscription_balance' => 0.0,
            'balance_breakdown' => 'none',
            'balance_breakdown_label' => 'No Balance Due',
        ];
    }
}
