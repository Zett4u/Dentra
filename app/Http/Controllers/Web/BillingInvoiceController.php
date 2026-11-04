<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Http\Controllers\Controller;
use App\Models\Invoice;
use App\Models\PatientVisit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class BillingInvoiceController extends Controller
{
    public function __construct(
        protected CreateInvoiceFromVisitAction $createInvoiceAction,
        protected RecordPaymentTransactionAction $recordPaymentAction
    ) {}

    /**
     * Retrieve an invoice with itemized lines, payments history, and balance due.
     */
    public function show(Request $request, int $invoiceId): JsonResponse|InertiaResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

        $invoice = Invoice::where('tenant_id', $tenantId)
            ->where('id', $invoiceId)
            ->with(['items', 'payments.recordedBy', 'patient', 'doctor', 'branch'])
            ->first();

        if (! $invoice) {
            throw new NotFoundHttpException('Invoice not found.');
        }

        $transformed = $this->transformInvoice($invoice);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invoice' => $transformed,
            ]);
        }

        return Inertia::render('Billing/InvoiceShow', [
            'invoice' => $transformed,
        ]);
    }

    /**
     * Generate or recalculate an official invoice from an encounter's treatment ledger.
     */
    public function generateFromVisit(Request $request, int $visitId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();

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
        ]);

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
            ],
            'message' => "Payment of ₱" . number_format((float) $result['payment']->amount, 2) . " recorded successfully.",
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

    private function transformInvoice(Invoice $inv): array
    {
        return [
            'id' => (int) $inv->id,
            'invoice_number' => $inv->invoice_number,
            'patient_id' => (int) $inv->patient_id,
            'patient_name' => $inv->patient ? "{$inv->patient->first_name} {$inv->patient->last_name}" : 'Patient',
            'patient_email' => $inv->patient?->email,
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
            'items' => $inv->items->map(fn ($item) => [
                'id' => (int) $item->id,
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

