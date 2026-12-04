<?php

namespace App\Domains\Billing\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\PatientPackage;
use App\Services\Audit\SecurityAuditService;
use App\Support\ClinicTimezone;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Manages authoritative patient package membership lifecycle transitions
 * (cancellation, voiding) and auditable membership history construction.
 */
class PatientPackageLifecycleService
{
    public function __construct(
        protected ?SecurityAuditService $auditService = null
    ) {}

    /**
     * Cancel an active patient package membership.
     * Preserves all historical payments, invoices, and completed usage; never issues an automatic refund.
     */
    public function cancel(int $patientPackageId, int $actorUserId, string $reason): PatientPackage
    {
        return $this->transitionLifecycle(
            patientPackageId: $patientPackageId,
            actorUserId: $actorUserId,
            reason: $reason,
            targetStatus: PatientPackage::STATUS_CANCELLED,
            allowedFrom: [PatientPackage::STATUS_ACTIVE],
            auditAction: 'billing.patient_package.cancelled',
        );
    }

    /**
     * Void a mistaken or duplicate patient package enrollment.
     * Preserves all historical financial records and invoices without automatic refunds; blocks future usage.
     */
    public function void(int $patientPackageId, int $actorUserId, string $reason): PatientPackage
    {
        return $this->transitionLifecycle(
            patientPackageId: $patientPackageId,
            actorUserId: $actorUserId,
            reason: $reason,
            targetStatus: PatientPackage::STATUS_VOIDED,
            allowedFrom: [PatientPackage::STATUS_ACTIVE, PatientPackage::STATUS_COMPLETED],
            auditAction: 'billing.patient_package.voided',
        );
    }

    /**
     * Execute a locked transactional status transition with strict validation and audit logging.
     *
     * @param  array<int, string>  $allowedFrom
     */
    private function transitionLifecycle(
        int $patientPackageId,
        int $actorUserId,
        string $reason,
        string $targetStatus,
        array $allowedFrom,
        string $auditAction
    ): PatientPackage {
        $tenantId = (int) TenantContext::require()->getTenantId();
        $branchContext = BranchContext::current();
        $activeBranchId = (int) ($branchContext?->getBranchId() ?? 0);
        $cleanReason = trim($reason);

        if (mb_strlen($cleanReason) < 3) {
            throw ValidationException::withMessages([
                'reason' => 'A descriptive reason of at least 3 characters is required.',
            ]);
        }

        return DB::transaction(function () use (
            $tenantId,
            $activeBranchId,
            $patientPackageId,
            $actorUserId,
            $cleanReason,
            $targetStatus,
            $allowedFrom,
            $auditAction
        ) {
            /** @var PatientPackage $package */
            $package = PatientPackage::where('tenant_id', $tenantId)
                ->with(['package', 'patient'])
                ->lockForUpdate()
                ->findOrFail($patientPackageId);

            $currentStatus = strtoupper(trim((string) $package->status));

            if ($currentStatus === $targetStatus) {
                $verb = $targetStatus === PatientPackage::STATUS_VOIDED ? 'voided' : 'cancelled';
                throw ValidationException::withMessages([
                    'status' => "This package membership is already {$verb}.",
                ]);
            }

            if (! in_array($currentStatus, $allowedFrom, true)) {
                $verb = $targetStatus === PatientPackage::STATUS_VOIDED ? 'void' : 'cancel';
                throw ValidationException::withMessages([
                    'status' => "Cannot {$verb} a package membership with status '{$currentStatus}'.",
                ]);
            }

            $now = now();
            if ($targetStatus === PatientPackage::STATUS_VOIDED) {
                $package->status = PatientPackage::STATUS_VOIDED;
                $package->voided_at = $now;
                $package->voided_by_user_id = $actorUserId;
                $package->void_reason = $cleanReason;
            } else {
                $package->status = PatientPackage::STATUS_CANCELLED;
                $package->cancelled_at = $now;
                $package->cancelled_by_user_id = $actorUserId;
                $package->cancellation_reason = $cleanReason;
            }

            // Never zero or delete historical contract_amount, total_payable, amount_paid, or PackagePayment rows.
            $package->save();

            $audit = $this->auditService ?? app(SecurityAuditService::class);
            $audit->logSecurityEvent(
                actorType: 'user',
                actorId: $actorUserId,
                action: $auditAction,
                tenantId: $tenantId,
                resourceType: 'patient_package',
                resourceId: (int) $package->id,
                context: [
                    'branch_id' => $package->branch_id ? (int) $package->branch_id : ($activeBranchId > 0 ? $activeBranchId : null),
                    'patient_id' => (int) $package->patient_id,
                    'package_id' => (int) $package->package_id,
                    'previous_status' => $currentStatus,
                    'new_status' => $targetStatus,
                    'reason' => $cleanReason,
                    'amount_paid_preserved' => round((float) $package->amount_paid, 2),
                    'remaining_balance_at_transition' => round((float) $package->remaining_balance, 2),
                    'refund_issued' => false,
                ]
            );

            return $package->fresh([
                'package',
                'enrolledBy',
                'cancelledBy',
                'voidedBy',
                'payments' => fn ($q) => $q->with(['recordedBy', 'voidedBy', 'invoice', 'paymentTransaction'])->orderByDesc('id'),
            ]);
        });
    }

