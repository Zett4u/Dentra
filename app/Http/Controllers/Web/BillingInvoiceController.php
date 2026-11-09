<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Invoice;
use App\Models\PackagePayment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class BillingInvoiceController extends Controller
{
    public function __construct(
        protected CreateInvoiceFromVisitAction $createInvoiceAction,
        protected RecordPaymentTransactionAction $recordPaymentAction,
        protected TransactionalEmailService $emailService,
        protected SecurityAuditService $auditService,
        protected TenantSequenceService $sequenceService,
    ) {}

    /**
     * Render the Clinic Billing, Payments & Receipts Hub (/app/billing).
     */
    public function index(Request $request): InertiaResponse|JsonResponse|StreamedResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

        // Enforce plan entitlement gating: Billing hub requires clinic_billing
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if ($effectiveAccess->getPlanCode() === 'clinic-starter' || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic billing and invoicing require a Pro subscription.');
        }

        $branchId = (int) (BranchContext::current()?->getBranchId() ?? 0);
        $user = $request->user();

        $tenant = Tenant::findOrFail($tenantId);
        $branch = $branchId > 0
            ? Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first()
            : Branch::where('tenant_id', $tenantId)->orderBy('id')->first();
        $resolvedBranchId = (int) ($branch?->id ?? 1);

        $statusFilter = (string) $request->query('status', 'all');
        $sourceFilter = (string) $request->query('source', 'all');
        $searchQuery = trim((string) $request->query('search', ''));
        $fromDate = $request->query('from_date');
        $toDate = $request->query('to_date');

        $invoicesQuery = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $resolvedBranchId)
            ->with(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch'])
            ->orderByDesc('id');

        if ($statusFilter === 'unpaid') {
            $invoicesQuery->where('invoice_status', '!=', 'void')->whereIn('payment_status', ['unpaid', 'partial']);
        } elseif ($statusFilter === 'paid') {
            $invoicesQuery->where('invoice_status', '!=', 'void')->where('payment_status', 'paid');
        } elseif ($statusFilter === 'void') {
            $invoicesQuery->where('invoice_status', 'void');
        }

        if ($sourceFilter === 'clinical') {
            $invoicesQuery->where(function ($q) {
                $q->whereNotNull('visit_id')
                  ->orWhereHas('items', fn ($iq) => $iq->where('source_type', '!=', 'package'));
            });
        } elseif ($sourceFilter === 'package') {
            $invoicesQuery->whereHas('items', fn ($iq) => $iq->where('source_type', 'package'));
        }

        if (!empty($fromDate)) {
            $invoicesQuery->whereDate('created_at', '>=', $fromDate);
        }
        if (!empty($toDate)) {
            $invoicesQuery->whereDate('created_at', '<=', $toDate);
        }

        if ($request->query('export') === 'csv') {
            $exportInvoices = $invoicesQuery->get()->map(fn (Invoice $inv) => $this->transformInvoice($inv));
            $headers = [
                'Content-Type' => 'text/csv',
                'Content-Disposition' => 'attachment; filename="billing-invoices-export-' . now()->format('Y-m-d') . '.csv"',
            ];
            $callback = function () use ($exportInvoices) {
                $sanitizeCell = static function (mixed $value): string {
                    $str = (string) $value;
                    if ($str !== '' && in_array($str[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
                        return "'" . $str;
                    }
                    return $str;
                };

                $file = fopen('php://output', 'w');
                fputcsv($file, ['Invoice Number', 'Patient', 'Chart #', 'Date', 'Total', 'Paid', 'Balance', 'Status', 'Source']);
                foreach ($exportInvoices as $inv) {
                    fputcsv($file, [
                        $sanitizeCell($inv['invoice_number']),
                        $sanitizeCell($inv['patient_name']),
                        $sanitizeCell($inv['patient_chart_number']),
                        $sanitizeCell($inv['issued_at'] ?? ''),
                        $sanitizeCell(number_format($inv['total'], 2, '.', '')),
                        $sanitizeCell(number_format($inv['total_paid'], 2, '.', '')),
                        $sanitizeCell(number_format($inv['balance_due'], 2, '.', '')),
                        $sanitizeCell($inv['invoice_status'] === 'void' ? 'VOID' : strtoupper($inv['payment_status'])),
                        $sanitizeCell(strtoupper($inv['source'] ?? 'CLINICAL')),
                    ]);
                }
                fclose($file);
            };
            return response()->stream($callback, 200, $headers);
        }

        $invoices = $invoicesQuery->limit(150)->get()->map(fn (Invoice $inv) => $this->transformInvoice($inv))->values();

        if ($searchQuery !== '') {
            $needle = mb_strtolower($searchQuery);
            $invoices = $invoices->filter(function (array $inv) use ($needle) {
                return str_contains(mb_strtolower($inv['invoice_number']), $needle)
                    || str_contains(mb_strtolower($inv['patient_name']), $needle)
                    || str_contains(mb_strtolower($inv['doctor_name']), $needle);
            })->values();
        }

        $allBranchInvoices = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $resolvedBranchId)
            ->get();

        $activeInvoices = $allBranchInvoices->where('invoice_status', '!=', 'void');
        $summary = [
            'total_billed' => round((float) $activeInvoices->sum('total_amount'), 2),
            'total_collected' => round((float) $activeInvoices->sum('amount_paid'), 2),
            'total_outstanding' => round((float) $activeInvoices->sum('balance_due'), 2),
            'unpaid_count' => $activeInvoices->whereIn('payment_status', ['unpaid', 'partial'])->count(),
            'paid_count' => $activeInvoices->where('payment_status', 'paid')->count(),
            'void_count' => $allBranchInvoices->where('invoice_status', 'void')->count(),
        ];

        $membership = $user?->getActiveTenantMembership($tenantId);
        $role = $membership?->role ?? $user?->role ?? 'staff';
        $isAdmin = in_array($role, ['org_owner', 'admin', 'branch_admin'], true);
        $isReadOnly = $effectiveAccess->isReadOnly();
        $capabilityResolver = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class);
        $canRecordPayment = ! $isReadOnly && ($user ? $capabilityResolver->can($user, 'billing.process_payment', TenantContext::current(), BranchContext::current()) : false);
        $canSendReceipt = ! $isReadOnly && ($canRecordPayment || ($user ? $capabilityResolver->can($user, 'billing.write', TenantContext::current(), BranchContext::current()) : false));
        $canVoidInvoice = ! $isReadOnly && $isAdmin;

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'summary' => $summary,
                'invoices' => $invoices,
                'statusFilter' => $statusFilter,
                'sourceFilter' => $sourceFilter,
                'fromDate' => $fromDate,
                'toDate' => $toDate,
                'isReadOnly' => $isReadOnly,
                'canRecordPayment' => $canRecordPayment,
                'canSendReceipt' => $canSendReceipt,
                'canVoidInvoice' => $canVoidInvoice,
            ]);
        }

        return Inertia::render('Billing/Index', [
            'summary' => $summary,
            'invoices' => $invoices,
            'statusFilter' => $statusFilter,
            'sourceFilter' => $sourceFilter,
            'searchQuery' => $searchQuery,
            'fromDate' => $fromDate,
            'toDate' => $toDate,
            'isAdmin' => $isAdmin,
            'isReadOnly' => $isReadOnly,
            'canRecordPayment' => $canRecordPayment,
            'canSendReceipt' => $canSendReceipt,
            'canVoidInvoice' => $canVoidInvoice,
        ]);
    }

    /**
     * Retrieve an invoice with itemized lines, payments history, and balance due.
     */
    public function show(Request $request, int $invoiceId): JsonResponse|InertiaResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if ($effectiveAccess->getPlanCode() === 'clinic-starter' || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic billing and invoicing require a Pro subscription.');
        }

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->with(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch'])
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $transformed = $this->transformInvoice($invoice);
        $isReadOnly = $effectiveAccess->isReadOnly();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invoice' => $transformed,
                'isReadOnly' => $isReadOnly,
            ]);
        }

        return Inertia::render('Billing/InvoiceShow', [
            'invoice' => $transformed,
            'isReadOnly' => $isReadOnly,
        ]);
    }

    /**
     * Generate or recalculate an official invoice from an encounter's treatment ledger.
     */
    public function generateFromVisit(Request $request, int $visitId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $visit = PatientVisit::where('tenant_id', $tenantId)
            ->where('id', $visitId)
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Patient visit encounter not found.');
        }

        $user = $request->user();
        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        $invoice = $this->createInvoiceAction->execute($visit, $user, [
            'notes' => $request->input('notes'),
            'payment_method' => $request->input('payment_method', 'cash'),
            'reference_number' => $request->input('reference_number'),
        ]);

        return response()->json([
            'success' => true,
            'invoice' => $this->transformInvoice($invoice->load(['items', 'payments', 'patient', 'doctor'])),
            'message' => "Invoice {$invoice->invoice_number} successfully compiled.",
        ]);
    }

    /**
     * Post a multi-tender payment against an invoice (POS / Reception settlement).
     */
    public function recordPayment(Request $request, int $invoiceId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $user = $request->user();
        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        $request->validate([
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'required|string|in:cash,card,gcash,bank_transfer,other',
            'reference_number' => 'nullable|string|max:100',
            'reason' => 'nullable|string|max:255',
            'notes' => 'nullable|string',
        ]);

        $result = $this->recordPaymentAction->execute($invoice, $user, [
            'amount' => (float) $request->input('amount'),
            'payment_method' => (string) $request->input('payment_method'),
            'reference_number' => $request->input('reference_number'),
            'reason' => $request->input('reason', 'Front Desk POS Settlement'),
            'notes' => $request->input('notes'),
            'idempotency_key' => $request->input('idempotency_key') ?? $request->header('Idempotency-Key'),
        ]);

        $emailDeliveryStatus = null;
        if ($request->boolean('send_receipt_email') && $result['invoice']->patient) {
            try {
                $delivery = $this->emailService->dispatchPaymentReceiptEmail(
                    $result['invoice']->load(['items', 'patient']),
                    $result['payment'],
                    (int) $user->id
                );
                $emailDeliveryStatus = $delivery?->status;
            } catch (\Throwable) {
                $emailDeliveryStatus = 'failed';
            }
        }

        return response()->json([
            'success' => true,
            'invoice' => $this->transformInvoice($result['invoice']),
            'payment' => [
                'id' => $result['payment']->id,
                'payment_number' => $result['payment']->payment_number,
                'amount' => (float) $result['payment']->amount,
                'payment_method' => $result['payment']->payment_method,
                'reference_number' => $result['payment']->reference_number,
                'new_payment_status' => $result['payment']->new_payment_status,
                'recorded_at' => $result['payment']->recorded_at?->toIso8601String(),
                'email_delivery_status' => $emailDeliveryStatus,
            ],
            'message' => "Payment of ₱" . number_format((float) $result['payment']->amount, 2) . " recorded successfully.",
        ]);
    }

    /**
     * Void or refund an invoice (Admin / Org Owner authorization required).
     * Records an immutable void/refund audit trail entry and prevents silent destructive edits.
     */
    public function voidInvoice(Request $request, int $invoiceId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);
        $user = $request->user();

        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        $membership = $user->getActiveTenantMembership($tenantId);
        $role = $membership?->role ?? $user->role ?? 'staff';
        if (! in_array($role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'ADMINISTRATIVE_APPROVAL_REQUIRED: Only Clinic Administrators or Organization Owners can void or refund an official invoice.');
        }

        $validated = $request->validate([
            'reason' => 'required|string|min:5|max:255',
            'action_type' => 'nullable|string|in:void,refund',
        ]);

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        if ($invoice->invoice_status === 'void') {
            return response()->json([
                'success' => false,
                'message' => 'Invoice is already voided.',
            ], 422);
        }

        $actionType = $validated['action_type'] ?? ((float) $invoice->amount_paid > 0 ? 'refund' : 'void');

        $updatedInvoice = DB::transaction(function () use ($invoice, $tenantId, $user, $validated, $actionType) {
            $lockedInvoice = Invoice::where('tenant_id', $tenantId)
                ->where('id', $invoice->id)
                ->lockForUpdate()
                ->firstOrFail();

            $prevPaymentStatus = $lockedInvoice->payment_status;
            $refundAmount = (float) $lockedInvoice->amount_paid;

            $txNumber = $this->sequenceService->nextNumber($tenantId, 'payment');
            PaymentTransaction::create([
                'tenant_id' => $tenantId,
                'branch_id' => $lockedInvoice->branch_id,
                'invoice_id' => $lockedInvoice->id,
                'payment_number' => $txNumber,
                'action' => $actionType,
                'amount' => $refundAmount,
                'payment_method' => 'other',
                'reference_number' => 'VOID-' . $lockedInvoice->invoice_number,
                'previous_payment_status' => $prevPaymentStatus,
                'new_payment_status' => 'void',
                'recorded_by_user_id' => $user->id,
                'reason' => $validated['reason'],
                'notes' => "Administrative {$actionType} authorized by {$user->name}: {$validated['reason']}",
                'recorded_at' => now(),
            ]);

            $lockedInvoice->update([
                'invoice_status' => 'void',
                'payment_status' => 'void',
                'balance_due' => 0.00,
                'voided_at' => now(),
                'notes' => trim(($lockedInvoice->notes ? $lockedInvoice->notes . "\n" : '') . "[VOIDED by {$user->name}: {$validated['reason']}]"),
            ]);

            // If this invoice was linked to a package payment, void the package payment and restore the package balance
            $packagePayment = PackagePayment::where('tenant_id', $tenantId)
                ->where('invoice_id', $lockedInvoice->id)
                ->first();
            if ($packagePayment && $packagePayment->status !== 'voided') {
                $packagePayment->update([
                    'status' => 'voided',
                    'voided_by_user_id' => $user->id,
                    'void_reason' => $validated['reason'],
                    'voided_at' => now(),
                ]);
                $patientPackage = PatientPackage::where('tenant_id', $tenantId)
                    ->where('id', $packagePayment->patient_package_id)
                    ->lockForUpdate()
                    ->first();
                if ($patientPackage) {
                    $patientPackage->amount_paid = max(0.00, round((float) $patientPackage->amount_paid - (float) $packagePayment->amount_paid, 2));
                    $patientPackage->remaining_balance = min((float) $patientPackage->total_payable, round((float) $patientPackage->remaining_balance + (float) $packagePayment->amount_paid, 2));
                    if ($patientPackage->status === 'COMPLETED' && $patientPackage->remaining_balance > 0) {
                        $patientPackage->status = 'ACTIVE';
                        $patientPackage->completed_at = null;
                    }
                    $patientPackage->save();
                }
            }

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: "billing.invoice.{$actionType}",
                tenantId: $tenantId,
                resourceType: 'invoice',
                resourceId: (int) $lockedInvoice->id,
                context: [
                    'branch_id' => (int) $lockedInvoice->branch_id,
                    'patient_id' => (int) $lockedInvoice->patient_id,
                    'invoice_number' => $lockedInvoice->invoice_number,
                    'previous_payment_status' => $prevPaymentStatus,
                    'refund_amount' => $refundAmount,
                    'reason' => $validated['reason'],
                ]
            );

            return $lockedInvoice->fresh(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch']);
        });

        return response()->json([
            'success' => true,
            'invoice' => $this->transformInvoice($updatedInvoice),
            'message' => "Invoice {$updatedInvoice->invoice_number} has been voided with an immutable audit record.",
        ]);
    }

    /**
     * Dispatch an official payment receipt email for an invoice.
     */
    public function emailReceipt(Request $request, int $invoiceId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);
        $user = $request->user();

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->with(['items', 'payments', 'patient', 'doctor', 'branch'])
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $latestPayment = $invoice->payments->first();
        $delivery = $this->emailService->dispatchPaymentReceiptEmail(
            $invoice,
            $latestPayment,
            $user ? (int) $user->id : null
        );

        if (! $delivery) {
            return response()->json([
                'success' => false,
                'message' => 'Patient does not have a valid email address on file.',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'delivery_id' => $delivery->id,
            'delivery_status' => $delivery->status,
            'message' => "Official receipt email dispatched ({$delivery->status}).",
        ]);
    }

    /**
     * Retrieve the billing summary and active invoice for a clinical encounter.
     */
    public function getVisitBillingSummary(Request $request, int $visitId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

        $visit = PatientVisit::where('tenant_id', $tenantId)
            ->where('id', $visitId)
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Patient visit encounter not found.');
        }

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('visit_id', $visitId)
            ->with(['items', 'payments', 'patient', 'doctor'])
            ->first();

        return response()->json([
            'success' => true,
            'visit_id' => $visit->id,
            'invoice' => $invoice ? $this->transformInvoice($invoice) : null,
        ]);
    }

    private function assertBillingWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Billing mutations and transactional emails are disabled while the subscription is in read-only mode.');
        }

        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic billing and invoicing require a Pro subscription.');
        }
    }

    private function transformInvoice(Invoice $inv): array
    {
        $isPackage = $inv->items->contains(fn ($item) => $item->source_type === 'package');
        $source = $isPackage ? 'package' : 'clinical';

        return [
            'id' => (int) $inv->id,
            'invoice_number' => $inv->invoice_number,
            'source' => $source,
            'source_type' => $source,
            'patient_id' => (int) $inv->patient_id,
            'patient_chart_number' => $inv->patient?->chart_number ?? 'N/A',
            'patient_name' => $inv->patient ? "{$inv->patient->first_name} {$inv->patient->last_name}" : 'Patient',
            'patient_email' => $inv->patient ? $this->emailService->resolvePatientEmail($inv->patient) : null,
            'patient_phone' => $inv->patient?->phone,
            'doctor_id' => $inv->doctor_id ? (int) $inv->doctor_id : null,
            'doctor_name' => $inv->doctor ? $inv->doctor->name : 'Attending Dentist',
            'branch_id' => $inv->branch_id ? (int) $inv->branch_id : 1,
            'branch_name' => $inv->branch ? $inv->branch->name : 'Main Branch',
            'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
            'invoice_status' => $inv->invoice_status,
            'payment_status' => $inv->payment_status,
            'subtotal' => (float) $inv->subtotal,
            'discount_amount' => (float) $inv->discount_amount,
            'tax' => (float) $inv->tax_amount,
            'tax_amount' => (float) $inv->tax_amount,
            'total' => (float) $inv->total_amount,
            'total_amount' => (float) $inv->total_amount,
            'total_paid' => (float) $inv->amount_paid,
            'amount_paid' => (float) $inv->amount_paid,
            'balance_due' => (float) $inv->balance_due,
            'notes' => $inv->notes,
            'issued_at' => $inv->issued_at?->toIso8601String() ?? $inv->created_at?->toIso8601String(),
            'finalized_at' => $inv->finalized_at?->toIso8601String(),
            'voided_at' => $inv->voided_at?->toIso8601String(),
            'items' => $inv->items->map(fn ($item) => [
                'id' => (int) $item->id,
                'source_type' => $item->source_type ?? 'service',
                'source_id' => $item->source_id ? (int) $item->source_id : null,
                'description' => $item->service_name_snapshot,
                'service_name' => $item->service_name_snapshot,
                'tooth_number' => $item->tooth_number_snapshot,
                'unit_price' => (float) $item->unit_price_snapshot,
                'quantity' => (int) $item->quantity,
                'discount_amount' => (float) $item->discount_amount,
                'line_total' => (float) $item->line_total,
            ])->values()->all(),
            'payments' => $inv->payments->map(fn ($p) => [
                'id' => (int) $p->id,
                'receipt_number' => $p->payment_number,
                'payment_number' => $p->payment_number,
                'action' => $p->action ?? 'payment',
                'amount' => (float) $p->amount,
                'payment_method' => $p->payment_method,
                'reference_number' => $p->reference_number,
                'recorded_by' => $p->recordedBy?->name ?? 'Staff',
                'recorded_at' => $p->recorded_at?->toIso8601String(),
                'payment_date' => $p->recorded_at?->toIso8601String(),
                'reason' => $p->reason,
            ])->values()->all(),
        ];
    }
}

