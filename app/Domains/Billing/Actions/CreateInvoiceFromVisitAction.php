<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class CreateInvoiceFromVisitAction
{
    public function __construct(
        protected TenantSequenceService $sequenceService
    ) {}

    /**
     * Atomically compile visit treatment ledger rows into a formal BIR-compliant invoice.
     * Generates a sequential tenant invoice number (INV-YYYYMMDD-XXXX).
     * If payment was rendered at chair checkout, records an immutable payment transaction.
     */
    public function execute(PatientVisit $visit, User $actor, array $options = []): Invoice
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        if ((int) $visit->tenant_id !== $tenantId) {
            throw new AccessDeniedHttpException('Cross-tenant billing access is strictly denied.');
        }

        return DB::transaction(function () use ($visit, $actor, $tenantId, $options) {
            // Lock active non-cancelled treatment ledger rows
            $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->orderBy('sort_order')
                ->lockForUpdate()
                ->get()
                ->filter(fn ($row) => strtolower(trim((string) ($row->status ?? ''))) !== 'cancelled')
                ->values();

            $subtotalCents = 0;
            $totalDiscountCents = 0;
            $totalPaidCents = 0;

            foreach ($ledgerRows as $row) {
                $fCents = max(0, PatientFinancialSummaryService::toCents($row->fee));
                $dCents = min($fCents, max(0, PatientFinancialSummaryService::toCents($row->discount_amount)));
                $pCents = max(0, PatientFinancialSummaryService::toCents($row->paid_amount));

                $subtotalCents += $fCents;
                $totalDiscountCents += $dCents;
                $totalPaidCents += $pCents;
            }

            $pkgPayment = $options['package_payment'] ?? null;
            $pkgAmount = $pkgPayment ? (float) ($pkgPayment['amount'] ?? 0) : 0.0;
            $pkgCents = $pkgPayment ? max(0, PatientFinancialSummaryService::toCents($pkgPayment['amount'] ?? 0)) : 0;

            $totalCents = max(0, $subtotalCents - $totalDiscountCents + $pkgCents);
            $combinedPaidCents = $totalPaidCents + $pkgCents;
            $balanceCents = max(0, $totalCents - $combinedPaidCents);

            $subtotal = PatientFinancialSummaryService::fromCents($subtotalCents + $pkgCents);
            $totalDiscount = PatientFinancialSummaryService::fromCents($totalDiscountCents);
            $totalAmount = PatientFinancialSummaryService::fromCents($totalCents);
            $combinedTotalPaid = PatientFinancialSummaryService::fromCents($combinedPaidCents);
            $balanceDue = PatientFinancialSummaryService::fromCents($balanceCents);

            $paymentStatus = 'unpaid';
            if ($combinedPaidCents > $totalCents && $combinedPaidCents > 0) {
                $paymentStatus = 'credit';
            } elseif ($combinedPaidCents >= $totalCents && $totalCents > 0 && $combinedPaidCents > 0) {
                $paymentStatus = 'paid';
            } elseif ($combinedPaidCents > 0) {
                $paymentStatus = 'partial';
            }

            // Check if a non-void clinical invoice already exists for this visit (DB-10: never silently un-void a voided invoice)
            $invoice = Invoice::where('tenant_id', $tenantId)
                ->where('visit_id', $visit->id)
                ->whereNotIn('invoice_status', ['void', 'voided'])
                ->whereHas('items', fn ($q) => $q->where('source_type', 'service'))
                ->orderByDesc('id')
                ->lockForUpdate()
                ->first();

            $checkoutIncrementCents = max(0, PatientFinancialSummaryService::toCents($options['payment_amount'] ?? 0));

            if (! $invoice) {
                $invoiceNumber = $this->sequenceService->nextNumber($tenantId, 'invoice');

                $invoice = Invoice::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $visit->branch_id,
                    'invoice_number' => $invoiceNumber,
                    'patient_id' => $visit->patient_id,
                    'doctor_id' => $visit->treating_doctor_id,
                    'visit_id' => $visit->id,
                    'appointment_id' => $visit->appointment_id,
                    'queue_ticket_id' => $visit->queue_ticket_id,
                    'invoice_status' => 'finalized',
                    'payment_status' => $paymentStatus,
                    'subtotal' => $subtotal,
                    'discount_amount' => $totalDiscount,
                    'tax_amount' => 0.00,
                    'total_amount' => $totalAmount,
                    'amount_paid' => $combinedTotalPaid,
                    'balance_due' => $balanceDue,
                    'notes' => $options['notes'] ?? $visit->clinical_summary,
                    'created_by_user_id' => $actor->id,
                    'finalized_at' => now(),
                ]);

                app(SecurityAuditService::class)->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $actor->id,
                    action: 'billing.invoice.created',
                    tenantId: $tenantId,
                    resourceType: 'invoice',
                    resourceId: (int) $invoice->id,
                    context: [
                        'branch_id' => (int) $visit->branch_id,
                        'patient_id' => (int) $visit->patient_id,
                        'visit_id' => (int) $visit->id,
                        'invoice_number' => $invoiceNumber,
                        'total_amount' => $totalAmount,
                        'payment_status' => $paymentStatus,
                    ]
                );
            } else {
                $hasPayments = (float) $invoice->amount_paid > 0
                    || PaymentTransaction::where('tenant_id', $tenantId)
                        ->where('invoice_id', $invoice->id)
                        ->where('action', 'payment')
                        ->exists();

                if ($hasPayments) {
                    $pkgIncrementCents = 0;
                    if ($pkgPayment && $pkgCents > 0) {
                        $pkgItemExists = InvoiceItem::where('tenant_id', $tenantId)
                            ->where('invoice_id', $invoice->id)
                            ->where('source_type', 'package')
                            ->where('source_id', $pkgPayment['id'])
                            ->exists();

                        if (! $pkgItemExists) {
                            $pkgIncrementCents = $pkgCents;
                            InvoiceItem::create([
                                'tenant_id' => $tenantId,
                                'invoice_id' => $invoice->id,
                                'source_type' => 'package',
                                'source_id' => $pkgPayment['id'],
                                'service_name_snapshot' => ($pkgPayment['package_name'] ?? 'Treatment Package').' Installment',
                                'tooth_number_snapshot' => null,
                                'unit_price_snapshot' => $pkgPayment['amount'],
                                'quantity' => 1,
                                'discount_amount' => 0.00,
                                'line_total' => $pkgPayment['amount'],
                            ]);
                        }
                    }

                    $combinedIncrementCents = $checkoutIncrementCents + $pkgIncrementCents;
                    if ($combinedIncrementCents > 0) {
                        $prevStatus = (string) ($invoice->payment_status ?: 'unpaid');
                        $invSubCents = max(0, PatientFinancialSummaryService::toCents($invoice->subtotal)) + $pkgIncrementCents;
                        $invTotalCents = max(0, PatientFinancialSummaryService::toCents($invoice->total_amount)) + $pkgIncrementCents;
                        $invPaidCents = max(0, PatientFinancialSummaryService::toCents($invoice->amount_paid)) + $combinedIncrementCents;
                        $invBalCents = max(0, $invTotalCents - $invPaidCents);
                        $nextStatus = $invPaidCents > $invTotalCents && $invPaidCents > 0
                            ? 'credit'
                            : ($invPaidCents >= $invTotalCents && $invTotalCents > 0
                                ? 'paid'
                                : ($invPaidCents > 0 ? 'partial' : 'unpaid'));

                        $invoice->update([
                            'subtotal' => PatientFinancialSummaryService::fromCents($invSubCents),
                            'total_amount' => PatientFinancialSummaryService::fromCents($invTotalCents),
                            'amount_paid' => PatientFinancialSummaryService::fromCents($invPaidCents),
                            'balance_due' => PatientFinancialSummaryService::fromCents($invBalCents),
                            'payment_status' => $nextStatus,
                        ]);

                        $paymentNumber = $this->sequenceService->nextNumber($tenantId, 'payment');
                        $method = strtolower(trim((string) ($options['payment_method'] ?? 'cash')));
                        $normalizedMethod = match ($method) {
                            'card', 'credit_card', 'debit_card' => 'card',
                            'gcash' => 'gcash',
                            'bank_transfer' => 'bank_transfer',
                            'maya', 'check', 'other' => 'other',
                            default => 'cash',
                        };
                        $idem = ! empty($options['idempotency_key']) ? trim((string) $options['idempotency_key']) : null;
                        $transaction = PaymentTransaction::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => $visit->branch_id,
                            'invoice_id' => $invoice->id,
                            'payment_number' => $paymentNumber,
                            'action' => 'payment',
                            'amount' => PatientFinancialSummaryService::fromCents($combinedIncrementCents),
                            'payment_method' => $normalizedMethod,
                            'reference_number' => $options['reference_number'] ?? null,
                            'previous_payment_status' => $prevStatus,
                            'new_payment_status' => $nextStatus,
                            'recorded_by_user_id' => $actor->id,
                            'reason' => 'Doctor Chair Visit Checkout',
                            'notes' => trim('Recorded at clinical encounter completion'.($idem ? " [idempotency:{$idem}]" : '')),
                            'recorded_at' => now(),
                        ]);

                        app(SecurityAuditService::class)->logSecurityEvent(
                            actorType: 'user',
                            actorId: (int) $actor->id,
                            action: 'billing.payment.recorded',
                            tenantId: $tenantId,
                            resourceType: 'invoice',
                            resourceId: (int) $invoice->id,
                            context: [
                                'branch_id' => (int) $visit->branch_id,
                                'patient_id' => (int) $visit->patient_id,
                                'payment_id' => (int) $transaction->id,
                                'payment_number' => $paymentNumber,
                                'amount' => PatientFinancialSummaryService::fromCents($combinedIncrementCents),
                                'payment_method' => $normalizedMethod,
                                'previous_payment_status' => $prevStatus,
                                'new_payment_status' => $nextStatus,
                                'balance_due' => PatientFinancialSummaryService::fromCents($invBalCents),
                            ]
                        );

                        $this->dispatchPaymentNotification(
                            $invoice,
                            $visit,
                            (float) PatientFinancialSummaryService::fromCents($combinedIncrementCents),
                            (int) $actor->id,
                            (int) $transaction->id
                        );
                    }

                    return $invoice->fresh();
                }

                $invoice->update([
                    'subtotal' => $subtotal,
                    'discount_amount' => $totalDiscount,
                    'total_amount' => $totalAmount,
                    'amount_paid' => $combinedTotalPaid,
                    'balance_due' => $balanceDue,
                    'payment_status' => $paymentStatus,
                    'invoice_status' => 'finalized',
                    'finalized_at' => $invoice->finalized_at ?? now(),
                ]);

                // Clear existing item snapshots to avoid duplicate lines on recalculation (only when unpaid)
                InvoiceItem::where('tenant_id', $tenantId)
                    ->where('invoice_id', $invoice->id)
                    ->delete();
            }

            // Create item snapshots from active non-cancelled ledger rows
            foreach ($ledgerRows as $row) {
                $f = max(0, PatientFinancialSummaryService::toCents($row->fee));
                $d = min($f, max(0, PatientFinancialSummaryService::toCents($row->discount_amount)));
                $lineTotal = PatientFinancialSummaryService::fromCents(max(0, $f - $d));

                InvoiceItem::create([
                    'tenant_id' => $tenantId,
                    'invoice_id' => $invoice->id,
                    'source_type' => 'service',
                    'source_id' => $row->id,
                    'service_name_snapshot' => $row->finding ?: 'General Dental Procedure',
                    'tooth_number_snapshot' => $row->tooth_number,
                    'unit_price_snapshot' => $row->fee,
                    'quantity' => 1,
                    'discount_amount' => $row->discount_amount,
                    'line_total' => $lineTotal,
                ]);
            }

            // Create package installment item snapshot if included in checkout
            if ($pkgPayment && $pkgAmount > 0) {
                InvoiceItem::create([
                    'tenant_id' => $tenantId,
                    'invoice_id' => $invoice->id,
                    'source_type' => 'package',
                    'source_id' => $pkgPayment['id'],
                    'service_name_snapshot' => ($pkgPayment['package_name'] ?? 'Treatment Package').' Installment',
                    'tooth_number_snapshot' => null,
                    'unit_price_snapshot' => $pkgAmount,
                    'quantity' => 1,
                    'discount_amount' => 0.00,
                    'line_total' => $pkgAmount,
                ]);
            }

            // If an in-chair checkout payment was recorded, persist immutable payment transaction
            if ($combinedTotalPaid > 0 && ! PaymentTransaction::where('invoice_id', $invoice->id)->exists()) {
                $paymentNumber = $this->sequenceService->nextNumber($tenantId, 'payment');
                $method = strtolower(trim((string) ($options['payment_method'] ?? 'cash')));
                $normalizedMethod = match ($method) {
                    'card', 'credit_card', 'debit_card' => 'card',
                    'gcash' => 'gcash',
                    'bank_transfer' => 'bank_transfer',
                    'maya', 'check', 'other' => 'other',
                    default => 'cash',
                };
                $refNo = $options['reference_number'] ?? null;
                $idem = ! empty($options['idempotency_key']) ? trim((string) $options['idempotency_key']) : null;

                $transaction = PaymentTransaction::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $visit->branch_id,
                    'invoice_id' => $invoice->id,
                    'payment_number' => $paymentNumber,
                    'action' => 'payment',
                    'amount' => $combinedTotalPaid,
                    'payment_method' => $normalizedMethod,
                    'reference_number' => $refNo,
                    'previous_payment_status' => 'unpaid',
                    'new_payment_status' => $paymentStatus,
                    'recorded_by_user_id' => $actor->id,
                    'reason' => 'Doctor Chair Visit Checkout',
                    'notes' => trim('Recorded at clinical encounter completion'.($idem ? " [idempotency:{$idem}]" : '')),
                    'recorded_at' => now(),
                ]);

                app(SecurityAuditService::class)->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $actor->id,
                    action: 'billing.payment.recorded',
                    tenantId: $tenantId,
                    resourceType: 'invoice',
                    resourceId: (int) $invoice->id,
                    context: [
                        'branch_id' => (int) $visit->branch_id,
                        'patient_id' => (int) $visit->patient_id,
                        'payment_id' => (int) $transaction->id,
                        'payment_number' => $paymentNumber,
                        'amount' => $combinedTotalPaid,
                        'payment_method' => $normalizedMethod,
                        'previous_payment_status' => 'unpaid',
                        'new_payment_status' => $paymentStatus,
                        'balance_due' => $balanceDue,
                    ]
                );

                $this->dispatchPaymentNotification(
                    $invoice,
                    $visit,
                    (float) $combinedTotalPaid,
                    (int) $actor->id,
                    (int) $transaction->id
                );
            }

            return $invoice;
        });
    }

    private function dispatchPaymentNotification(
        Invoice $invoice,
        PatientVisit $visit,
        float $amount,
        int $actorUserId,
        int $paymentTransactionId
    ): void {
        $visit->loadMissing('patient');
        $patientName = $visit->patient
            ? (trim("{$visit->patient->first_name} {$visit->patient->last_name}") ?: 'Patient')
            : 'Patient';

        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchBillingEvent(
            tenantId: (int) $visit->tenant_id,
            branchId: (int) $visit->branch_id,
            invoiceId: (int) $invoice->id,
            patientId: $visit->patient_id ? (int) $visit->patient_id : null,
            patientName: $patientName,
            eventType: 'billing.payment_received',
            invoiceNumber: (string) $invoice->invoice_number,
            amount: $amount,
            actorUserId: $actorUserId,
            paymentTransactionId: $paymentTransactionId
        );
    }
}