    /**
     * Build a complete, chronological audit history from relational package and payment records.
     *
     * @param  Collection<int, PatientPackage>  $packages
     * @return array<int, array<string, mixed>>
     */
    public function buildMembershipHistory(Collection $packages): array
    {
        $events = [];

        foreach ($packages as $pkg) {
            $pkgName = (string) ($pkg->package?->package_name ?? 'Treatment Package');
            $enrolledBy = $this->formatActor($pkg->enrolledBy);

            $events[] = [
                'id' => "pkg-enrolled-{$pkg->id}",
                'patient_package_id' => (int) $pkg->id,
                'package_name' => $pkgName,
                'event_type' => 'enrolled',
                'title' => "Enrolled in {$pkgName}",
                'description' => sprintf(
                    'Contract ₱%s • Net Payable ₱%s%s',
                    number_format((float) $pkg->contract_amount, 2),
                    number_format((float) $pkg->total_payable, 2),
                    $pkg->notes ? " • Notes: {$pkg->notes}" : ''
                ),
                'actor_name' => $enrolledBy,
                'occurred_at' => ClinicTimezone::toIso8601($pkg->enrolled_at ?? $pkg->created_at),
                'status' => (string) $pkg->status,
            ];

            foreach ($pkg->payments ?? [] as $pay) {
                $invoiceRef = $pay->invoice?->invoice_number ? "Invoice #{$pay->invoice->invoice_number}" : null;
                $receiptRef = $pay->paymentTransaction?->payment_number ? "Receipt #{$pay->paymentTransaction->payment_number}" : null;
                $refs = implode(' • ', array_filter([$invoiceRef, $receiptRef]));

                $events[] = [
                    'id' => "pkg-payment-{$pay->id}",
                    'patient_package_id' => (int) $pkg->id,
                    'package_name' => $pkgName,
                    'event_type' => 'payment',
                    'title' => sprintf(
                        'Payment Recorded: ₱%s (%s)',
                        number_format((float) $pay->amount_paid, 2),
                        strtoupper((string) $pay->payment_method)
                    ),
                    'description' => trim(
                        ($pay->remarks ?: 'Installment')
                        .($refs ? " • {$refs}" : '')
                        .sprintf(' • Remaining after payment: ₱%s', number_format((float) $pay->new_balance, 2))
                    ),
                    'actor_name' => $this->formatActor($pay->recordedBy, 'Cashier'),
                    'occurred_at' => ClinicTimezone::toIso8601($pay->created_at ?? $pay->payment_date),
                    'status' => (string) $pay->status,
                ];

                if ($pay->status === 'voided' || $pay->voided_at) {
                    $events[] = [
                        'id' => "pkg-payment-voided-{$pay->id}",
                        'patient_package_id' => (int) $pkg->id,
                        'package_name' => $pkgName,
                        'event_type' => 'payment_voided',
                        'title' => sprintf('Payment Voided / Reversed: ₱%s', number_format((float) $pay->amount_paid, 2)),
                        'description' => ($pay->void_reason ? "Reason: {$pay->void_reason}" : 'Linked invoice voided')
                            .($refs ? " • {$refs}" : ''),
                        'actor_name' => $this->formatActor($pay->voidedBy, 'Admin'),
                        'occurred_at' => ClinicTimezone::toIso8601($pay->voided_at ?? $pay->updated_at),
                        'status' => 'voided',
                    ];
                }
            }

            if ($pkg->completed_at) {
                $events[] = [
                    'id' => "pkg-completed-{$pkg->id}",
                    'patient_package_id' => (int) $pkg->id,
                    'package_name' => $pkgName,
                    'event_type' => 'completed',
                    'title' => "Package Completed: {$pkgName}",
                    'description' => sprintf('Total Paid ₱%s of ₱%s contract.', number_format((float) $pkg->amount_paid, 2), number_format((float) $pkg->total_payable, 2)),
                    'actor_name' => 'Billing System',
                    'occurred_at' => ClinicTimezone::toIso8601($pkg->completed_at),
                    'status' => PatientPackage::STATUS_COMPLETED,
                ];
            }

            if ($pkg->cancelled_at || strtoupper((string) $pkg->status) === PatientPackage::STATUS_CANCELLED) {
                $reason = $pkg->cancellation_reason;
                if (! $reason && $pkg->notes && preg_match('/\[Replaced:\s*(.+?)\]/', $pkg->notes, $m)) {
                    $reason = "Superseded by package change: {$m[1]}";
                }
                $events[] = [
                    'id' => "pkg-cancelled-{$pkg->id}",
                    'patient_package_id' => (int) $pkg->id,
                    'package_name' => $pkgName,
                    'event_type' => 'cancelled',
                    'title' => "Membership Cancelled: {$pkgName}",
                    'description' => ($reason ? "Reason: {$reason} • " : '')
                        .sprintf(
                            'Payments preserved: ₱%s • Unpaid balance at cancellation: ₱%s (no automatic refund)',
                            number_format((float) $pkg->amount_paid, 2),
                            number_format((float) $pkg->remaining_balance, 2)
                        ),
                    'actor_name' => $this->formatActor($pkg->cancelledBy),
                    'occurred_at' => ClinicTimezone::toIso8601($pkg->cancelled_at ?? $pkg->updated_at),
                    'status' => PatientPackage::STATUS_CANCELLED,
                ];
            }

            if ($pkg->voided_at || strtoupper((string) $pkg->status) === PatientPackage::STATUS_VOIDED) {
                $events[] = [
                    'id' => "pkg-voided-{$pkg->id}",
                    'patient_package_id' => (int) $pkg->id,
                    'package_name' => $pkgName,
                    'event_type' => 'voided',
                    'title' => "Membership Voided: {$pkgName}",
                    'description' => ($pkg->void_reason ? "Reason: {$pkg->void_reason} • " : '')
                        .sprintf(
                            'Historical payments preserved: ₱%s (separate refund workflow applies if refund needed)',
                            number_format((float) $pkg->amount_paid, 2)
                        ),
                    'actor_name' => $this->formatActor($pkg->voidedBy, 'Admin'),
                    'occurred_at' => ClinicTimezone::toIso8601($pkg->voided_at ?? $pkg->updated_at),
                    'status' => PatientPackage::STATUS_VOIDED,
                ];
            }
        }

        usort($events, static fn (array $a, array $b) => strcmp((string) ($b['occurred_at'] ?? ''), (string) ($a['occurred_at'] ?? '')));

        return $events;
    }

    private function formatActor(mixed $user, string $fallback = 'Clinic Staff'): string
    {
        if (! $user) {
            return $fallback;
        }
        $name = trim(($user->first_name ?? '').' '.($user->last_name ?? ''));

        return $name !== '' ? $name : ($user->name ?? $fallback);
    }
}
