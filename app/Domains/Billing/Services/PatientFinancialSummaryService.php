<?php

namespace App\Domains\Billing\Services;

use App\Models\Invoice;
use App\Models\PatientPackage;
use App\Models\VisitTreatmentLedger;

class PatientFinancialSummaryService
{
    public static function toCents(float|int|string|null $amount): int
    {
        return (int) round(((float) ($amount ?? 0)) * 100, 0, PHP_ROUND_HALF_UP);
    }

    public static function fromCents(int $cents): float
    {
        return round($cents / 100, 2);
    }

    /**
     * Derive authoritative financial status from cents totals.
     */
    public static function resolveFinancialStatus(int $netChargesCents, int $validPaidCents): string
    {
        if ($validPaidCents > $netChargesCents && $validPaidCents > 0) {
            return 'CREDIT';
        }
        if ($validPaidCents <= 0) {
            return 'UNPAID';
        }
        if ($netChargesCents > 0 && $validPaidCents >= $netChargesCents) {
            return 'PAID';
        }

        return 'PARTIALLY PAID';
    }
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
            ->get(['id', 'patient_id', 'visit_id', 'status', 'fee', 'discount_amount', 'paid_amount']);

        $patientLedgerGrouped = $ledgerRows->groupBy('patient_id');

        // 2. Formal Invoices (non-void) with payments for reversal-accurate verified paid sums
        $invoices = Invoice::where('tenant_id', $tenantId)
            ->whereIn('patient_id', $patientIds)
            ->whereNotIn('invoice_status', ['void', 'voided'])
            ->with(['payments' => fn ($q) => $q->select('id', 'invoice_id', 'action', 'amount')])
            ->get(['id', 'patient_id', 'visit_id', 'subtotal', 'discount_amount', 'total_amount', 'amount_paid', 'balance_due']);

        $patientInvoiceGrouped = $invoices->groupBy('patient_id');

        // 3. Collect Non-Terminated Patient Packages (ACTIVE + COMPLETED; exclude CANCELLED, VOIDED, EXPIRED & draft/voided payments)
        $patientPackages = PatientPackage::where('tenant_id', $tenantId)
            ->whereIn('patient_id', $patientIds)
            ->whereNotIn('status', ['CANCELLED', 'VOIDED', 'EXPIRED'])
            ->with(['payments' => fn ($q) => $q->withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where(fn ($sq) => $sq->whereNull('status')->orWhereNotIn('status', ['voided', 'draft']))])
            ->get(['id', 'patient_id', 'status', 'contract_amount', 'discount_amount', 'total_payable', 'amount_paid', 'remaining_balance']);

        $patientPackageGrouped = $patientPackages->groupBy('patient_id');

        // 4. Separate Treatment Plan Items Summary (never mixed into collectible debt)
        $patientPlanGrouped = collect();
        if (\Illuminate\Support\Facades\Schema::hasTable('treatment_plan_items')) {
            $patientPlanGrouped = \App\Models\TreatmentPlanItem::where('tenant_id', $tenantId)
                ->whereIn('patient_id', $patientIds)
                ->get(['id', 'patient_id', 'status', 'net_amount', 'fee', 'discount_amount', 'paid_amount', 'balance'])
                ->groupBy('patient_id');
        }

