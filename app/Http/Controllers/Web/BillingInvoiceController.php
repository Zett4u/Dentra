<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Services\XoftwarePricingClient;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\PackagePayment;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use App\Support\ClinicTimezone;
use App\Support\CsvSanitizer;
use DomainException;
use Illuminate\Http\Exceptions\HttpResponseException;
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
        protected CapabilityResolver $capabilityResolver,
        protected EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Render the Clinic Billing, Payments & Receipts Hub (/app/billing).
     */
    public function index(Request $request): InertiaResponse|JsonResponse|StreamedResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();

        // Enforce plan entitlement gating: Billing hub requires clinic_billing
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);

        $user = $this->assertBillingCapability(
            $request,
            'billing.view',
            'Insufficient capability to view clinic billing.',
            $tenantContext,
            $branchContext
        );

        $validatedDates = $request->validate([
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'to_date' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $branchId = (int) ($branchContext?->getBranchId() ?? 0);

        $tenant = Tenant::findOrFail($tenantId);
        $branch = $branchId > 0
            ? Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first()
            : Branch::where('tenant_id', $tenantId)->orderBy('id')->first();
        $resolvedBranchId = (int) ($branch?->id ?? 0);

        $statusFilter = (string) $request->query('status', 'all');
        $sourceFilter = (string) $request->query('source', 'all');
        $searchQuery = trim((string) $request->query('search', ''));
        $fromDate = $validatedDates['from_date'] ?? null;
        $toDate = $validatedDates['to_date'] ?? null;
        $perPage = max(1, min(100, (int) $request->query('per_page', 100)));

        $invoicesQuery = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $resolvedBranchId);

        if ($statusFilter === 'unpaid') {
            $invoicesQuery->whereNotIn('invoice_status', ['void', 'voided'])
                ->where('balance_due', '>', 0);
        } elseif ($statusFilter === 'partial') {
            $invoicesQuery->whereNotIn('invoice_status', ['void', 'voided'])
                ->where('balance_due', '>', 0)
                ->where('amount_paid', '>', 0);
        } elseif ($statusFilter === 'paid') {
            $invoicesQuery->whereNotIn('invoice_status', ['void', 'voided'])
                ->where('balance_due', '<=', 0)
                ->where(function ($q) {
                    $q->where('total_amount', '>', 0)
                        ->orWhere('invoice_status', 'finalized')
                        ->orWhere('payment_status', 'paid');
                });
        } elseif ($statusFilter === 'void') {
            $invoicesQuery->whereIn('invoice_status', ['void', 'voided']);
        }

        if ($sourceFilter === 'clinical') {
            $invoicesQuery->whereHas('items', fn ($iq) => $iq->where('source_type', 'service'));
        } elseif ($sourceFilter === 'package') {
            $invoicesQuery->whereHas('items', fn ($iq) => $iq->where('source_type', 'package'));
        }

        if ($fromDate !== null && $fromDate !== '') {
            $invoicesQuery->where('created_at', '>=', "{$fromDate} 00:00:00");
        }
        if ($toDate !== null && $toDate !== '') {
            $invoicesQuery->where('created_at', '<=', "{$toDate} 23:59:59");
        }

        if ($searchQuery !== '') {
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($searchQuery));
            $like = "%{$escaped}%";
            $invoicesQuery->where(function ($sq) use ($like) {
                $sq->whereRaw("LOWER(invoice_number) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereHas('patient', function ($pq) use ($like) {
                        $pq->withoutGlobalScopes()
                            ->where(function ($pq2) use ($like) {
                                $pq2->whereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(chart_number) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(CONCAT(first_name, ' ', last_name)) LIKE ? ESCAPE '!'", [$like]);
                            });
                    })
                    ->orWhereHas('doctor', function ($dq) use ($like) {
                        $dq->where(function ($dq2) use ($like) {
                            $dq2->whereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(CONCAT(first_name, ' ', last_name)) LIKE ? ESCAPE '!'", [$like]);
                        });
                    });
            });
        }

        if ($request->query('export') === 'csv') {
            $csvQuery = (clone $invoicesQuery)
                ->with([
                    'patient' => fn ($q) => $q->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->select(['id', 'first_name', 'last_name', 'chart_number']),
                    'items' => fn ($q) => $q->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->select(['id', 'invoice_id', 'source_type']),
                    'payments' => fn ($q) => $q->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->select(['id', 'invoice_id', 'action', 'amount']),
                ]);

            $headers = [
                'Content-Type' => 'text/csv',
                'Content-Disposition' => 'attachment; filename="billing-invoices-export-'.now()->format('Y-m-d').'.csv"',
            ];
            $callback = function () use ($csvQuery, $tenantContext, $branchContext) {
                $previousTenantContext = TenantContext::current();
                $previousBranchContext = BranchContext::current();
                TenantContext::set($tenantContext);
                if ($branchContext !== null) {
                    BranchContext::set($branchContext);
                }

                $file = fopen('php://output', 'w');
                if ($file === false) {
                    $previousTenantContext ? TenantContext::set($previousTenantContext) : TenantContext::clear();
                    $previousBranchContext ? BranchContext::set($previousBranchContext) : BranchContext::clear();

                    return;
                }

                try {
                    fputcsv($file, ['Invoice Number', 'Patient', 'Chart #', 'Date', 'Total', 'Paid', 'Balance', 'Status', 'Source']);

                    foreach ($csvQuery->lazyById(500) as $inv) {
                        /** @var Invoice $inv */
                        $isPackage = $inv->items->contains(fn ($item) => $item->source_type === 'package');
                        $source = $isPackage ? 'PACKAGE' : 'CLINICAL';
                        $patientName = $inv->patient ? trim("{$inv->patient->first_name} {$inv->patient->last_name}") : 'Patient';
                        $issuedAt = \App\Support\ClinicTimezone::toIso8601($inv->issued_at ?? $inv->created_at) ?? '';

                        fputcsv($file, [
                            CsvSanitizer::escapeCell($inv->invoice_number),
                            CsvSanitizer::escapeCell($patientName),
                            CsvSanitizer::escapeCell($inv->patient?->chart_number ?? 'N/A'),
                            CsvSanitizer::escapeCell($issuedAt),
                            CsvSanitizer::escapeCell(number_format((float) $inv->total_amount, 2, '.', '')),
                            CsvSanitizer::escapeCell(number_format((float) $inv->amount_paid, 2, '.', '')),
                            CsvSanitizer::escapeCell(number_format((float) $inv->balance_due, 2, '.', '')),
                            CsvSanitizer::escapeCell(strtoupper($inv->canonicalPaymentStatus())),
                            CsvSanitizer::escapeCell($source),
                        ]);
                    }
                } finally {
                    fclose($file);
                    $previousTenantContext ? TenantContext::set($previousTenantContext) : TenantContext::clear();
                    $previousBranchContext ? BranchContext::set($previousBranchContext) : BranchContext::clear();
                }
            };

            return response()->stream($callback, 200, $headers);
        }

        $invoices = (clone $invoicesQuery)
            ->with(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch'])
            ->orderByDesc('id')
            ->limit($perPage)
            ->get()
            ->map(fn (Invoice $inv) => $this->transformInvoice($inv))
            ->values();

        $branchInvoices = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $resolvedBranchId)
            ->with(['payments' => fn ($q) => $q->select('id', 'invoice_id', 'action', 'amount')])
            ->get(['id', 'invoice_status', 'payment_status', 'total_amount', 'amount_paid']);

        $totalBilledC = 0;
        $totalCollectedC = 0;
        $totalOutstandingC = 0;
        $unpaidCount = 0;
        $paidCount = 0;
        $voidCount = 0;

        foreach ($branchInvoices as $bInv) {
            $isVoid = in_array(strtolower((string) $bInv->invoice_status), ['void', 'voided'], true);
            if ($isVoid) {
                $voidCount++;
                continue;
            }
            $tot = round((float) $bInv->total_amount, 2);
            $paid = $bInv->resolvedVerifiedPaid();
            $due = max(0.0, round($tot - $paid, 2));
            $canonSt = Invoice::resolveCanonicalPaymentStatus((string) $bInv->invoice_status, $tot, $paid, (string) $bInv->payment_status);

            $totalBilledC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($tot);
            $totalCollectedC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($paid);
            $totalOutstandingC += \App\Domains\Billing\Services\PatientFinancialSummaryService::toCents($due);

            if ($due > 0.009 || in_array($canonSt, ['unpaid', 'partial'], true)) {
                $unpaidCount++;
            } else {
                $paidCount++;
            }
        }

        $summary = [
            'total_billed' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($totalBilledC),
            'total_collected' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($totalCollectedC),
            'total_outstanding' => \App\Domains\Billing\Services\PatientFinancialSummaryService::fromCents($totalOutstandingC),
            'unpaid_count' => $unpaidCount,
            'paid_count' => $paidCount,
            'void_count' => $voidCount,
        ];

        $packagesQuery = PatientPackage::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where(function ($q) use ($resolvedBranchId, $tenantId) {
                $q->where('branch_id', $resolvedBranchId)
                    ->orWhere(function ($q2) use ($resolvedBranchId, $tenantId) {
                        $q2->whereNull('branch_id')
                            ->whereHas('patient', function ($pq) use ($resolvedBranchId, $tenantId) {
                                $pq->withoutGlobalScopes()
                                    ->where(function ($pq2) use ($resolvedBranchId, $tenantId) {
                                        $pq2->whereHas('branchAssignments', fn ($ba) => $ba->withoutGlobalScopes()->where('tenant_id', $tenantId)->where('branch_id', $resolvedBranchId))
                                            ->orWhereDoesntHave('branchAssignments', fn ($ba) => $ba->withoutGlobalScopes()->where('tenant_id', $tenantId));
                                    });
                            });
                    });
            });

        if ($searchQuery !== '') {
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($searchQuery));
            $like = "%{$escaped}%";
            $packagesQuery->where(function ($sq) use ($like) {
                $sq->whereHas('patient', function ($pq) use ($like) {
                    $pq->withoutGlobalScopes()
                        ->where(function ($pq2) use ($like) {
                            $pq2->whereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(chart_number) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(CONCAT(first_name, ' ', last_name)) LIKE ? ESCAPE '!'", [$like]);
                        });
                })->orWhereHas('package', function ($pkq) use ($like) {
                    $pkq->withoutGlobalScopes()
                        ->whereRaw("LOWER(package_name) LIKE ? ESCAPE '!'", [$like]);
                });
            });
        }

        $pkgSummaryRow = (clone $packagesQuery)
            ->selectRaw("
                COUNT(*) as showing_count,
                COALESCE(SUM(CASE WHEN status = 'ACTIVE' THEN remaining_balance ELSE 0 END), 0) as active_balance
            ")
            ->first();

        $packageSummary = [
            'showing_count' => (int) ($pkgSummaryRow->showing_count ?? 0),
            'active_balance' => round((float) ($pkgSummaryRow->active_balance ?? 0), 2),
        ];

        $enrolledPackages = (clone $packagesQuery)
            ->with([
                'patient:id,first_name,last_name,chart_number',
                'package:id,package_name',
            ])
            ->withMax(['payments as last_payment_date_max' => fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $tenantId)->where(fn ($sq) => $sq->whereNull('status')->orWhereNotIn('status', ['voided', 'draft']))], 'payment_date')
            ->withMax(['payments as last_payment_created_max' => fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $tenantId)->where(fn ($sq) => $sq->whereNull('status')->orWhereNotIn('status', ['voided', 'draft']))], 'created_at')
            ->orderByDesc('id')
            ->limit($perPage)
            ->get()
            ->map(function (PatientPackage $pp) {
                $contractAmount = round((float) $pp->contract_amount, 2);
                $totalPayable = round((float) ($pp->total_payable ?: $pp->contract_amount), 2);
                $remaining = round((float) $pp->remaining_balance, 2);
                $paidTotal = round((float) ($pp->amount_paid ?? max(0.0, $totalPayable - $remaining)), 2);

                $lastPayDate = $pp->last_payment_date_max
                    ? substr((string) $pp->last_payment_date_max, 0, 10)
                    : ($pp->last_payment_created_max ? substr((string) $pp->last_payment_created_max, 0, 10) : null);

                return [
                    'id' => (int) $pp->id,
                    'patient_id' => (int) $pp->patient_id,
                    'patient_name' => $pp->patient ? trim("{$pp->patient->first_name} {$pp->patient->last_name}") : 'Patient',
                    'patient_chart_number' => $pp->patient?->chart_number ?? 'N/A',
                    'package_name' => (string) ($pp->package?->package_name ?? 'Treatment Package'),
                    'discount_percent' => round((float) $pp->discount_percent, 2),
                    'contract_amount' => $contractAmount,
                    'paid_total' => $paidTotal,
                    'remaining_balance' => $remaining,
                    'status' => (string) $pp->status,
                    'last_payment_date' => $lastPayDate,
                ];
            })
            ->values();

        $membership = $user->getActiveTenantMembership($tenantId);
        $role = $membership?->role ?? $user->role ?? 'staff';
        $isAdmin = in_array($role, ['org_owner', 'admin', 'branch_admin'], true);
        $canViewOrganizationSubscription = in_array($role, ['org_owner', 'admin'], true);
        $subscriptionDetails = $canViewOrganizationSubscription
            ? $this->resolveOrganizationSubscription($tenantId, $tenant)
            : null;
        $isReadOnly = $effectiveAccess->isReadOnly();
        $canRecordPayment = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.process_payment', $tenantContext, $branchContext);
        $canSendReceipt = ! $isReadOnly && ($canRecordPayment || $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext));
        $canVoidInvoice = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.void_invoice', $tenantContext, $branchContext);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'summary' => $summary,
                'invoices' => $invoices,
                'enrolledPackages' => $enrolledPackages,
                'packageSummary' => $packageSummary,
                'subscriptionDetails' => $subscriptionDetails,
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
            'enrolledPackages' => $enrolledPackages,
            'packageSummary' => $packageSummary,
            'subscriptionDetails' => $subscriptionDetails,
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
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);

        $this->assertBillingCapability(
            $request,
            'billing.view',
            'Insufficient capability to view invoices.',
            $tenantContext,
            $branchContext
        );

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->with(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch'])
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $this->assertInvoiceBranchAccess($invoice->branch_id, (int) $invoice->patient_id);

        $transformed = $this->transformInvoice($invoice);
        $isReadOnly = $effectiveAccess->isReadOnly();
        $user = $request->user();
        $canVoidInvoice = ! $isReadOnly && $user && $this->capabilityResolver->can($user, 'billing.void_invoice', $tenantContext, $branchContext);
        $canRecordPayment = ! $isReadOnly && $user && $this->capabilityResolver->can($user, 'billing.process_payment', $tenantContext, $branchContext);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invoice' => $transformed,
                'isReadOnly' => $isReadOnly,
                'canVoidInvoice' => $canVoidInvoice,
                'canRecordPayment' => $canRecordPayment,
            ]);
        }

        return Inertia::render('Billing/InvoiceShow', [
            'invoice' => $transformed,
            'isReadOnly' => $isReadOnly,
            'canVoidInvoice' => $canVoidInvoice,
            'canRecordPayment' => $canRecordPayment,
        ]);
    }

    /**
     * Generate or recalculate an official invoice from an encounter's treatment ledger.
     */
    public function generateFromVisit(Request $request, int $visitId): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $user = $this->assertBillingCapability(
            $request,
            'billing.write',
            'Insufficient capability to generate or update clinic invoices.',
            $tenantContext,
            $branchContext
        );

        $visit = PatientVisit::where('tenant_id', $tenantId)
            ->where('id', $visitId)
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Patient visit encounter not found.');
        }

        $this->assertInvoiceBranchAccess($visit->branch_id, (int) $visit->patient_id);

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
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $user = $this->assertBillingCapability(
            $request,
            'billing.process_payment',
            'Insufficient capability to record invoice payments.',
            $tenantContext,
            $branchContext
        );

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $this->assertInvoiceBranchAccess($invoice->branch_id, (int) $invoice->patient_id);

        $request->validate([
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'required|string|in:cash,card,credit_card,debit_card,maya,gcash,bank_transfer,check,other',
            'reference_number' => 'nullable|string|max:100',
            'reason' => 'nullable|string|max:255',
            'notes' => 'nullable|string',
        ]);

        $rawMethod = strtolower(trim((string) $request->input('payment_method')));
        $normalizedMethod = match ($rawMethod) {
            'card', 'credit_card', 'debit_card' => 'card',
            'gcash' => 'gcash',
            'bank_transfer' => 'bank_transfer',
            'maya', 'check', 'other' => 'other',
            default => 'cash',
        };

        try {
            $result = $this->recordPaymentAction->execute($invoice, $user, [
                'amount' => (float) $request->input('amount'),
                'payment_method' => $normalizedMethod,
                'reference_number' => $request->input('reference_number'),
                'reason' => $request->input('reason', 'Front Desk POS Settlement'),
                'notes' => $request->input('notes'),
                'idempotency_key' => $request->input('idempotency_key') ?? $request->header('Idempotency-Key') ?? $request->header('X-Idempotency-Key'),
            ]);
        } catch (DomainException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }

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

        $updatedInvoice = $result['invoice']->load(['items', 'patient']);
        $paymentRecord = $result['payment'];

        $serviceAllocations = [[
            'invoice_id' => (int) $updatedInvoice->id,
            'invoice_number' => $updatedInvoice->invoice_number,
            'procedure_name' => 'Invoice #' . $updatedInvoice->invoice_number . ' Payment',
            'tooth_number' => null,
            'net_fee' => round((float) $updatedInvoice->total_amount, 2),
            'paid_amount' => round((float) $paymentRecord->amount, 2),
            'remaining_balance' => round((float) $updatedInvoice->balance_due, 2),
        ]];

        $receipt = app(\App\Domains\Billing\Services\PaymentReceiptPayloadBuilder::class)->build(
            $serviceAllocations,
            [],
            [
                'receipt_number' => $paymentRecord->payment_number ?: $updatedInvoice->invoice_number,
                'payment_number' => $paymentRecord->payment_number,
                'invoice_id' => (int) $updatedInvoice->id,
                'visit_id' => $updatedInvoice->visit_id ? (int) $updatedInvoice->visit_id : null,
                'patient_id' => (int) $updatedInvoice->patient_id,
                'patient_name' => $updatedInvoice->patient ? trim("{$updatedInvoice->patient->first_name} {$updatedInvoice->patient->last_name}") : 'Patient',
                'patient_email' => $updatedInvoice->patient?->email,
                'doctor_name' => $user->name ?? 'Authorized Clinic Representative',
                'payment_method' => $paymentRecord->payment_method,
                'reference_number' => $paymentRecord->reference_number,
                'total_billed' => round((float) $updatedInvoice->total_amount, 2),
                'remaining_service_balance' => round((float) $updatedInvoice->balance_due, 2),
                'remaining_package_balance' => 0.0,
                'balance_due' => round((float) $updatedInvoice->balance_due, 2),
                'payment_status' => $updatedInvoice->balance_due <= 0.001 ? 'PAID IN FULL' : 'PARTIALLY PAID',
            ]
        );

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
                'recorded_at' => \App\Support\ClinicTimezone::toIso8601($result['payment']->recorded_at),
                'email_delivery_status' => $emailDeliveryStatus,
            ],
            'show_receipt' => true,
            'receipt' => $receipt,
            'message' => 'Payment of ₱'.number_format((float) $result['payment']->amount, 2).' recorded successfully.',
        ]);
    }

    /**
     * Void or refund an invoice (Admin / Org Owner authorization required — DEC-08).
     * Records an immutable void/refund audit trail entry and prevents silent destructive edits.
     */
    public function voidInvoice(Request $request, int $invoiceId): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);
        $user = $request->user();

        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        if (! $this->capabilityResolver->can($user, 'billing.void_invoice', $tenantContext, $branchContext)) {
            abort(403, 'UNAUTHORIZED: Insufficient capability to void or refund an official invoice.');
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

        $this->assertInvoiceBranchAccess($invoice->branch_id, (int) $invoice->patient_id);

        if ($invoice->invoice_status === 'void') {
            return response()->json([
                'success' => false,
                'message' => 'Invoice is already voided.',
            ], 422);
        }

        $updatedInvoice = DB::transaction(function () use ($invoice, $tenantId, $user, $validated) {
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

            // DB-02: Re-check void state under row lock to prevent concurrent double-void & double package restoration
            if ($lockedInvoice->invoice_status === 'void') {
                throw new HttpResponseException(response()->json([
                    'success' => false,
                    'message' => 'Invoice is already voided.',
                ], 422));
            }

            $actionType = $validated['action_type'] ?? ((float) $lockedInvoice->amount_paid > 0 ? 'refund' : 'void');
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
                'reference_number' => 'VOID-'.$lockedInvoice->invoice_number,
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
                'notes' => trim(($lockedInvoice->notes ? $lockedInvoice->notes."\n" : '')."[VOIDED by {$user->name}: {$validated['reason']}]"),
            ]);

            // BE-DB-P0-03: Reset visit treatment ledger paid amounts when refunding/voiding a paid clinical visit invoice
            // (never reset clinical ledger rows when voiding a package-only installment invoice that carries a visit_id).
            if ($lockedInvoice->visit_id && ($actionType === 'refund' || $refundAmount > 0)) {
                $hasServiceItems = \App\Models\InvoiceItem::where('tenant_id', $tenantId)
                    ->where('invoice_id', $lockedInvoice->id)
                    ->where('source_type', 'service')
                    ->exists();
                $hasPackageItems = \App\Models\InvoiceItem::where('tenant_id', $tenantId)
                    ->where('invoice_id', $lockedInvoice->id)
                    ->where('source_type', 'package')
                    ->exists();
                $isPackageOnlyInvoice = $hasPackageItems && ! $hasServiceItems;

                $otherActiveClinicalInvoiceExists = Invoice::where('tenant_id', $tenantId)
                    ->where('visit_id', $lockedInvoice->visit_id)
                    ->where('id', '!=', $lockedInvoice->id)
                    ->whereNotIn('invoice_status', ['void', 'voided'])
                    ->where(function ($q) use ($tenantId) {
                        $q->whereHas('items', fn ($iq) => $iq->withoutGlobalScopes()->where('tenant_id', $tenantId)->where('source_type', 'service'))
                            ->orWhereDoesntHave('items');
                    })
                    ->exists();

                if (! $isPackageOnlyInvoice && ! $otherActiveClinicalInvoiceExists) {
                    $paidLedgers = VisitTreatmentLedger::where('tenant_id', $tenantId)
                        ->where('visit_id', $lockedInvoice->visit_id)
                        ->where('is_deleted', false)
                        ->where('paid_amount', '>', 0)
                        ->lockForUpdate()
                        ->get();

                    foreach ($paidLedgers as $ledger) {
                        $oldPaid = number_format((float) $ledger->paid_amount, 2, '.', '');
                        $ledger->update(['paid_amount' => 0.00]);

                        LedgerEditLog::create([
                            'tenant_id' => $tenantId,
                            'branch_id' => (int) ($ledger->branch_id ?: $lockedInvoice->branch_id),
                            'ledger_id' => (int) $ledger->id,
                            'visit_id' => (int) $lockedInvoice->visit_id,
                            'patient_id' => (int) $lockedInvoice->patient_id,
                            'doctor_id' => (int) ($ledger->doctor_id ?: $lockedInvoice->doctor_id ?: $user->id),
                            'field_changed' => 'paid_amount',
                            'old_value' => $oldPaid,
                            'new_value' => '0.00',
                            'edit_reason' => "Invoice {$lockedInvoice->invoice_number} {$actionType}: {$validated['reason']}",
                            'edited_by_user_id' => (int) $user->id,
                        ]);
                    }

                    $visitRecord = PatientVisit::where('tenant_id', $tenantId)
                        ->where('id', $lockedInvoice->visit_id)
                        ->lockForUpdate()
                        ->first();
                    if ($visitRecord) {
                        $visitRecord->update([
                            'total_paid' => 0.00,
                            'balance_due' => round((float) $visitRecord->total_billed, 2),
                        ]);
                    }
                }
            }

            // If this invoice was linked to a package payment, void the package payment and restore the package balance
            $packagePayment = PackagePayment::where('tenant_id', $tenantId)
                ->where('invoice_id', $lockedInvoice->id)
                ->lockForUpdate()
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

                if ($lockedInvoice->visit_id && InvoiceItem::where('tenant_id', $tenantId)->where('invoice_id', $lockedInvoice->id)->where('source_type', 'service')->exists()) {
                    $visitForPkg = PatientVisit::where('tenant_id', $tenantId)
                        ->where('id', $lockedInvoice->visit_id)
                        ->lockForUpdate()
                        ->first();
                    if ($visitForPkg) {
                        $adjustedBilled = max(0.00, round((float) $visitForPkg->total_billed - (float) $packagePayment->amount_paid, 2));
                        $visitForPkg->update([
                            'total_billed' => $adjustedBilled,
                            'balance_due' => max(0.00, round($adjustedBilled - (float) $visitForPkg->total_paid, 2)),
                        ]);
                    }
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

        $voidPatientName = $updatedInvoice->patient
            ? (trim("{$updatedInvoice->patient->first_name} {$updatedInvoice->patient->last_name}") ?: 'Patient')
            : 'Patient';
        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchBillingEvent(
            tenantId: $tenantId,
            branchId: (int) $updatedInvoice->branch_id,
            invoiceId: (int) $updatedInvoice->id,
            patientId: $updatedInvoice->patient_id ? (int) $updatedInvoice->patient_id : null,
            patientName: $voidPatientName,
            eventType: 'billing.invoice_voided',
            invoiceNumber: (string) $updatedInvoice->invoice_number,
            amount: (float) ($updatedInvoice->total_amount ?? 0),
            actorUserId: (int) $user->id
        );

        return response()->json([
            'success' => true,
            'invoice' => $this->transformInvoice($updatedInvoice),
            'message' => "Invoice {$updatedInvoice->invoice_number} has been voided with an immutable audit record.",
        ]);
    }

    /**
     * Reverse a single historical payment transaction on an invoice via an audited refund entry.
     */
    public function reversePaymentTransaction(Request $request, int $invoiceId, int $transactionId): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);
        $user = $request->user();

        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        if (! $this->capabilityResolver->can($user, 'billing.void_invoice', $tenantContext, $branchContext)) {
            abort(403, 'UNAUTHORIZED: Insufficient capability to reverse a payment transaction.');
        }

        $validated = $request->validate([
            'reason' => 'required|string|min:5|max:255',
        ]);

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->firstOrFail();

        $this->assertInvoiceBranchAccess($invoice->branch_id, (int) $invoice->patient_id);

        $tx = PaymentTransaction::where('tenant_id', $tenantId)
            ->where('invoice_id', $invoice->id)
            ->where('id', $transactionId)
            ->firstOrFail();

        try {
            $result = $this->recordPaymentAction->reverseTransaction(
                $invoice,
                $tx,
                $user,
                trim((string) $validated['reason'])
            );

            return response()->json([
                'success' => true,
                'message' => "Payment {$tx->payment_number} reversed cleanly via {$result['reversal']->payment_number}.",
                'invoice' => $this->transformInvoice($result['invoice']),
                'reversal' => $result['reversal'],
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Dispatch an official payment receipt email for an invoice.
     */
    public function emailReceipt(Request $request, int $invoiceId): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $user = $this->assertBillingCapability(
            $request,
            'billing.process_payment',
            'Insufficient capability to email billing receipts.',
            $tenantContext,
            $branchContext
        );

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->with(['items', 'payments', 'patient', 'doctor', 'branch'])
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $this->assertInvoiceBranchAccess($invoice->branch_id, (int) $invoice->patient_id);

        $latestPayment = $invoice->payments->first();
        $delivery = $this->emailService->dispatchPaymentReceiptEmail(
            $invoice,
            $latestPayment,
            (int) $user->id
        );

        if ($delivery->status === 'failed_terminal') {
            return response()->json([
                'success' => false,
                'delivery_id' => $delivery->id,
                'delivery_status' => $delivery->status,
                'message' => $delivery->last_error ?: 'Patient does not have a valid email address on file.',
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
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);

        $this->assertBillingCapability(
            $request,
            'billing.view',
            'Insufficient capability to view visit billing summary.',
            $tenantContext,
            $branchContext
        );

        $visit = PatientVisit::where('tenant_id', $tenantId)
            ->where('id', $visitId)
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Patient visit encounter not found.');
        }

        $this->assertInvoiceBranchAccess($visit->branch_id, (int) $visit->patient_id);

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('visit_id', $visitId)
            ->with(['items', 'payments', 'patient', 'doctor'])
            ->orderByRaw("CASE WHEN invoice_status NOT IN ('void', 'voided') THEN 0 ELSE 1 END")
            ->orderByDesc('id')
            ->first();

        return response()->json([
            'success' => true,
            'visit_id' => $visit->id,
            'invoice' => $invoice ? $this->transformInvoice($invoice) : null,
        ]);
    }

    /**
     * Combined Patient Checkout: record payments across zero or more service invoices
     * and zero or more active packages in a single atomic transaction and return one unified receipt.
     */
    public function patientCheckout(
        Request $request,
        int $patientId,
        \App\Domains\Billing\Actions\RecordPackagePaymentAction $packagePaymentAction,
        \App\Domains\Billing\Services\PaymentReceiptPayloadBuilder $receiptBuilder
    ): JsonResponse {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $this->assertBillingWriteAllowed($tenantId);

        $user = $this->assertBillingCapability(
            $request,
            'billing.process_payment',
            'Insufficient capability to process combined patient checkout.',
            $tenantContext,
            $branchContext
        );

        $patient = \App\Models\Patient::where('tenant_id', $tenantId)->find($patientId);
        if (! $patient) {
            throw new NotFoundHttpException('Patient not found.');
        }
        $this->assertInvoiceBranchAccess($patient->branch_id ? (int) $patient->branch_id : null, (int) $patient->id);

        $validated = $request->validate([
            'service_allocations' => ['nullable', 'array'],
            'service_allocations.*.invoice_id' => ['required', 'integer'],
            'service_allocations.*.amount' => ['required', 'numeric', 'min:0.01'],
            'package_allocations' => ['nullable', 'array'],
            'package_allocations.*.patient_package_id' => ['required', 'integer'],
            'package_allocations.*.amount' => ['required', 'numeric', 'min:0.01'],
            'package_allocations.*.remarks' => ['nullable', 'string', 'max:255'],
            'payment_method' => ['required', 'string', 'in:cash,card,credit_card,debit_card,maya,gcash,bank_transfer,check,other'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'notes' => ['nullable', 'string', 'max:500'],
            'idempotency_key' => ['nullable', 'string', 'max:120'],
        ]);

        $serviceRequests = $validated['service_allocations'] ?? [];
        $packageRequests = $validated['package_allocations'] ?? [];

        if (empty($serviceRequests) && empty($packageRequests)) {
            return response()->json([
                'success' => false,
                'message' => 'Select at least one service invoice or package allocation with a positive payment amount.',
            ], 422);
        }

        $rawMethod = strtolower(trim((string) $validated['payment_method']));
        $normalizedServiceMethod = match ($rawMethod) {
            'card', 'credit_card', 'debit_card' => 'card',
            'gcash' => 'gcash',
            'bank_transfer' => 'bank_transfer',
            'maya', 'check', 'other' => 'other',
            default => 'cash',
        };
        $normalizedPackageMethod = match ($rawMethod) {
            'card' => 'card',
            'credit_card' => 'credit_card',
            'debit_card' => 'debit_card',
            'gcash' => 'gcash',
            'bank_transfer' => 'bank_transfer',
            'check' => 'check',
            'maya', 'other' => 'other',
            default => 'cash',
        };

        $baseIdempotencyKey = $validated['idempotency_key']
            ?? $request->header('Idempotency-Key')
            ?? $request->header('X-Idempotency-Key');

        try {
            $checkoutResult = DB::transaction(function () use (
                $tenantId,
                $patient,
                $user,
                $serviceRequests,
                $packageRequests,
                $normalizedServiceMethod,
                $normalizedPackageMethod,
                $validated,
                $baseIdempotencyKey,
                $packagePaymentAction,
                $receiptBuilder
            ) {
                $serviceAllocations = [];
                $packageAllocations = [];
                $paymentNumbers = [];
                $primaryInvoiceId = null;

                foreach ($serviceRequests as $idx => $svcReq) {
                    $invoice = Invoice::where('tenant_id', $tenantId)
                        ->where('patient_id', $patient->id)
                        ->lockForUpdate()
                        ->find((int) $svcReq['invoice_id']);

                    if (! $invoice) {
                        throw new DomainException("Invoice #{$svcReq['invoice_id']} was not found for this patient.");
                    }
                    $this->assertInvoiceBranchAccess($invoice->branch_id ? (int) $invoice->branch_id : null, (int) $invoice->patient_id);

                    $refNo = $validated['reference_number'] ?? null;
                    if ($refNo && count($serviceRequests) > 1 && $idx > 0) {
                        $refNo = $refNo . '-' . ($idx + 1);
                    }

                    $svcResult = $this->recordPaymentAction->execute($invoice, $user, [
                        'amount' => (float) $svcReq['amount'],
                        'payment_method' => $normalizedServiceMethod,
                        'reference_number' => $refNo,
                        'reason' => 'Combined Patient Checkout',
                        'notes' => $validated['notes'] ?? null,
                        'idempotency_key' => $baseIdempotencyKey ? "{$baseIdempotencyKey}:svc:{$invoice->id}:{$idx}" : null,
                    ]);

                    $updatedInv = $svcResult['invoice'];
                    $payTx = $svcResult['payment'];
                    $primaryInvoiceId ??= (int) $updatedInv->id;
                    if ($payTx?->payment_number) {
                        $paymentNumbers[] = $payTx->payment_number;
                    }

                    $serviceAllocations[] = [
                        'invoice_id' => (int) $updatedInv->id,
                        'invoice_number' => $updatedInv->invoice_number,
                        'procedure_name' => 'Invoice #' . $updatedInv->invoice_number,
                        'tooth_number' => null,
                        'net_fee' => round((float) $updatedInv->total_amount, 2),
                        'paid_amount' => round((float) $svcReq['amount'], 2),
                        'remaining_balance' => round((float) $updatedInv->balance_due, 2),
                    ];
                }

                foreach ($packageRequests as $idx => $pkgReq) {
                    $pkg = PatientPackage::where('tenant_id', $tenantId)
                        ->where('patient_id', $patient->id)
                        ->with('package')
                        ->lockForUpdate()
                        ->find((int) $pkgReq['patient_package_id']);

                    if (! $pkg) {
                        throw new DomainException("Patient package #{$pkgReq['patient_package_id']} was not found for this patient.");
                    }

                    $pkgPayment = $packagePaymentAction->execute(
                        (int) $pkg->id,
                        (float) $pkgReq['amount'],
                        (int) $user->id,
                        trim((string) ($pkgReq['remarks'] ?? 'Combined Checkout Installment')) ?: 'Combined Checkout Installment',
                        $normalizedPackageMethod,
                        null,
                        $baseIdempotencyKey ? "{$baseIdempotencyKey}:pkg:{$pkg->id}:{$idx}" : null
                    );

                    $pkgPayment->load(['patientPackage.package', 'paymentTransaction']);
                    if ($pkgPayment->paymentTransaction?->payment_number) {
                        $paymentNumbers[] = $pkgPayment->paymentTransaction->payment_number;
                    }

                    $packageAllocations[] = [
                        'patient_package_id' => (int) $pkg->id,
                        'package_name' => $pkgPayment->patientPackage?->package?->package_name ?? 'Treatment Package',
                        'remarks' => $pkgPayment->remarks,
                        'amount_paid' => round((float) $pkgPayment->amount_paid, 2),
                        'previous_balance' => round((float) $pkgPayment->previous_balance, 2),
                        'remaining_balance' => round((float) ($pkgPayment->patientPackage?->remaining_balance ?? $pkgPayment->new_balance), 2),
                    ];
                }

                $postCheckoutSummary = app(\App\Domains\Billing\Services\PatientFinancialSummaryService::class)
                    ->forPatient($tenantId, (int) $patient->id);
                $remainingServiceBalance = (float) ($postCheckoutSummary['billing_balance_due'] ?? 0);
                $remainingPackageBalance = (float) ($postCheckoutSummary['package_remaining_balance'] ?? 0);

                $receiptNumber = ! empty($paymentNumbers)
                    ? $paymentNumbers[0]
                    : $this->sequenceService->nextNumber($tenantId, 'payment');

                $receipt = $receiptBuilder->build($serviceAllocations, $packageAllocations, [
                    'receipt_number' => $receiptNumber,
                    'payment_number' => $paymentNumbers[0] ?? $receiptNumber,
                    'invoice_id' => $primaryInvoiceId,
                    'patient_id' => (int) $patient->id,
                    'patient_name' => trim("{$patient->first_name} {$patient->last_name}"),
                    'patient_email' => $patient->email,
                    'doctor_name' => $user->name ?? 'Authorized Clinic Representative',
                    'payment_method' => $normalizedServiceMethod,
                    'reference_number' => $validated['reference_number'] ?? null,
                    'remaining_service_balance' => $remainingServiceBalance,
                    'remaining_package_balance' => $remainingPackageBalance,
                ]);

                return [
                    'receipt' => $receipt,
                    'payment_numbers' => $paymentNumbers,
                ];
            });
        } catch (DomainException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }

        return response()->json([
            'success' => true,
            'show_receipt' => true,
            'receipt' => $checkoutResult['receipt'],
            'payment_numbers' => $checkoutResult['payment_numbers'],
            'message' => 'Combined payment of ₱' . number_format((float) $checkoutResult['receipt']['total_collected'], 2) . ' recorded successfully.',
        ], 201);
    }

    private function assertInvoiceBranchAccess(?int $resourceBranchId, ?int $patientId = null): void
    {
        $branchCtx = BranchContext::current();
        $activeBranchId = (int) ($branchCtx?->getBranchId() ?? 0);
        $bypass = $branchCtx?->isOrgAdminBypass() ?? false;

        if (! $resourceBranchId) {
            // Fallback: when the resource carries no branch, enforce the patient's branch assignment.
            if ($patientId && $activeBranchId > 0 && ! $bypass) {
                $tenantId = (int) TenantContext::require()->getTenantId();
                $assignedBranchIds = PatientBranchAssignment::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('patient_id', $patientId)
                    ->pluck('branch_id')
                    ->map(fn ($id) => (int) $id)
                    ->all();

                if (! empty($assignedBranchIds) && ! in_array($activeBranchId, $assignedBranchIds, true)) {
                    abort(403, 'Cross-branch invoice access is forbidden.');
                }
            }

            return;
        }

        if ($activeBranchId > 0 && ! $bypass && (int) $resourceBranchId !== $activeBranchId) {
            abort(403, 'Cross-branch invoice access is forbidden.');
        }
    }

    private function assertBillingFeatureAllowed(EffectiveAccess $effectiveAccess): void
    {
        if (! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing')) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic billing and invoicing require a Pro subscription.');
        }
    }

    private function assertBillingCapability(
        Request $request,
        string $capability,
        string $message,
        TenantContext $tenantContext,
        ?BranchContext $branchContext
    ): User {
        $user = $request->user();
        if (! $user) {
            throw new AccessDeniedHttpException('Unauthenticated.');
        }

        if (! $this->capabilityResolver->can($user, $capability, $tenantContext, $branchContext)) {
            abort(403, $message);
        }

        return $user;
    }

    private function assertBillingWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Billing mutations and transactional emails are disabled while the subscription is in read-only mode.');
        }

        $this->assertBillingFeatureAllowed($effectiveAccess);
    }

    private function transformInvoice(Invoice $inv): array
    {
        $isPackage = $inv->items->contains(fn ($item) => $item->source_type === 'package');
        $source = $isPackage ? 'package' : 'clinical';

        $totalAmount = round((float) $inv->total_amount, 2);
        $verifiedPaid = $inv->resolvedVerifiedPaid();

        $isVoid = in_array(strtolower((string) $inv->invoice_status), ['void', 'voided'], true);
        $balanceDue = $isVoid ? 0.00 : max(0.00, round($totalAmount - $verifiedPaid, 2));
        $paymentStatus = Invoice::resolveCanonicalPaymentStatus(
            (string) $inv->invoice_status,
            $totalAmount,
            $verifiedPaid,
            (string) $inv->payment_status
        );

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
            'patient_address' => $inv->relationLoaded('patient') ? $inv->patient?->address : null,
            'doctor_id' => $inv->doctor_id ? (int) $inv->doctor_id : null,
            'doctor_name' => $inv->doctor ? $inv->doctor->name : 'Attending Dentist',
            'branch_id' => $inv->branch_id ? (int) $inv->branch_id : 1,
            'branch_name' => $inv->branch ? $inv->branch->name : 'Main Branch',
            'branch_address' => $inv->relationLoaded('branch') ? $inv->branch?->address : null,
            'branch_phone' => $inv->relationLoaded('branch') ? $inv->branch?->phone : null,
            'branch_email' => $inv->relationLoaded('branch') ? $inv->branch?->reply_to_email : null,
            'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
            'invoice_status' => $inv->invoice_status,
            'payment_status' => $paymentStatus,
            'subtotal' => (float) $inv->subtotal,
            'discount_amount' => (float) $inv->discount_amount,
            'tax' => (float) $inv->tax_amount,
            'tax_amount' => (float) $inv->tax_amount,
            'total' => $totalAmount,
            'total_amount' => $totalAmount,
            'total_paid' => $verifiedPaid,
            'amount_paid' => $verifiedPaid,
            'balance_due' => $balanceDue,
            'notes' => $inv->notes,
            'issued_at' => \App\Support\ClinicTimezone::toIso8601($inv->issued_at ?? $inv->created_at),
            'finalized_at' => \App\Support\ClinicTimezone::toIso8601($inv->finalized_at),
            'voided_at' => \App\Support\ClinicTimezone::toIso8601($inv->voided_at),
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
                'recorded_at' => \App\Support\ClinicTimezone::toIso8601($p->recorded_at),
                'payment_date' => \App\Support\ClinicTimezone::toIso8601($p->recorded_at),
                'reason' => $p->reason,
            ])->values()->all(),
        ];
    }

    /**
     * Resolve genuine SaaS subscription details from tenant_subscriptions, quotas, and Xoftware catalog.
     */
    private function resolveOrganizationSubscription(int $tenantId, Tenant $tenant): array
    {
        $sub = TenantSubscription::where('tenant_id', $tenantId)->first();
        $quotas = app(ClinicAdminWorkspaceService::class)->resolveTenantQuotas($tenantId);

        $planCode = (string) ($sub?->plan_code ?? $quotas['plan_code'] ?? '');
        $normalizedPlanKey = str_replace(['dentra_', 'clinic-', 'clinic_', '_'], ['', '', '', '-'], strtolower($planCode));
        $normalizedPlanKey = match ($normalizedPlanKey) {
            'pro' => 'professional',
            default => $normalizedPlanKey,
        };

        $pricingData = null;
        $centralPortalUrl = null;
        try {
            $pricingClient = app(XoftwarePricingClient::class);
            $centralPortalUrl = $pricingClient->resolveCentralBaseUrl();
            // Never stall clinical billing hub requests on an uncached remote pricing HTTP call.
            $pricingData = $pricingClient->getPublishedPlans(allowRemoteFetch: false);
        } catch (\Throwable) {
            $pricingData = null;
        }

        $matchedPlan = null;
        foreach ($pricingData['plans'] ?? [] as $candidate) {
            $candidateId = strtolower((string) ($candidate['id'] ?? ''));
            $candidateTier = strtolower((string) ($candidate['tier'] ?? ''));
            $candidateSlug = str_replace(['clinic-', 'dentra_'], '', $candidateId);

            if (
                $candidateId === strtolower($planCode)
                || $candidateTier === $normalizedPlanKey
                || $candidateSlug === $normalizedPlanKey
            ) {
                $matchedPlan = $candidate;
                break;
            }
        }

        $patientsLimit = data_get($sub?->entitlements, 'patients.limit');
        $daysRemaining = $sub?->expires_at
            ? max(0, (int) now()->startOfDay()->diffInDays($sub->expires_at->startOfDay(), false))
            : null;
        $rawStatus = $sub?->status ?? $quotas['subscription_state'] ?? 'inactive';
        $statusValue = $rawStatus instanceof \BackedEnum ? (string) $rawStatus->value : (string) $rawStatus;

        return [
            'plan_code' => $planCode,
            'plan_name' => $matchedPlan['name'] ?? null,
            'status' => strtolower($statusValue),
            'effective_from' => $sub?->effective_from ? ClinicTimezone::toIso8601($sub->effective_from) : null,
            'expires_at' => $sub?->expires_at ? ClinicTimezone::toIso8601($sub->expires_at) : null,
            'grace_period_ends_at' => $sub?->grace_period_ends_at ? ClinicTimezone::toIso8601($sub->grace_period_ends_at) : null,
            'days_remaining' => $daysRemaining,
            'last_synced_at' => $sub?->last_synced_at ? ClinicTimezone::toIso8601($sub->last_synced_at) : null,
            'subscription_version' => $sub?->subscription_version ? (int) $sub->subscription_version : null,
            'external_subscription_id' => $sub?->external_subscription_id ?: null,
            'xoftware_org_id' => $tenant->xoftware_org_id ?: null,
            'central_portal_url' => $centralPortalUrl ?: null,
            'catalog_plan' => $matchedPlan ? [
                'currency' => (string) ($matchedPlan['currency'] ?? 'PHP'),
                'price_monthly' => (string) ($matchedPlan['priceMonthly'] ?? ''),
                'price_yearly' => (string) ($matchedPlan['priceYearly'] ?? ''),
                'billing_period' => (string) ($matchedPlan['billingPeriod'] ?? ''),
                'source_is_live' => (bool) ($pricingData['is_live'] ?? false),
            ] : null,
            'quotas' => [
                'users_used' => (int) ($quotas['reserved_seats'] ?? $quotas['used_users'] ?? 0),
                'users_limit' => isset($quotas['max_users']) ? (int) $quotas['max_users'] : null,
                'pending_invitations' => (int) ($quotas['pending_invitations'] ?? 0),
                'doctors_used' => (int) ($quotas['used_doctors'] ?? 0),
                'doctors_limit' => isset($quotas['max_doctors']) ? (int) $quotas['max_doctors'] : null,
                'branches_used' => (int) ($quotas['used_branches'] ?? 0),
                'branches_limit' => isset($quotas['max_branches']) ? (int) $quotas['max_branches'] : null,
                'patients_limit' => is_numeric($patientsLimit) ? (int) $patientsLimit : null,
            ],
        ];
    }
}

