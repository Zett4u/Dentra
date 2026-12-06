<?php

namespace App\Domains\Billing\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Models\Branch;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\PackagePayment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class RecordPackagePaymentAction
{
    public function __construct(
        protected TenantSequenceService $sequenceService
    ) {}

    /**
     * Record a package installment payment, update package running balance,
     * and generate formal audit-linked invoice and payment transaction records.
     */
    public function execute(
        int $patientPackageId,
        float $amount,
        int $userId,
        string $remarks = '',
        string $paymentMethod = 'cash',
        ?int $visitId = null,
        ?string $idempotencyKey = null
    ): PackagePayment {
        $tenantId = (int) TenantContext::require()->getTenantId();
        $branchId = (int) BranchContext::require()->getBranchId();
        $amount = round($amount, 2);

        if ($amount <= 0.0) {
            throw ValidationException::withMessages([
                'amount' => 'Payment amount must be greater than zero.',
            ]);
        }

        return DB::transaction(function () use ($tenantId, $branchId, $patientPackageId, $amount, $userId, $remarks, $paymentMethod, $visitId, $idempotencyKey) {
            /** @var PatientPackage $patientPackage */
            $patientPackage = PatientPackage::where('tenant_id', $tenantId)
                ->with('package')
                ->lockForUpdate()
                ->findOrFail($patientPackageId);

            if ($patientPackage->status === 'COMPLETED') {
                throw ValidationException::withMessages([
                    'amount' => 'This package is already fully paid.',
                ]);
            }

            if ($patientPackage->status === 'CANCELLED') {
                throw ValidationException::withMessages([
                    'amount' => 'Cannot record payments for a cancelled package.',
                ]);
            }

            if ($patientPackage->status === 'VOIDED') {
                throw ValidationException::withMessages([
                    'amount' => 'Cannot record payments for a voided package.',
                ]);
            }

            if ($patientPackage->status === 'EXPIRED') {
                throw ValidationException::withMessages([
                    'amount' => 'Cannot record payments for an expired package.',
                ]);
            }

            $currentBalance = round((float) $patientPackage->remaining_balance, 2);
            if ($amount > $currentBalance) {
                throw ValidationException::withMessages([
                    'amount' => "Payment amount (₱" . number_format($amount, 2) . ") cannot exceed remaining balance (₱" . number_format($currentBalance, 2) . ").",
                ]);
            }

            // Enforce durable idempotency key check across retries (DB-07 parity)
            $cleanIdempotencyKey = $idempotencyKey !== null ? trim($idempotencyKey) : null;
            if ($cleanIdempotencyKey !== null && $cleanIdempotencyKey !== '') {
                $escapedKey = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $cleanIdempotencyKey);
                $duplicateIdem = PaymentTransaction::where('tenant_id', $tenantId)
                    ->whereRaw("notes LIKE ? ESCAPE '!'", ["%[idempotency:{$escapedKey}]%"])
                    ->exists();
                if ($duplicateIdem) {
                    throw ValidationException::withMessages([
                        'idempotency_key' => "Duplicate package payment submission rejected for idempotency key '{$cleanIdempotencyKey}'.",
                    ]);
                }
            }

            // Rapid duplicate-submission guard (15-second window)
            $recentDuplicate = PackagePayment::where('tenant_id', $tenantId)
                ->where('patient_package_id', $patientPackage->id)
                ->where('recorded_by_user_id', $userId)
                ->where('amount_paid', $amount)
                ->where('status', '!=', 'voided')
                ->where('created_at', '>=', now()->subSeconds(15))
                ->first();

            if ($recentDuplicate) {
                throw ValidationException::withMessages([
                    'amount' => 'Duplicate package payment detected. Please wait before retrying.',
                ]);
            }

            if ($visitId !== null) {
                $visitExists = PatientVisit::where('tenant_id', $tenantId)
                    ->where('id', $visitId)
                    ->where('patient_id', $patientPackage->patient_id)
                    ->exists();
                if (! $visitExists) {
                    throw ValidationException::withMessages([
                        'visit_id' => 'The referenced clinical visit does not exist for this patient in the active clinic.',
                    ]);
                }
            }

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find($branchId);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $newBalance = max(0.00, round($currentBalance - $amount, 2));
            $paymentDate = CarbonImmutable::now($timezone)->toDateString();
            $remarksClean = trim($remarks) !== '' ? trim($remarks) : 'Installment';
            $packageName = $patientPackage->package?->package_name ?? 'Treatment Package';

            // 1. Generate sequential formal invoice and payment records
            $invoiceNumber = $this->sequenceService->generateNextInvoiceNumber($tenantId);
            $paymentNumber = $this->sequenceService->generateNextPaymentNumber($tenantId);

            $invoice = Invoice::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'invoice_number' => $invoiceNumber,
                'patient_id' => $patientPackage->patient_id,
                'doctor_id' => null,
                'visit_id' => $visitId,
                'invoice_status' => 'finalized',
                'payment_status' => 'paid',
                'subtotal' => $amount,
                'discount_amount' => 0.00,
                'tax_amount' => 0.00,
                'total_amount' => $amount,
                'amount_paid' => $amount,
                'balance_due' => 0.00,
                'notes' => "Package Installment: {$packageName} ({$remarksClean})",
                'created_by_user_id' => $userId,
                'finalized_at' => now(),
            ]);

