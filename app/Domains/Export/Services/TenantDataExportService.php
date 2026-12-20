<?php

namespace App\Domains\Export\Services;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Crypto\CryptoService;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class TenantDataExportService implements TenantDataExport
{
    public function __construct(
        private readonly DataExportAuthorization $authorization,
        private readonly CryptoService $cryptoService
    ) {}

    public function requestExport(User $user, TenantContext $tenantContext, string $scope = 'business', ?int $branchId = null): DataExport
    {
        $tenantId = $tenantContext->getTenantId();

        if (! in_array($scope, ['business', 'branch'], true)) {
            $scope = 'business';
        }

        if ($scope === 'branch' && ! $branchId) {
            throw new RuntimeException('A branch ID is required for branch-scoped exports.');
        }

        if (! $this->authorization->canRequestExport($user, $tenantId, $scope, $branchId)) {
            throw new RuntimeException('Unauthorized data export request. Export denied (fail-closed).');
        }

        return DataExport::create([
            'tenant_id' => $tenantId,
            'requested_by_user_id' => $user->id,
            'status' => 'pending',
            'scope' => $scope,
            'branch_id' => $scope === 'branch' ? $branchId : null,
        ]);
    }

    public function processExport(DataExport $export): void
    {
        $export->update(['status' => 'processing']);

        try {
            $tenantId = (int) $export->tenant_id;
            $tenant = Tenant::findOrFail($tenantId);
            $scope = $export->scope ?: 'business';
            $branchId = $export->branch_id ? (int) $export->branch_id : null;

            // 1. Branches
            $branchQuery = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $branchQuery->where('id', $branchId);
            }
            $branches = $branchQuery->get();

            // 2. Staff Memberships
            $staffQuery = TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->with('user');
            if ($scope === 'branch' && $branchId) {
                $assignedUserIds = BranchMembership::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->pluck('user_id');
                $staffQuery->whereIn('user_id', $assignedUserIds);
            }
            $memberships = $staffQuery->get();

            // 3. Dentists
            $dentistsQuery = DentistProfile::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $dentistsQuery->whereIn('user_id', $memberships->pluck('user_id'));
            }
            $dentists = $dentistsQuery->get();