        foreach ($patientIds as $pid) {
            $pLedger = $patientLedgerGrouped->get($pid, collect());
            $pInvoices = $patientInvoiceGrouped->get($pid, collect());
            $pPackages = $patientPackageGrouped->get($pid, collect());
            $pPlans = $patientPlanGrouped->get($pid, collect());

            // 1. Index Card Totals (integer-cents safe; excludes cancelled & unperformed plan statuses from billable charges)
            $totalFeeCents = 0;
            $totalDiscountCents = 0;
            $totalNetCents = 0;
            $totalPaidCents = 0;
            $totalBalanceCents = 0;
            $ledgerCreditCents = 0;
            $visitLedgerBalancesCents = [];

            foreach ($pLedger as $row) {
                $paidCents = max(0, self::toCents($row->paid_amount));

                if (VisitTreatmentLedger::isNonCollectibleStatus($row->status)) {
                    $totalPaidCents += $paidCents;
                    if (strtolower(trim((string) ($row->status ?? ''))) === 'cancelled') {
                        $ledgerCreditCents += $paidCents;
                    }
                    continue;
                }

                $feeCents = max(0, self::toCents($row->fee));
                $discountCents = min($feeCents, max(0, self::toCents($row->discount_amount)));
                $netCents = max(0, $feeCents - $discountCents);
                $balanceCents = max(0, $netCents - $paidCents);
                $rowOverpaidCents = max(0, $paidCents - $netCents);

                $totalFeeCents += $feeCents;
                $totalDiscountCents += $discountCents;
                $totalNetCents += $netCents;
                $totalPaidCents += $paidCents;
                $totalBalanceCents += $balanceCents;
                $ledgerCreditCents += $rowOverpaidCents;

                $vId = (int) ($row->visit_id ?? 0);
                $visitLedgerBalancesCents[$vId] = ($visitLedgerBalancesCents[$vId] ?? 0) + $balanceCents;
            }

            // 2. Billing / Invoice Totals (verified against PaymentTransaction payments minus refunds/voids)
            $billingSubtotalCents = 0;
            $billingDiscountCents = 0;
            $billingTotalCents = 0;
            $billingPaidCents = 0;
            $billingBalanceCents = 0;
            $invoiceCreditCents = 0;
            $visitInvoiceBalancesCents = [];
            $visitInvoicePaidCents = [];
            $visitLedgerPaidCents = [];
            $standaloneInvoiceBalanceCents = 0;
            $standaloneInvoicePaidCents = 0;

            foreach ($pLedger as $row) {
                if (! VisitTreatmentLedger::isNonCollectibleStatus($row->status)) {
                    $vId = (int) ($row->visit_id ?? 0);
                    $visitLedgerPaidCents[$vId] = ($visitLedgerPaidCents[$vId] ?? 0) + max(0, self::toCents($row->paid_amount));
                }
            }

            foreach ($pInvoices as $inv) {
                $subCents = max(0, self::toCents($inv->subtotal));
                $discCents = max(0, self::toCents($inv->discount_amount));
                $totCents = max(0, self::toCents($inv->total_amount));
                if ($inv->relationLoaded('payments') && $inv->payments->isNotEmpty()) {
                    $txPaid = 0;
                    $txRefund = 0;
                    foreach ($inv->payments as $tx) {
                        $txCents = max(0, self::toCents($tx->amount));
                        if (in_array((string) ($tx->action ?? ''), ['refund', 'void'], true)) {
                            $txRefund += $txCents;
                        } else {
                            $txPaid += $txCents;
                        }
                    }
                    $pdCents = max(0, $txPaid - $txRefund);
                } else {
                    $pdCents = max(0, self::toCents($inv->amount_paid));
                }
                $balCents = max(0, $totCents - $pdCents);
                $overCents = max(0, $pdCents - $totCents);

                $billingSubtotalCents += $subCents;
                $billingDiscountCents += $discCents;
                $billingTotalCents += $totCents;
                $billingPaidCents += $pdCents;
                $billingBalanceCents += $balCents;
                $invoiceCreditCents += $overCents;

                if ($inv->visit_id) {
                    $vId = (int) $inv->visit_id;
                    $visitInvoiceBalancesCents[$vId] = ($visitInvoiceBalancesCents[$vId] ?? 0) + $balCents;
                    $visitInvoicePaidCents[$vId] = ($visitInvoicePaidCents[$vId] ?? 0) + $pdCents;
                } else {
                    $standaloneInvoiceBalanceCents += $balCents;
                    $standaloneInvoicePaidCents += $pdCents;
                }
            }

            // 3. Package Totals (separating all non-cancelled package net charges vs ACTIVE package balances)
            $pkgContractCents = 0;
            $pkgDiscountCents = 0;
            $pkgPayableCents = 0;
            $pkgPaidCents = 0;
            $pkgRemainingCents = 0;
            $allPkgNetCents = 0;

            foreach ($pPackages as $pkg) {
                $contractC = max(0, self::toCents($pkg->contract_amount));
                $discC = min($contractC, max(0, self::toCents($pkg->discount_amount)));
                $payableC = max(0, self::toCents($pkg->total_payable));
                $paidC = max(0, self::toCents($pkg->amount_paid));
                if ($pkg->relationLoaded('payments') && $pkg->payments->isNotEmpty()) {
                    $verifiedPkgPaidC = 0;
                    foreach ($pkg->payments as $ppay) {
                        $verifiedPkgPaidC += max(0, self::toCents($ppay->amount_paid));
                    }
                    $paidC = max($paidC, $verifiedPkgPaidC);
                }

                $allPkgNetCents += $payableC;

                if (strtoupper((string) ($pkg->status ?? '')) === 'ACTIVE') {
                    $pkgContractCents += $contractC;
                    $pkgDiscountCents += $discC;
                    $pkgPayableCents += $payableC;
                    $pkgPaidCents += $paidC;
                    $pkgRemainingCents += max(0, min(self::toCents($pkg->remaining_balance), max(0, $payableC - $paidC)));
                }
            }

            // 4. Deduplicated Total Outstanding Balance (avoid double-counting standalone / card-only visit_id=null pairs)
            $allVisitIds = array_unique(array_filter(
                array_merge(array_keys($visitLedgerBalancesCents), array_keys($visitInvoiceBalancesCents)),
                fn ($id) => (int) $id > 0
            ));
            $standaloneLedgerBalCents = $visitLedgerBalancesCents[0] ?? 0;
            $standaloneLedgerPaidCents = $visitLedgerPaidCents[0] ?? 0;
            $clinicalAndInvoiceBalanceCents = max($standaloneLedgerBalCents, $standaloneInvoiceBalanceCents);
            $uninvoicedLedgerPaidCents = max(0, $standaloneLedgerPaidCents - $standaloneInvoicePaidCents);

            foreach ($allVisitIds as $vId) {
                $ledgerVal = $visitLedgerBalancesCents[$vId] ?? 0;
                $invoiceVal = $visitInvoiceBalancesCents[$vId] ?? 0;
                $clinicalAndInvoiceBalanceCents += max($ledgerVal, $invoiceVal);
                if (! isset($visitInvoiceBalancesCents[$vId])) {
                    $uninvoicedLedgerPaidCents += ($visitLedgerPaidCents[$vId] ?? 0);
                }
            }

            $totalCollectedCents = $billingPaidCents + $uninvoicedLedgerPaidCents;
            $totalOutstandingCents = $clinicalAndInvoiceBalanceCents + $pkgRemainingCents;
            $creditBalanceCents = max($ledgerCreditCents, $invoiceCreditCents);
            if ($totalOutstandingCents > 0) {
                $financialStatus = $totalCollectedCents > 0 ? 'PARTIALLY PAID' : 'UNPAID';
            } elseif ($creditBalanceCents > 0) {
                $financialStatus = 'CREDIT';
            } else {
                $authoritativeChargesCents = max($totalNetCents, $billingTotalCents) + $allPkgNetCents;
                $financialStatus = self::resolveFinancialStatus($authoritativeChargesCents, $totalCollectedCents);
            }

            // 5. Treatment Plan Estimate Summary (strictly informational, separate from collectible balances)
            $planPendingCount = 0;
            $planScheduledCount = 0;
            $planCompletedCount = 0;
            $planCancelledCount = 0;
            $planArchivedCount = 0;
            $planActiveEstimateCents = 0;
            $planCompletedValueCents = 0;
            foreach ($pPlans as $pl) {
                $st = strtolower(trim((string) ($pl->status ?? 'pending')));
                $netC = max(0, self::toCents($pl->net_amount ?: max(0, (float) $pl->fee - (float) $pl->discount_amount)));
                if (in_array($st, ['pending', 'in_progress'], true)) {
                    $planPendingCount++;
                    $planActiveEstimateCents += $netC;
                } elseif ($st === 'scheduled') {
                    $planScheduledCount++;
                    $planActiveEstimateCents += $netC;
                } elseif ($st === 'completed') {
                    $planCompletedCount++;
                    $planCompletedValueCents += $netC;
                } elseif ($st === 'cancelled') {
                    $planCancelledCount++;
                } else {
                    $planArchivedCount++;
                }
            }

            $clinicalAndInvoiceBalance = self::fromCents($clinicalAndInvoiceBalanceCents);
            $pkgRemainingRounded = self::fromCents($pkgRemainingCents);
            $totalOutstanding = self::fromCents($totalOutstandingCents);
            $creditBalance = self::fromCents($creditBalanceCents);

            $isLedgerDue = $clinicalAndInvoiceBalanceCents > 0;
            $isSubscriptionDue = $pkgRemainingCents > 0;
            $balanceBreakdown = $isLedgerDue && $isSubscriptionDue
                ? 'both'
                : ($isLedgerDue ? 'ledger_only' : ($isSubscriptionDue ? 'subscription_only' : 'none'));
            $balanceBreakdownLabel = $isLedgerDue && $isSubscriptionDue
                ? 'Ledger & Subscription'
                : ($isLedgerDue ? 'Ledger Only' : ($isSubscriptionDue ? 'Subscription Only' : ($creditBalanceCents > 0 ? 'Credit Available' : 'No Balance Due')));

            $summaries[$pid] = [
                'index_card_totals' => [
                    'fee' => self::fromCents($totalFeeCents),
                    'discount' => self::fromCents($totalDiscountCents),
                    'net' => self::fromCents($totalNetCents),
                    'paid' => self::fromCents($totalPaidCents),
                    'balance' => self::fromCents($totalBalanceCents),
                ],
                'billing_totals' => [
                    'subtotal' => self::fromCents($billingSubtotalCents),
                    'discount' => self::fromCents($billingDiscountCents),
                    'total' => self::fromCents($billingTotalCents),
                    'paid' => self::fromCents($totalCollectedCents),
                    'balance_due' => self::fromCents($billingBalanceCents),
                ],
                'package_totals' => [
                    'contract_amount' => self::fromCents($pkgContractCents),
                    'discount_amount' => self::fromCents($pkgDiscountCents),
                    'total_payable' => self::fromCents($pkgPayableCents),
                    'amount_paid' => self::fromCents($pkgPaidCents),
                    'remaining_balance' => $pkgRemainingRounded,
                ],
                'treatment_balance_due' => $clinicalAndInvoiceBalance,
                'billing_balance_due' => self::fromCents($billingBalanceCents),
                'package_remaining_balance' => $pkgRemainingRounded,
                'total_outstanding' => $totalOutstanding,
                'ledger_balance' => $clinicalAndInvoiceBalance,
                'subscription_balance' => $pkgRemainingRounded,
                'credit_balance' => $creditBalance,
                'financial_status' => $financialStatus,
                'balance_breakdown' => $balanceBreakdown,
                'balance_breakdown_label' => $balanceBreakdownLabel,
                'treatment_plan_totals' => [
                    'total_items' => $pPlans->count(),
                    'pending_count' => $planPendingCount,
                    'scheduled_count' => $planScheduledCount,
                    'completed_count' => $planCompletedCount,
                    'cancelled_count' => $planCancelledCount,
                    'archived_count' => $planArchivedCount,
                    'active_estimate' => self::fromCents($planActiveEstimateCents),
                    'completed_value' => self::fromCents($planCompletedValueCents),
                ],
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
            'credit_balance' => 0.0,
            'financial_status' => 'UNPAID',
            'balance_breakdown' => 'none',
            'balance_breakdown_label' => 'No Balance Due',
            'treatment_plan_totals' => [
                'total_items' => 0,
                'pending_count' => 0,
                'scheduled_count' => 0,
                'completed_count' => 0,
                'cancelled_count' => 0,
                'archived_count' => 0,
                'active_estimate' => 0.0,
                'completed_value' => 0.0,
            ],
        ];
    }
}
