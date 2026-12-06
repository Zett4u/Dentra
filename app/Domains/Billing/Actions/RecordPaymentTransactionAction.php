<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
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

        $amount = PatientFinancialSummaryService::fromCents(PatientFinancialSummaryService::toCents($payload['amount'] ?? 0));
        if ($amount <= 0.0) {
            throw new DomainException('Payment amount must be greater than zero.');
        }

        return DB::transaction(function () use ($invoice, $actor, $tenantId, $amount, $payload) {
            // Standardize lock order (PatientVisit -> Invoice -> VisitTreatmentLedger) to prevent deadlocks
            if ($invoice->visit_id) {
                PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $invoice->visit_id)
                    ->lockForUpdate()
                    ->first();
            }

            // Lock invoice
            $lockedInvoice = Invoice::where('tenant_id', $tenantId)
                ->where('id', $invoice->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedInvoice->invoice_status === 'void') {
                throw new DomainException('Cannot post payments to a voided invoice.');
            }

            if ((float) $lockedInvoice->balance_due <= 0.0 || $lockedInvoice->payment_status === 'paid') {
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

            $newStatus = Invoice::resolveCanonicalPaymentStatus(
                (string) $lockedInvoice->invoice_status,
                (float) $lockedInvoice->total_amount,
                $newPaid,
                $lockedInvoice->payment_status
            );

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
                $remainingCents = PatientFinancialSummaryService::toCents($amount);
                $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                    ->where('visit_id', $lockedInvoice->visit_id)
                    ->where('is_deleted', false)
                    ->orderBy('sort_order')
                    ->lockForUpdate()
                    ->get();

                $posAuditReason = trim((string) ($payload['reason'] ?? "POS Payment {$paymentNumber}"));
                $targetLedgerId = ! empty($payload['target_ledger_id']) ? (int) $payload['target_ledger_id'] : null;

                $orderedRows = $ledgerRows->filter(fn ($r) => strtolower(trim((string) ($r->status ?? ''))) !== 'cancelled');
                if ($targetLedgerId) {
                    $orderedRows = $orderedRows->sortByDesc(fn ($r) => (int) $r->id === $targetLedgerId ? 1 : 0);
                }

                foreach ($orderedRows as $row) {
                    if ($remainingCents <= 0) {
                        break;
                    }
                    $rowFeeCents = max(0, PatientFinancialSummaryService::toCents($row->fee));
                    $rowDiscCents = min($rowFeeCents, max(0, PatientFinancialSummaryService::toCents($row->discount_amount)));
                    $rowNetCents = max(0, $rowFeeCents - $rowDiscCents);
                    $rowPaidCents = max(0, PatientFinancialSummaryService::toCents($row->paid_amount));
                    $rowOutstandingCents = max(0, $rowNetCents - $rowPaidCents);
                    if ($rowOutstandingCents <= 0) {
                        continue;
                    }

                    $appliedCents = min($remainingCents, $rowOutstandingCents);
                    $updatedPaid = PatientFinancialSummaryService::fromCents($rowPaidCents + $appliedCents);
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
                        'old_value' => number_format(PatientFinancialSummaryService::fromCents($rowPaidCents), 2, '.', ''),
                        'new_value' => number_format($updatedPaid, 2, '.', ''),
                        'edit_reason' => $posAuditReason !== '' ? $posAuditReason : "POS Payment {$paymentNumber}",
                        'edited_by_user_id' => (int) $actor->id,
                    ]);

                    $remainingCents -= $appliedCents;
                }

                $visitNetCents = 0;
                $visitPaidCents = 0;
                foreach ($ledgerRows as $r) {
                    if (strtolower(trim((string) ($r->status ?? ''))) === 'cancelled') {
                        continue;
                    }
                    $rf = max(0, PatientFinancialSummaryService::toCents($r->fee));
                    $rd = min($rf, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                    $visitNetCents += max(0, $rf - $rd);
                    $visitPaidCents += max(0, PatientFinancialSummaryService::toCents($r->paid_amount));
                }

                PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $lockedInvoice->visit_id)
                    ->update([
                        'total_billed' => PatientFinancialSummaryService::fromCents($visitNetCents),
                        'total_paid' => PatientFinancialSummaryService::fromCents($visitPaidCents),
                        'balance_due' => PatientFinancialSummaryService::fromCents(max(0, $visitNetCents - $visitPaidCents)),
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

            $freshInvoice = $lockedInvoice->fresh(['items', 'payments', 'patient']);
            $patientName = $freshInvoice?->patient
                ? (trim("{$freshInvoice->patient->first_name} {$freshInvoice->patient->last_name}") ?: 'Patient')
                : 'Patient';

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchBillingEvent(
                tenantId: $tenantId,
                branchId: (int) $lockedInvoice->branch_id,
                invoiceId: (int) $lockedInvoice->id,
                patientId: $lockedInvoice->patient_id ? (int) $lockedInvoice->patient_id : null,
                patientName: $patientName,
                eventType: 'billing.payment_received',
                invoiceNumber: (string) $lockedInvoice->invoice_number,
                amount: (float) $amount,
                actorUserId: (int) $actor->id,
                paymentTransactionId: (int) $transaction->id
            );

            return [
                'success' => true,
                'invoice' => $freshInvoice,
                'payment' => $transaction,
            ];
        });
    }

    /**
     * Reverse a single historical payment transaction via an audited refund entry,
     * recalculating invoice and visit ledger balances without deleting history.
     *
     * @return array{success: bool, invoice: Invoice, reversal: PaymentTransaction}
     */
    public function reverseTransaction(Invoice $invoice, PaymentTransaction $tx, User $actor, string $reason): array
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        if ((int) $invoice->tenant_id !== $tenantId || (int) $tx->tenant_id !== $tenantId || (int) $tx->invoice_id !== (int) $invoice->id) {
            throw new AccessDeniedHttpException('Cross-tenant or mismatched invoice reversal denied.');
        }

        return DB::transaction(function () use ($invoice, $tx, $actor, $tenantId, $reason) {
            if ($invoice->visit_id) {
                PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $invoice->visit_id)
                    ->lockForUpdate()
                    ->first();
            }

            $lockedInvoice = Invoice::where('tenant_id', $tenantId)
                ->where('id', $invoice->id)
                ->lockForUpdate()
                ->firstOrFail();

            if (in_array(strtolower((string) $lockedInvoice->invoice_status), ['void', 'voided'], true)) {
                throw new DomainException('Cannot reverse a payment on a voided invoice.');
            }

            $lockedTx = PaymentTransaction::where('tenant_id', $tenantId)
                ->where('invoice_id', $lockedInvoice->id)
                ->where('id', $tx->id)
                ->lockForUpdate()
                ->firstOrFail();

            if (($lockedTx->action ?? 'payment') !== 'payment') {
                throw new DomainException('Only recorded payment transactions can be reversed.');
            }

            $reversalRef = 'REV-' . $lockedTx->payment_number;
            $alreadyReversed = PaymentTransaction::where('tenant_id', $tenantId)
                ->where('invoice_id', $lockedInvoice->id)
                ->where('reference_number', $reversalRef)
                ->whereIn('action', ['refund', 'void'])
                ->exists();

            if ($alreadyReversed) {
                throw new DomainException("Payment transaction '{$lockedTx->payment_number}' has already been reversed.");
            }

            $reverseCents = max(0, PatientFinancialSummaryService::toCents($lockedTx->amount));
            $currentPaidCents = max(0, PatientFinancialSummaryService::toCents($lockedInvoice->amount_paid));
            $totalCents = max(0, PatientFinancialSummaryService::toCents($lockedInvoice->total_amount));
            $newPaidCents = max(0, $currentPaidCents - $reverseCents);
            $newBalanceCents = max(0, $totalCents - $newPaidCents);
            $previousStatus = (string) ($lockedInvoice->payment_status ?: 'unpaid');
            $newStatus = $newPaidCents > $totalCents && $newPaidCents > 0
                ? 'credit'
                : ($newPaidCents <= 0
                    ? 'unpaid'
                    : ($newPaidCents >= $totalCents && $totalCents > 0 ? 'paid' : 'partial'));

            $reversalNumber = $this->sequenceService->nextNumber($tenantId, 'payment');
            $reversal = PaymentTransaction::create([
                'tenant_id' => $tenantId,
                'branch_id' => $lockedInvoice->branch_id,
                'invoice_id' => $lockedInvoice->id,
                'payment_number' => $reversalNumber,
                'action' => 'refund',
                'amount' => PatientFinancialSummaryService::fromCents($reverseCents),
                'payment_method' => $lockedTx->payment_method ?: 'other',
                'reference_number' => $reversalRef,
                'previous_payment_status' => $previousStatus,
                'new_payment_status' => $newStatus,
                'recorded_by_user_id' => $actor->id,
                'reason' => $reason,
                'notes' => "Reversal of {$lockedTx->payment_number}: {$reason}",
                'recorded_at' => now(),
            ]);

            $lockedInvoice->update([
                'amount_paid' => PatientFinancialSummaryService::fromCents($newPaidCents),
                'balance_due' => PatientFinancialSummaryService::fromCents($newBalanceCents),
                'payment_status' => $newStatus,
            ]);

            $hasServiceItems = $lockedInvoice->visit_id
                ? InvoiceItem::where('tenant_id', $tenantId)
                    ->where('invoice_id', $lockedInvoice->id)
                    ->where('source_type', 'service')
                    ->exists()
                : false;

            if ($lockedInvoice->visit_id && $hasServiceItems) {
                $remainingToReverseCents = $reverseCents;
                $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                    ->where('visit_id', $lockedInvoice->visit_id)
                    ->where('is_deleted', false)
                    ->orderByDesc('sort_order')
                    ->orderByDesc('id')
                    ->lockForUpdate()
                    ->get();

                foreach ($ledgerRows as $row) {
                    if ($remainingToReverseCents <= 0) {
                        break;
                    }
                    $rowPaidCents = max(0, PatientFinancialSummaryService::toCents($row->paid_amount));
                    if ($rowPaidCents <= 0) {
                        continue;
                    }
                    $deductCents = min($remainingToReverseCents, $rowPaidCents);
                    $updatedPaid = PatientFinancialSummaryService::fromCents($rowPaidCents - $deductCents);
                    $row->update(['paid_amount' => $updatedPaid]);

                    LedgerEditLog::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => (int) ($row->branch_id ?: $lockedInvoice->branch_id),
                        'ledger_id' => (int) $row->id,
                        'visit_id' => (int) $lockedInvoice->visit_id,
                        'patient_id' => (int) $lockedInvoice->patient_id,
                        'doctor_id' => (int) ($row->doctor_id ?: $lockedInvoice->doctor_id ?: $actor->id),
                        'field_changed' => 'paid_amount',
                        'old_value' => number_format(PatientFinancialSummaryService::fromCents($rowPaidCents), 2, '.', ''),
                        'new_value' => number_format($updatedPaid, 2, '.', ''),
                        'edit_reason' => "Payment Reversal {$reversalNumber} ({$lockedTx->payment_number}): {$reason}",
                        'edited_by_user_id' => (int) $actor->id,
                    ]);

                    $remainingToReverseCents -= $deductCents;
                }

                $visitNetCents = 0;
                $visitPaidCents = 0;
                foreach ($ledgerRows as $r) {
                    if (strtolower(trim((string) ($r->status ?? ''))) === 'cancelled') {
                        continue;
                    }
                    $rf = max(0, PatientFinancialSummaryService::toCents($r->fee));
                    $rd = min($rf, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                    $visitNetCents += max(0, $rf - $rd);
                    $visitPaidCents += max(0, PatientFinancialSummaryService::toCents($r->paid_amount));
                }

                PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $lockedInvoice->visit_id)
                    ->update([
                        'total_billed' => PatientFinancialSummaryService::fromCents($visitNetCents),
                        'total_paid' => PatientFinancialSummaryService::fromCents($visitPaidCents),
                        'balance_due' => PatientFinancialSummaryService::fromCents(max(0, $visitNetCents - $visitPaidCents)),
                    ]);
            }

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'billing.payment.reversed',
                tenantId: $tenantId,
                resourceType: 'invoice',
                resourceId: (int) $lockedInvoice->id,
                context: [
                    'branch_id' => (int) $lockedInvoice->branch_id,
                    'patient_id' => (int) $lockedInvoice->patient_id,
                    'reversed_payment_id' => (int) $lockedTx->id,
                    'reversed_payment_number' => $lockedTx->payment_number,
                    'reversal_id' => (int) $reversal->id,
                    'reversal_number' => $reversalNumber,
                    'amount' => PatientFinancialSummaryService::fromCents($reverseCents),
                    'new_payment_status' => $newStatus,
                    'balance_due' => PatientFinancialSummaryService::fromCents($newBalanceCents),
                    'reason' => $reason,
                ]
            );

            $freshReversedInvoice = $lockedInvoice->fresh(['items', 'payments', 'patient']);
            $reversedPatientName = $freshReversedInvoice?->patient
                ? (trim("{$freshReversedInvoice->patient->first_name} {$freshReversedInvoice->patient->last_name}") ?: 'Patient')
                : 'Patient';

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchBillingEvent(
                tenantId: $tenantId,
                branchId: (int) $lockedInvoice->branch_id,
                invoiceId: (int) $lockedInvoice->id,
                patientId: $lockedInvoice->patient_id ? (int) $lockedInvoice->patient_id : null,
                patientName: $reversedPatientName,
                eventType: 'billing.payment_reversed',
                invoiceNumber: (string) $lockedInvoice->invoice_number,
                amount: (float) PatientFinancialSummaryService::fromCents($reverseCents),
                actorUserId: (int) $actor->id,
                paymentTransactionId: (int) $reversal->id
            );

            return [
                'success' => true,
                'invoice' => $freshReversedInvoice,
                'reversal' => $reversal,
            ];
        });
    }
}