            // 4. Patients with decrypted contact PII
            $crypto = app(PatientCryptoService::class);
            $patientsQuery = Patient::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $branchPatientIds = PatientBranchAssignment::withoutGlobalScopes()
                    ->where('branch_id', $branchId)
                    ->pluck('patient_id')
                    ->merge(
                        Appointment::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('branch_id', $branchId)
                            ->pluck('patient_id')
                    )
                    ->merge(
                        PatientVisit::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('branch_id', $branchId)
                            ->pluck('patient_id')
                    )
                    ->unique();
                $patientsQuery->whereIn('id', $branchPatientIds);
            }

            $patients = $patientsQuery->get()->map(function (Patient $p) use ($crypto) {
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
            $appQuery = Appointment::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $appQuery->where('branch_id', $branchId);
            }
            $appointments = $appQuery->get();

            // 6. Queue Tickets
            $queueQuery = QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $queueQuery->where('branch_id', $branchId);
            }
            $queueTickets = $queueQuery->get();

            // 7. Visits / Encounters
            $visitQuery = PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $visitQuery->where('branch_id', $branchId);
            }
            $visits = $visitQuery->get();
            $visitIds = $visits->pluck('id');

            // 8. Clinical Notes & Amendments
            $notesQuery = ClinicalNote::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $notesQuery->where(function ($q) use ($branchId, $visitIds) {
                    $q->where('branch_id', $branchId)->orWhereIn('visit_id', $visitIds);
                });
            }
            $clinicalNotes = $notesQuery->get();
            $noteIds = $clinicalNotes->pluck('id');

            $noteAmendments = ClinicalNoteAmendment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereIn('clinical_note_id', $noteIds)
                ->get();

            // 9. Odontogram & Tooth Records
            $toothQuery = PatientToothRecord::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $toothQuery->whereIn('patient_id', $patients->pluck('id'));
            }
            $toothRecords = $toothQuery->get();

            // 10. Treatment Ledgers & Procedures
            $ledgerQuery = VisitTreatmentLedger::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $ledgerQuery->whereIn('visit_id', $visitIds);
            }
            $treatmentLedgers = $ledgerQuery->get();

            // 11. Invoices & Line Items
            $invQuery = Invoice::withoutGlobalScopes()->where('tenant_id', $tenantId)->with(['items', 'payments']);
            if ($scope === 'branch' && $branchId) {
                $invQuery->where('branch_id', $branchId);
            }
            $invoices = $invQuery->get();

            // 12. Payments
            $payQuery = PaymentTransaction::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $payQuery->where('branch_id', $branchId);
            }
            $payments = $payQuery->get();

            // 13. Clinic Packages
            $packages = ClinicPackage::withoutGlobalScopes()->where('tenant_id', $tenantId)->get();

            // 14. Doctor Schedules
            $schedQuery = DentistSchedule::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $schedQuery->where('branch_id', $branchId);
            }
            $schedules = $schedQuery->get();

            // 15. Security Audit Logs
            $auditQuery = SecurityAuditEvent::withoutGlobalScopes()->where('tenant_id', $tenantId);
            if ($scope === 'branch' && $branchId) {
                $auditQuery->where('branch_id', $branchId);
            }
            $auditLogs = $auditQuery->latest('id')->limit(10000)->get();

            // Datasets
            $branchesData = $branches->map(fn ($b) => [
                'id' => (int) $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'status' => $b->status,
                'address' => $b->address,
                'phone' => $b->phone,
                'reply_to_email' => $b->reply_to_email,
                'timezone' => $b->timezone,
                'operating_hours' => $b->operating_hours,
            ])->values()->all();

            $staffData = $memberships->map(fn ($m) => [
                'user_id' => (int) $m->user_id,
                'role' => $m->role,
                'staff_category' => $m->staff_category,
                'status' => $m->status,
                'name' => $m->user?->name,
                'email' => $m->user?->getEmailAddress(),
            ])->values()->all();

            $dentistsData = $dentists->map(fn ($d) => [
                'id' => (int) $d->id,
                'user_id' => (int) $d->user_id,
                'license_number' => $d->license_number,
                'verification_status' => $d->verification_status,
                'specialization' => $d->specialization,
                'can_prescribe' => $d->canPrescribe(),
                'can_supervise' => (bool) $d->can_supervise,
                'verified_at' => $d->verified_at?->toIso8601String(),
                'expires_at' => $d->expires_at?->toIso8601String(),
            ])->values()->all();

            $appointmentsData = $appointments->map(fn ($a) => [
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
            ])->values()->all();

            $queueData = $queueTickets->map(fn ($q) => [
                'id' => (int) $q->id,
                'branch_id' => (int) $q->branch_id,
                'patient_id' => (int) $q->patient_id,
                'dentist_user_id' => $q->dentist_user_id ? (int) $q->dentist_user_id : null,
                'queue_number' => $q->queue_number,
                'queue_code' => $q->queue_code,
                'status' => $q->status,
                'queue_type' => $q->queue_type,
                'check_in_time' => $q->check_in_time?->toIso8601String(),
            ])->values()->all();

            $visitsData = $visits->map(fn ($v) => [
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
            ])->values()->all();

            $notesData = $clinicalNotes->map(fn ($c) => [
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
            ])->values()->all();

            $amendmentsData = $noteAmendments->map(fn ($am) => [
                'id' => (int) $am->id,
                'clinical_note_id' => (int) $am->clinical_note_id,
                'doctor_id' => (int) $am->doctor_id,
                'amendment_text' => $am->amendment_text,
                'reason' => $am->reason,
                'signed_at' => $am->signed_at?->toIso8601String(),
            ])->values()->all();

            $toothData = $toothRecords->map(fn ($t) => [
                'id' => (int) $t->id,
                'patient_id' => (int) $t->patient_id,
                'visit_id' => $t->visit_id ? (int) $t->visit_id : null,
                'tooth_number' => (int) $t->tooth_number,
                'surface' => $t->surface,
                'condition' => $t->condition,
                'severity' => $t->severity,
                'notes' => $t->notes,
                'is_active' => (bool) $t->is_active,
            ])->values()->all();

            $treatmentData = $treatmentLedgers->map(fn ($l) => [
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
            ])->values()->all();

            $invoicesData = $invoices->map(fn ($inv) => [
                'id' => (int) $inv->id,
                'branch_id' => (int) $inv->branch_id,
                'invoice_number' => $inv->invoice_number,
                'patient_id' => (int) $inv->patient_id,
                'doctor_id' => (int) $inv->doctor_id,
                'visit_id' => $inv->visit_id ? (int) $inv->visit_id : null,
                'invoice_status' => $inv->invoice_status,
                'payment_status' => $inv->canonicalPaymentStatus(),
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
            ])->values()->all();

            $paymentsData = $payments->map(fn ($p) => [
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
            ])->values()->all();

            $packagesData = $packages->map(fn ($pkg) => [
                'id' => (int) $pkg->id,
                'package_name' => $pkg->package_name,
                'payment_type' => $pkg->payment_type,
                'contract_amount' => (float) $pkg->contract_amount,
                'discount_percent' => (float) $pkg->discount_percent,
                'status' => $pkg->status,
            ])->values()->all();

            $schedulesData = $schedules->map(fn ($s) => [
                'id' => (int) $s->id,
                'branch_id' => (int) $s->branch_id,
                'dentist_user_id' => (int) $s->dentist_user_id,
                'day_of_week' => $s->day_of_week,
                'start_time' => $s->start_time,
                'end_time' => $s->end_time,
                'lunch_start' => $s->lunch_start,
                'lunch_end' => $s->lunch_end,
                'is_active' => (bool) $s->is_active,
            ])->values()->all();

            $auditData = $auditLogs->map(fn ($a) => [
                'id' => (int) $a->id,
                'action' => $a->action ?? $a->event_type,
                'event_type' => $a->action ?? $a->event_type,
                'actor_type' => $a->actor_type,
                'actor_id' => $a->actor_id ? (int) $a->actor_id : null,
                'user_id' => $a->actor_id ? (int) $a->actor_id : ($a->user_id ? (int) $a->user_id : null),
                'resource_type' => $a->resource_type,
                'resource_id' => $a->resource_id,
                'patient_id' => $a->patient_id ? (int) $a->patient_id : null,
                'branch_id' => $a->branch_id ? (int) $a->branch_id : null,
                'ip_address' => $a->ip_address,
                'context' => $a->context,
                'occurred_at' => $a->occurred_at?->toIso8601String() ?? $a->created_at?->toIso8601String(),
                'created_at' => $a->created_at?->toIso8601String(),
            ])->values()->all();

            // Manifest creation
            $recordCounts = [
                'branches' => count($branchesData),
                'staff' => count($staffData),
                'dentists' => count($dentistsData),
                'patients' => count($patients),
                'appointments' => count($appointmentsData),
                'queue_tickets' => count($queueData),
                'visits' => count($visitsData),
                'clinical_notes' => count($notesData),
                'note_amendments' => count($amendmentsData),
                'tooth_records' => count($toothData),
                'treatment_ledgers' => count($treatmentData),
                'invoices' => count($invoicesData),
                'payments' => count($paymentsData),
                'packages' => count($packagesData),
                'schedules' => count($schedulesData),
                'audit_logs' => count($auditData),
            ];

            $manifest = [
                'export_version' => '2.0',
                'export_id' => (int) $export->id,
                'scope' => $scope,
                'tenant_id' => $tenantId,
                'tenant_name' => $tenant->name,
                'branch_id' => $branchId,
                'exported_at' => now()->toIso8601String(),
                'requested_by_user_id' => (int) $export->requested_by_user_id,
                'record_counts' => $recordCounts,
            ];

            // Build full combined payload (satisfies Gate 2 integrity test contract & comprehensive export)
            $payload = [
                'export_version' => '2.0',
                'export_id' => (int) $export->id,
                'scope' => $scope,
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'exported_at' => now()->toIso8601String(),
                'manifest' => $manifest,
                'tenant' => [
                    'id' => (int) $tenant->id,
                    'name' => $tenant->name,
                    'slug' => $tenant->slug,
                    'timezone' => $tenant->timezone,
                    'currency' => $tenant->currency,
                    'operations_mode' => $tenant->operations_mode ?? 'team_based',
                    'status' => $tenant->status,
                ],
                'branches' => $branchesData,
                'staff' => $staffData,
                'dentists' => $dentistsData,
                'patients' => $patients->values()->all(),
                'appointments' => $appointmentsData,
                'queue_tickets' => $queueData,
                'visits' => $visitsData,
                'clinical_notes' => $notesData,
                'note_amendments' => $amendmentsData,
                'tooth_records' => $toothData,
                'treatment_ledgers' => $treatmentData,
                'invoices' => $invoicesData,
                'payment_transactions' => $paymentsData,
                'packages' => $packagesData,
                'schedules' => $schedulesData,
                'audit_logs' => $auditData,
                'metadata' => [
                    'total_branches' => count($branchesData),
                    'total_staff' => count($staffData),
                    'total_dentists' => count($dentistsData),
                    'total_patients' => count($patients),
                    'total_appointments' => count($appointmentsData),
                    'total_queue_tickets' => count($queueData),
                    'total_visits' => count($visitsData),
                    'total_clinical_notes' => count($notesData),
                    'total_tooth_records' => count($toothData),
                    'total_treatment_ledgers' => count($treatmentData),
                    'total_invoices' => count($invoicesData),
                    'total_payments' => count($paymentsData),
                ],
            ];

            $jsonContent = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

            // GATE 2: Confidentiality envelope encryption using AES-256-GCM
            $encryptedEnvelope = $this->cryptoService->encryptEnvelope($jsonContent, 'CLINICAL_ENC_KEY_V1');
            $checksum = hash('sha256', $encryptedEnvelope);
            $fileName = "exports/tenant_{$tenantId}/export_{$scope}_{$export->id}_".time().'.enc.json';

            Storage::disk('local')->put($fileName, $encryptedEnvelope);

            $export->update([
                'status' => 'completed',
                'archive_path' => $fileName,
                'checksum' => $checksum,
                'file_size_bytes' => strlen($encryptedEnvelope),
                'manifest' => $manifest,
                'expires_at' => now()->addDays(7),
                'completed_at' => now(),
            ]);

            SecurityAuditEvent::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'actor_type' => 'user',
                'actor_id' => $export->requested_by_user_id,
                'action' => 'data_export.completed',
                'resource_type' => 'data_export',
                'resource_id' => (string) $export->id,
                'patient_id' => null,
                'ip_address' => request()?->ip() ?? '127.0.0.1',
                'context' => [
                    'export_id' => $export->id,
                    'scope' => $scope,
                    'branch_id' => $branchId,
                    'checksum' => $checksum,
                    'file_size_bytes' => strlen($encryptedEnvelope),
                ],
                'occurred_at' => now(),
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

        return route('app.foundation.exports.download', ['export' => $export->id]);
    }
}
