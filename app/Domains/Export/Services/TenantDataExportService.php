<?php

namespace App\Domains\Export\Services;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Services\Crypto\CryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class TenantDataExportService implements TenantDataExport
{
    public function __construct(
        private readonly DataExportAuthorization $authorization,
        private readonly CryptoService $cryptoService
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

            // 1. Branches strictly scoped to tenant
            $branches = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->get();

            // 2. Staff & User Memberships
            $memberships = TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->with('user')
                ->get();

            // 3. Dentist Credential Profiles
            $dentists = DentistProfile::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 4. Patients with decrypted contact PII (excluding raw ciphertexts and HMACs per Gate 2 architecture)
            $crypto = app(PatientCryptoService::class);
            $patients = Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get()
                ->map(function (Patient $p) use ($crypto) {
                    $email = null;
                    $phone = null;
                    $emergencyPhone = null;

                    try {
                        $email = $p->getEmailAttribute();
                    } catch (\Throwable) {}

                    try {
                        $phone = $p->getPhoneAttribute();
                    } catch (\Throwable) {}

                    try {
                        if (! empty($p->emergency_contact_phone_ciphertext)) {
                            $emergencyPhone = $crypto->decryptEmergencyPhone($p->emergency_contact_phone_ciphertext);
                        }
                    } catch (\Throwable) {}

                    return [
                        'id' => (int) $p->id,
                        'chart_number' => $p->chart_number,
                        'first_name' => $p->first_name,
                        'middle_name' => $p->middle_name,
                        'last_name' => $p->last_name,
                        'suffix' => $p->suffix,
                        'email' => $email,
                        'phone' => $phone,
                        'address' => $p->address,
                        'dob' => $p->dob?->toDateString(),
                        'gender' => $p->gender,
                        'emergency_contact_name' => $p->emergency_contact_name,
                        'emergency_contact_phone' => $emergencyPhone,
                        'intake_source' => $p->intake_source,
                        'status' => $p->status,
                        'created_at' => $p->created_at?->toIso8601String(),
                        'updated_at' => $p->updated_at?->toIso8601String(),
                    ];
                });

            // 5. Appointments
            $appointments = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 6. Queue Tickets
            $queueTickets = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 7. Encounters / Visits
            $visits = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 8. Clinical SOAP Notes & Amendments
            $clinicalNotes = ClinicalNote::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            $noteAmendments = ClinicalNoteAmendment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 9. Odontogram & Tooth Records
            $toothRecords = PatientToothRecord::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 10. Treatment Ledgers & Procedures
            $treatmentLedgers = VisitTreatmentLedger::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // 11. Invoices & Line Items
            $invoices = Invoice::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->with('items')
                ->get();

            // 12. Payment Transactions
            $payments = PaymentTransaction::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->get();

            // Comprehensive Cryptographic Export Payload strictly scoped to this tenant
            $payload = [
                'export_version' => '2.0',
                'exported_at' => now()->toIso8601String(),
                'export_id' => (int) $export->id,
                'tenant' => [
                    'id' => (int) $tenant->id,
                    'name' => $tenant->name,
                    'slug' => $tenant->slug,
                    'timezone' => $tenant->timezone,
                    'currency' => $tenant->currency,
                    'status' => $tenant->status,
                ],
                'branches' => $branches->map(fn ($b) => [
                    'id' => (int) $b->id,
                    'name' => $b->name,
                    'slug' => $b->slug,
                    'status' => $b->status,
                    'address' => $b->address,
                    'phone' => $b->phone,
                ])->values()->all(),
                'staff' => $memberships->map(fn ($m) => [
                    'user_id' => (int) $m->user_id,
                    'role' => $m->role,
                    'status' => $m->status,
                    'name' => $m->user?->name,
                    'email' => $m->user?->getEmailAddress(),
                ])->values()->all(),
                'dentists' => $dentists->map(fn ($d) => [
                    'id' => (int) $d->id,
                    'user_id' => (int) $d->user_id,
                    'license_number' => $d->license_number,
                    'verification_status' => $d->verification_status,
                    'specialization' => $d->specialization,
                    'can_prescribe' => (bool) $d->can_prescribe,
                    'can_supervise' => (bool) $d->can_supervise,
                    'verified_at' => $d->verified_at?->toIso8601String(),
                    'expires_at' => $d->expires_at?->toIso8601String(),
                    'status' => $d->status,
                ])->values()->all(),
                'patients' => $patients->values()->all(),
                'appointments' => $appointments->map(fn ($a) => [
                    'id' => (int) $a->id,
                    'branch_id' => (int) $a->branch_id,
                    'patient_id' => (int) $a->patient_id,
                    'dentist_user_id' => (int) $a->dentist_user_id,
                    'scheduling_type' => $a->scheduling_type,
                    'appointment_day' => $a->appointment_day?->toDateString(),
                    'scheduled_start_at' => $a->scheduled_start_at?->toIso8601String(),
                    'scheduled_end_at' => $a->scheduled_end_at?->toIso8601String(),
                    'status' => $a->status,
                    'notes' => $a->notes,
                ])->values()->all(),
                'queue_tickets' => $queueTickets->map(fn ($q) => [
                    'id' => (int) $q->id,
                    'branch_id' => (int) $q->branch_id,
                    'patient_id' => (int) $q->patient_id,
                    'dentist_user_id' => $q->dentist_user_id ? (int) $q->dentist_user_id : null,
                    'queue_number' => $q->queue_number,
                    'queue_code' => $q->queue_code,
                    'status' => $q->status,
                    'queue_type' => $q->queue_type,
                    'check_in_time' => $q->check_in_time?->toIso8601String(),
                ])->values()->all(),
                'visits' => $visits->map(fn ($v) => [
                    'id' => (int) $v->id,
                    'branch_id' => (int) $v->branch_id,
                    'patient_id' => (int) $v->patient_id,
                    'doctor_id' => (int) $v->doctor_id,
                    'status' => $v->status,
                    'visit_type' => $v->visit_type,
                    'started_at' => $v->started_at?->toIso8601String(),
                    'completed_at' => $v->completed_at?->toIso8601String(),
                    'total_billed' => (float) $v->total_billed,
                    'total_paid' => (float) $v->total_paid,
                    'balance_due' => (float) $v->balance_due,
                    'chief_complaint' => $v->chief_complaint,
                    'clinical_summary' => $v->clinical_summary,
                ])->values()->all(),
                'clinical_notes' => $clinicalNotes->map(fn ($c) => [
                    'id' => (int) $c->id,
                    'branch_id' => (int) $c->branch_id,
                    'visit_id' => (int) $c->visit_id,
                    'patient_id' => (int) $c->patient_id,
                    'doctor_id' => (int) $c->doctor_id,
                    'subjective' => $c->subjective,
                    'objective' => $c->objective,
                    'assessment' => $c->assessment,
                    'plan' => $c->plan,
                    'is_locked' => (bool) $c->is_locked,
                    'locked_at' => $c->locked_at?->toIso8601String(),
                    'version' => (int) $c->version,
                ])->values()->all(),
                'note_amendments' => $noteAmendments->map(fn ($am) => [
                    'id' => (int) $am->id,
                    'clinical_note_id' => (int) $am->clinical_note_id,
                    'doctor_id' => (int) $am->doctor_id,
                    'amendment_text' => $am->amendment_text,
                    'reason' => $am->reason,
                    'signed_at' => $am->signed_at?->toIso8601String(),
                ])->values()->all(),
                'tooth_records' => $toothRecords->map(fn ($t) => [
                    'id' => (int) $t->id,
                    'patient_id' => (int) $t->patient_id,
                    'visit_id' => $t->visit_id ? (int) $t->visit_id : null,
                    'tooth_number' => (int) $t->tooth_number,
                    'surface' => $t->surface,
                    'condition' => $t->condition,
                    'severity' => $t->severity,
                    'notes' => $t->notes,
                    'is_active' => (bool) $t->is_active,
                ])->values()->all(),
                'treatment_ledgers' => $treatmentLedgers->map(fn ($l) => [
                    'id' => (int) $l->id,
                    'patient_id' => (int) $l->patient_id,
                    'doctor_id' => (int) $l->doctor_id,
                    'visit_id' => (int) $l->visit_id,
                    'ledger_date' => $l->ledger_date?->toDateString(),
                    'tooth_number' => $l->tooth_number ? (int) $l->tooth_number : null,
                    'finding' => $l->finding,
                    'fee' => (float) $l->fee,
                    'discount_amount' => (float) $l->discount_amount,
                    'paid_amount' => (float) $l->paid_amount,
                ])->values()->all(),
                'invoices' => $invoices->map(fn ($inv) => [
                    'id' => (int) $inv->id,
                    'branch_id' => (int) $inv->branch_id,
                    'invoice_number' => $inv->invoice_number,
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
                        'source_type' => $item->source_type,
                        'service_name_snapshot' => $item->service_name_snapshot,
                        'tooth_number_snapshot' => $item->tooth_number_snapshot,
                        'unit_price_snapshot' => (float) $item->unit_price_snapshot,
                        'quantity' => (int) $item->quantity,
                        'line_total' => (float) $item->line_total,
                    ])->values()->all(),
                ])->values()->all(),
                'payment_transactions' => $payments->map(fn ($p) => [
                    'id' => (int) $p->id,
                    'branch_id' => (int) $p->branch_id,
                    'invoice_id' => (int) $p->invoice_id,
                    'payment_number' => $p->payment_number,
                    'action' => $p->action,
                    'amount' => (float) $p->amount,
                    'payment_method' => $p->payment_method,
                    'reference_number' => $p->reference_number,
                    'new_payment_status' => $p->new_payment_status,
                    'recorded_at' => $p->recorded_at?->toIso8601String(),
                ])->values()->all(),
                'metadata' => [
                    'total_branches' => $branches->count(),
                    'total_staff' => $memberships->count(),
                    'total_dentists' => $dentists->count(),
                    'total_patients' => $patients->count(),
                    'total_appointments' => $appointments->count(),
                    'total_queue_tickets' => $queueTickets->count(),
                    'total_visits' => $visits->count(),
                    'total_clinical_notes' => $clinicalNotes->count(),
                    'total_tooth_records' => $toothRecords->count(),
                    'total_treatment_ledgers' => $treatmentLedgers->count(),
                    'total_invoices' => $invoices->count(),
                    'total_payments' => $payments->count(),
                ],
            ];

            $jsonContent = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            
            // GATE 2: Confidentiality envelope encryption using AES-256-GCM
            $encryptedEnvelope = $this->cryptoService->encryptEnvelope($jsonContent, 'CLINICAL_ENC_KEY_V1');
            $checksum = hash('sha256', $encryptedEnvelope);
            $fileName = "exports/tenant_{$tenantId}/export_{$export->id}_".time().'.enc.json';

            Storage::disk('local')->put($fileName, $encryptedEnvelope);

            $export->update([
                'status' => 'completed',
                'archive_path' => $fileName,
                'checksum' => $checksum,
                'file_size_bytes' => strlen($encryptedEnvelope),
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
