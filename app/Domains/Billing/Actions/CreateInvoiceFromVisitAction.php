<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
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
     *
     * @param PatientVisit $visit
     * @param User $actor
     * @param array $options
     * @return Invoice
     */
    public function execute(PatientVisit $visit, User $actor, array $options = []): Invoice
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        if ((int) $visit->tenant_id !== $tenantId) {
            throw new AccessDeniedHttpException('Cross-tenant billing access is strictly denied.');
        }

        return DB::transaction(function () use ($visit, $actor, $tenantId, $options) {
            // Lock active treatment ledger rows
            $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->orderBy('sort_order')
                ->lockForUpdate()
                ->get();

            $subtotal = 0.0;
            $totalDiscount = 0.0;
            $totalPaid = 0.0;

            foreach ($ledgerRows as $row) {
                $f = round((float) $row->fee, 2);
                $d = min($f, max(0.0, round((float) $row->discount_amount, 2)));
                $p = round((float) $row->paid_amount, 2);

                $subtotal += $f;
                $totalDiscount += $d;
                $totalPaid += $p;
            }

            $pkgPayment = $options['package_payment'] ?? null;
            $pkgAmount = $pkgPayment ? (float) ($pkgPayment['amount'] ?? 0) : 0.0;

            $totalAmount = max(0.0, round($subtotal - $totalDiscount + $pkgAmount, 2));
            $combinedTotalPaid = round($totalPaid + $pkgAmount, 2);
            $balanceDue = max(0.0, round($totalAmount - $combinedTotalPaid, 2));

            $paymentStatus = 'unpaid';
            if ($combinedTotalPaid >= $totalAmount && $totalAmount > 0 && $combinedTotalPaid > 0) {
                $paymentStatus = 'paid';
            } elseif ($combinedTotalPaid > 0) {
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
                    'subtotal' => $subtotal + $pkgAmount,
                    'discount_amount' => $totalDiscount,
                    'tax_amount' => 0.00,
                    'total_amount' => $totalAmount,
                    'amount_paid' => $combinedTotalPaid,
                    'balance_due' => $balanceDue,
                    'notes' => $options['notes'] ?? $visit->clinical_summary,
                    'created_by_user_id' => $actor->id,
                    'finalized_at' => now(),
                ]);
            } else {
                $hasPayments = (float) $invoice->amount_paid > 0
                    || PaymentTransaction::where('tenant_id', $tenantId)
                        ->where('invoice_id', $invoice->id)
                        ->where('action', 'payment')
                        ->exists();

                if ($hasPayments) {
                    return $invoice;
                }

                $invoice->update([
                    'subtotal' => $subtotal + $pkgAmount,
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

            // Create item snapshots from ledger rows
            foreach ($ledgerRows as $row) {
                $lineTotal = max(0.0, round((float) $row->fee - (float) $row->discount_amount, 2));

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
                    'service_name_snapshot' => ($pkgPayment['package_name'] ?? 'Treatment Package') . ' Installment',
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

                PaymentTransaction::create([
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
                    'notes' => 'Recorded at clinical encounter completion',
                    'recorded_at' => now(),
                ]);
            }

            return $invoice;
        });
    }
}