            InvoiceItem::create([
                'tenant_id' => $tenantId,
                'invoice_id' => $invoice->id,
                'source_type' => 'package',
                'source_id' => $patientPackage->id,
                'service_name_snapshot' => "{$packageName} Installment - {$remarksClean}",
                'unit_price_snapshot' => $amount,
                'quantity' => 1,
                'discount_amount' => 0.00,
                'line_total' => $amount,
            ]);

            $paymentTransaction = PaymentTransaction::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'invoice_id' => $invoice->id,
                'payment_number' => $paymentNumber,
                'action' => 'payment',
                'amount' => $amount,
                'payment_method' => $paymentMethod,
                'previous_payment_status' => 'unpaid',
                'new_payment_status' => 'paid',
                'recorded_by_user_id' => $userId,
                'reason' => "Package Installment: {$remarksClean}",
                'notes' => ($cleanIdempotencyKey !== null && $cleanIdempotencyKey !== '') ? "[idempotency:{$cleanIdempotencyKey}]" : null,
                'recorded_at' => now(),
            ]);

            // 2. Create the package payment log
            $payment = PackagePayment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_package_id' => $patientPackage->id,
                'visit_id' => $visitId,
                'invoice_id' => $invoice->id,
                'payment_transaction_id' => $paymentTransaction->id,
                'amount_paid' => $amount,
                'payment_date' => $paymentDate,
                'remarks' => $remarksClean,
                'previous_balance' => $currentBalance,
                'new_balance' => $newBalance,
                'payment_method' => $paymentMethod,
                'status' => 'completed',
                'recorded_by_user_id' => $userId,
            ]);

            // 3. Update Patient Package running balances
            $patientPackage->remaining_balance = $newBalance;
            $patientPackage->amount_paid = round((float)$patientPackage->amount_paid + $amount, 2);
            if ($newBalance <= 0.001) {
                $patientPackage->status = 'COMPLETED';
                $patientPackage->completed_at = now();
            }
            $patientPackage->save();

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: $userId,
                action: 'billing.package_payment.recorded',
                tenantId: $tenantId,
                resourceType: 'package_payment',
                resourceId: (int) $payment->id,
                context: [
                    'branch_id' => $branchId,
                    'patient_id' => (int) $patientPackage->patient_id,
                    'patient_package_id' => (int) $patientPackage->id,
                    'invoice_id' => (int) $invoice->id,
                    'amount' => $amount,
                    'new_balance' => $newBalance,
                ]
            );

            $patientPackage->loadMissing('patient');
            $patientName = $patientPackage->patient
                ? (trim("{$patientPackage->patient->first_name} {$patientPackage->patient->last_name}") ?: 'Patient')
                : 'Patient';

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchBillingEvent(
                tenantId: $tenantId,
                branchId: (int) $branchId,
                invoiceId: (int) $invoice->id,
                patientId: (int) $patientPackage->patient_id,
                patientName: $patientName,
                eventType: 'billing.payment_received',
                invoiceNumber: (string) $invoice->invoice_number,
                amount: (float) $amount,
                actorUserId: (int) $userId,
                paymentTransactionId: (int) $paymentTransaction->id
            );

            return $payment;
        });
    }
}

