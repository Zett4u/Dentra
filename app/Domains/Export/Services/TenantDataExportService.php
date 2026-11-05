<?php

namespace App\Domains\Export\Services;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class TenantDataExportService implements TenantDataExport
{
    public function __construct(
        private readonly DataExportAuthorization $authorization,
        private readonly PatientCryptoService $patientCryptoService
    ) {}

    public function requestExport(User $user, TenantContext $tenantContext): DataExport
    {
        $tenantId = $tenantContext->getTenantId();

        if (! $this->authorization->canRequestExport($user, $tenantId)) {
            throw new RuntimeException('Unauthorized data export request. Export denied (fail-closed).');
        }

        return DataExport::create([
            'tenant_id' => $tenantId,
            'requested_by_user_id' => $user->id,
            'status' => 'pending',
        ]);
    }

    public function processExport(DataExport $export): void
    {
        $export->update(['status' => 'processing']);

        try {
            $tenantId = (int) $export->tenant_id;
            $tenant = Tenant::findOrFail($tenantId);
            $branches = Branch::where('tenant_id', $tenantId)->get();
            $dentists = DentistProfile::where('tenant_id', $tenantId)->with('user')->get();
            $patients = Patient::where('tenant_id', $tenantId)->get();
            $appointments = Appointment::where('tenant_id', $tenantId)->get();
            $visits = PatientVisit::where('tenant_id', $tenantId)->get();
            $invoices = Invoice::where('tenant_id', $tenantId)->with(['items', 'payments'])->get();

            // Export payload strictly scoped to this tenant
            $payload = [
                'export_version' => '2.0',
                'exported_at' => now()->toIso8601String(),
                'tenant' => [
                    'id' => (int) $tenant->id,
                    'name' => $tenant->name,
                    'slug' => $tenant->slug,
                    'timezone' => $tenant->timezone,
                    'currency' => $tenant->currency,
                ],
                'branches' => $branches->map(fn ($b) => [
                    'id' => (int) $b->id,
                    'name' => $b->name,
                    'slug' => $b->slug,
                    'status' => $b->status,
                    'address' => $b->address,
                    'phone' => $b->phone,
                ])->values()->toArray(),
                'dentists' => $dentists->map(fn ($d) => [
                    'id' => (int) $d->id,
                    'user_id' => (int) $d->user_id,
                    'name' => $d->user?->name,
                    'license_number' => $d->license_number,
                    'specialization' => $d->specialization,
                    'verification_status' => $d->verification_status,
                    'can_prescribe' => (bool) $d->can_prescribe,
                    'can_supervise' => (bool) $d->can_supervise,
                    'expires_at' => $d->expires_at?->format('Y-m-d'),
                ])->values()->toArray(),
                'patients' => $patients->map(function ($p) {
                    $emergencyPhone = null;
                    if (! empty($p->emergency_contact_phone_ciphertext)) {
                        try {
                            $emergencyPhone = $this->patientCryptoService->decryptPhone($p->emergency_contact_phone_ciphertext);
                        } catch (\Throwable) {
                            $emergencyPhone = null;
                        }
                    }

                    return [
                        'id' => (int) $p->id,
                        'chart_number' => $p->chart_number,
                        'first_name' => $p->first_name,
                        'middle_name' => $p->middle_name,
                        'last_name' => $p->last_name,
                        'suffix' => $p->suffix,
                        'email' => $p->email,
                        'phone' => $p->phone,
                        'dob' => $p->dob?->format('Y-m-d'),
                        'gender' => $p->gender,
                        'status' => $p->status,
                        'address' => $p->address,
                        'emergency_contact_name' => $p->emergency_contact_name,
                        'emergency_contact_phone' => $emergencyPhone,
                        'created_at' => $p->created_at?->toIso8601String(),
                    ];
                })->values()->toArray(),
                'appointments' => $appointments->map(fn ($a) => [
                    'id' => (int) $a->id,
                    'branch_id' => (int) $a->branch_id,
                    'patient_id' => (int) $a->patient_id,
                    'dentist_user_id' => (int) $a->dentist_user_id,
                    'scheduling_type' => $a->scheduling_type,
                    'appointment_day' => $a->appointment_day?->format('Y-m-d'),
                    'scheduled_start_at' => $a->scheduled_start_at?->toIso8601String(),
                    'scheduled_end_at' => $a->scheduled_end_at?->toIso8601String(),
                    'status' => $a->status,
                    'notes' => $a->notes,
                    'cancellation_reason' => $a->cancellation_reason,
                ])->values()->toArray(),
                'visits' => $visits->map(fn ($v) => [
                    'id' => (int) $v->id,
                    'branch_id' => (int) $v->branch_id,
                    'patient_id' => (int) $v->patient_id,
                    'doctor_id' => (int) $v->doctor_id,
                    'appointment_id' => $v->appointment_id ? (int) $v->appointment_id : null,
                    'status' => $v->status,
                    'visit_type' => $v->visit_type,
                    'started_at' => $v->started_at?->toIso8601String(),
                    'completed_at' => $v->completed_at?->toIso8601String(),
                    'chief_complaint' => $v->chief_complaint,
                    'clinical_summary' => $v->clinical_summary,
                    'total_billed' => (float) $v->total_billed,
                    'total_paid' => (float) $v->total_paid,
                    'balance_due' => (float) $v->balance_due,
                ])->values()->toArray(),
                'invoices' => $invoices->map(fn ($inv) => [
                    'id' => (int) $inv->id,
                    'invoice_number' => $inv->invoice_number,
                    'branch_id' => (int) $inv->branch_id,
                    'patient_id' => (int) $inv->patient_id,
                    'doctor_id' => (int) $inv->doctor_id,
                    'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
                    'invoice_status' => $inv->invoice_status,
                    'payment_status' => $inv->payment_status,
                    'subtotal' => (float) $inv->subtotal,
                    'discount_amount' => (float) $inv->discount_amount,
                    'tax_amount' => (float) $inv->tax_amount,
                    'total_amount' => (float) $inv->total_amount,
                    'amount_paid' => (float) $inv->amount_paid,
                    'balance_due' => (float) $inv->balance_due,
                    'finalized_at' => $inv->finalized_at?->toIso8601String(),
                    'items' => $inv->items->map(fn ($item) => [
                        'id' => (int) $item->id,
                        'procedure_name' => $item->service_name_snapshot ?? $item->procedure_name,
                        'tooth_number' => $item->tooth_number_snapshot ?? $item->tooth_number,
                        'quantity' => (int) $item->quantity,
                        'unit_price' => (float) ($item->unit_price_snapshot ?? $item->unit_price),
                        'total_amount' => (float) ($item->line_total ?? $item->total_amount),
                    ])->values()->toArray(),
                    'payments' => $inv->payments->map(fn ($pay) => [
                        'id' => (int) $pay->id,
                        'payment_number' => $pay->payment_number,
                        'payment_method' => $pay->payment_method,
                        'amount' => (float) $pay->amount,
                        'payment_status' => $pay->new_payment_status ?? $pay->payment_status,
                        'reference_number' => $pay->reference_number,
                        'recorded_at' => $pay->recorded_at?->toIso8601String(),
                    ])->values()->toArray(),
                ])->values()->toArray(),
                'metadata' => [
                    'total_branches' => $branches->count(),
                    'total_dentists' => $dentists->count(),
                    'total_patients' => $patients->count(),
                    'total_appointments' => $appointments->count(),
                    'total_visits' => $visits->count(),
                    'total_invoices' => $invoices->count(),
                ],
            ];

            $jsonContent = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            $checksum = hash('sha256', $jsonContent);
            $fileName = "exports/tenant_{$tenantId}/export_{$export->id}_".time().'.json';

            Storage::disk('local')->put($fileName, $jsonContent);

            $export->update([
                'status' => 'completed',
                'archive_path' => $fileName,
                'checksum' => $checksum,
                'file_size_bytes' => strlen($jsonContent),
                'expires_at' => now()->addDays(7),
                'completed_at' => now(),
            ]);
        } catch (\Throwable $e) {
            $export->update([
                'status' => 'failed',
                'error_message' => $e->getMessage(),
            ]);
            throw $e;
        }
    }

    public function getDownloadUrl(DataExport $export): string
    {
        if (! $export->isCompleted() || $export->isExpired()) {
            throw new RuntimeException('Export archive is not ready or has expired.');
        }

        return route('api.exports.download', ['export' => $export->id]);
    }
}
