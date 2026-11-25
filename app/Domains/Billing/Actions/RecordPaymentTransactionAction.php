<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use DomainException;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class RecordPaymentTransactionAction
{
    public function __construct(
        protected TenantSequenceService $sequenceService
    ) {}

    /**
     * Record a multi-tender payment transaction against an invoice.
     * Supports Cash, Card, GCash, Bank Transfer.
     * Recalculates running balance and updates payment status.
     *
     * @param Invoice $invoice
     * @param User $actor
     * @param array{
     *     amount: float|int,
     *     payment_method: string,
     *     reference_number?: ?string,
     *     reason?: ?string,
     *     notes?: ?string
     * } $payload
     * @return array{success: bool, invoice: Invoice, payment: PaymentTransaction}
     */
    public function execute(Invoice $invoice, User $actor, array $payload): array
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        if ((int) $invoice->tenant_id !== $tenantId) {
            throw new AccessDeniedHttpException('Cross-tenant payment recording is strictly denied.');
        }

        $amount = round((float) ($payload['amount'] ?? 0), 2);
        if ($amount <= 0.0) {
            throw new DomainException('Payment amount must be greater than zero.');
        }

        return DB::transaction(function () use ($invoice, $actor, $tenantId, $amount, $payload) {
            // Lock invoice
            $lockedInvoice = Invoice::where('tenant_id', $tenantId)
                ->where('id', $invoice->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedInvoice->invoice_status === 'void') {
                throw new DomainException('Cannot post payments to a voided invoice.');
            }

            if ($lockedInvoice->payment_status === 'paid' && (float) $lockedInvoice->balance_due <= 0.0) {
                throw new DomainException('This invoice is already fully paid.');
            }

            $currentBalance = round((float) $lockedInvoice->balance_due, 2);
            if ($amount > $currentBalance) {
                throw new DomainException(sprintf(
                    'Payment amount (₱%s) exceeds outstanding balance (₱%s).',
                    number_format($amount, 2),
                    number_format($currentBalance, 2)
                ));
            }

            // Invariant: Database-backed transaction reference uniqueness across the tenant
            if (! empty($payload['reference_number'])) {
                $ref = trim((string) $payload['reference_number']);
                $refExists = PaymentTransaction::where('tenant_id', $tenantId)
                    ->where('reference_number', $ref)
                    ->exists();

                if ($refExists) {
                    throw new DomainException("Duplicate transaction: Reference number '{$ref}' has already been processed.");
                }
            }

            // Invariant: Database-backed idempotency key check (DB-07: escape LIKE wildcards safely across dialects)
            $idempotencyKey = ! empty($payload['idempotency_key']) ? trim((string) $payload['idempotency_key']) : null;
            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                $escapedKey = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $idempotencyKey);
                $idempotentExists = PaymentTransaction::where('tenant_id', $tenantId)
                    ->where(function ($q) use ($idempotencyKey, $escapedKey) {
                        $q->where('reference_number', $idempotencyKey)
                            ->orWhereRaw("notes LIKE ? ESCAPE '!'", ["%[idempotency:{$escapedKey}]%"]);
                    })
                    ->exists();

                if ($idempotentExists) {
                    throw new DomainException("Duplicate payment submission rejected for idempotency key '{$idempotencyKey}'.");
                }
            }

            // Invariant: Anti-duplicate check to reject rapid double-clicks or repeated submissions on same invoice
            $recentDuplicate = PaymentTransaction::where('tenant_id', $tenantId)
                ->where('invoice_id', $lockedInvoice->id)
                ->where('action', 'payment')
                ->where('recorded_by_user_id', $actor->id)
                ->where('amount', $amount)
                ->where('created_at', '>=', now()->subSeconds(15))
                ->first();

            if ($recentDuplicate) {
                throw new DomainException('Duplicate payment transaction detected. Please wait before retrying.');
            }

            $previousStatus = $lockedInvoice->payment_status;
            $newPaid = round((float) $lockedInvoice->amount_paid + $amount, 2);
            $newBalance = max(0.0, round((float) $lockedInvoice->total_amount - $newPaid, 2));

            $newStatus = ($newBalance <= 0.0) ? 'paid' : 'partial';

            $paymentNumber = $this->sequenceService->nextNumber($tenantId, 'payment');
            $method = strtolower((string) ($payload['payment_method'] ?? 'cash'));
            if (! in_array($method, ['cash', 'card', 'gcash', 'bank_transfer', 'other'], true)) {
                $method = 'cash';
            }

            $notes = $payload['notes'] ?? null;
            if ($idempotencyKey) {
                $notes = trim(($notes ? $notes . ' ' : '') . "[idempotency:{$idempotencyKey}]");
            }

            $transaction = PaymentTransaction::create([
                'tenant_id' => $tenantId,
                'branch_id' => $lockedInvoice->branch_id,
                'invoice_id' => $lockedInvoice->id,
                'payment_number' => $paymentNumber,
                'action' => 'payment',
                'amount' => $amount,
                'payment_method' => $method,
                'reference_number' => $payload['reference_number'] ?? null,
                'previous_payment_status' => $previousStatus,
                'new_payment_status' => $newStatus,
                'recorded_by_user_id' => $actor->id,
                'reason' => $payload['reason'] ?? 'Point of Sale (POS) Payment',
                'notes' => $notes,
                'recorded_at' => now(),
            ]);

            $lockedInvoice->update([
                'amount_paid' => $newPaid,
                'balance_due' => $newBalance,
                'payment_status' => $newStatus,
            ]);

            // Sync payment settlement back to linked Digital Index Card (VisitTreatmentLedger) rows
            // only when this invoice contains clinical service items (never for package-only invoices).
            $hasServiceItems = $lockedInvoice->visit_id
                ? InvoiceItem::where('tenant_id', $tenantId)
                    ->where('invoice_id', $lockedInvoice->id)
                    ->where('source_type', 'service')
                    ->exists()
                : false;

            if ($lockedInvoice->visit_id && $hasServiceItems) {
                $remainingToApply = $amount;
                $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                    ->where('visit_id', $lockedInvoice->visit_id)
                    ->where('is_deleted', false)
                    ->orderBy('sort_order')
                    ->lockForUpdate()
                    ->get();

                $posAuditReason = trim((string) ($payload['reason'] ?? "POS Payment {$paymentNumber}"));

                foreach ($ledgerRows as $row) {
                    if ($remainingToApply <= 0.001) {
                        break;
                    }
                    $rowFee = round((float) $row->fee, 2);
                    $rowDisc = min($rowFee, max(0.0, round((float) $row->discount_amount, 2)));
                    $rowNet = max(0.0, round($rowFee - $rowDisc, 2));
                    $rowPaid = (float) $row->paid_amount;
                    $rowOutstanding = max(0.0, round($rowNet - $rowPaid, 2));
                    if ($rowOutstanding <= 0.0) {
                        continue;
                    }

                    $applied = min($remainingToApply, $rowOutstanding);
                    $updatedPaid = round($rowPaid + $applied, 2);
                    $row->update([
                        'paid_amount' => $updatedPaid,
                    ]);

                    LedgerEditLog::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => (int) ($row->branch_id ?: $lockedInvoice->branch_id),
                        'ledger_id' => (int) $row->id,
                        'visit_id' => (int) $lockedInvoice->visit_id,
                        'patient_id' => (int) $lockedInvoice->patient_id,
                        'doctor_id' => (int) ($row->doctor_id ?: $lockedInvoice->doctor_id ?: $actor->id),
                        'field_changed' => 'paid_amount',
                        'old_value' => number_format($rowPaid, 2, '.', ''),
                        'new_value' => number_format($updatedPaid, 2, '.', ''),
                        'edit_reason' => $posAuditReason !== '' ? $posAuditReason : "POS Payment {$paymentNumber}",
                        'edited_by_user_id' => (int) $actor->id,
                    ]);

                    $remainingToApply = round($remainingToApply - $applied, 2);
                }

                $visitNet = 0.0;
                $visitPaid = 0.0;
                foreach ($ledgerRows as $r) {
                    $rf = round((float) $r->fee, 2);
                    $rd = min($rf, max(0.0, round((float) $r->discount_amount, 2)));
                    $visitNet += max(0.0, round($rf - $rd, 2));
                    $visitPaid += round((float) $r->paid_amount, 2);
                }
                $visitNet = round($visitNet, 2);
                $visitPaid = round($visitPaid, 2);

                \App\Models\PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $lockedInvoice->visit_id)
                    ->update([
                        'total_paid' => $visitPaid,
                        'balance_due' => max(0.0, round($visitNet - $visitPaid, 2)),
                    ]);
            }

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'billing.payment.recorded',
                tenantId: $tenantId,
                resourceType: 'invoice',
                resourceId: (int) $lockedInvoice->id,
                context: [
                    'branch_id' => (int) $lockedInvoice->branch_id,
                    'patient_id' => (int) $lockedInvoice->patient_id,
                    'payment_id' => (int) $transaction->id,
                    'payment_number' => $paymentNumber,
                    'amount' => $amount,
                    'payment_method' => $method,
                    'previous_payment_status' => $previousStatus,
                    'new_payment_status' => $newStatus,
                    'balance_due' => $newBalance,
                ]
            );

            return [
                'success' => true,
                'invoice' => $lockedInvoice->fresh(['items', 'payments', 'patient']),
                'payment' => $transaction,
            ];
        });
    }
}

