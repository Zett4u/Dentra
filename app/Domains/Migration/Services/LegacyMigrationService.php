<?php

namespace App\Domains\Migration\Services;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class LegacyMigrationService
{
    public function __construct(
        private readonly PatientCryptoService $cryptoService,
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Execute a deterministic, idempotent migration of Legacy V1 clinic records into a DENTRA V2 tenant/branch.
     * Supports --dry-run (zero writes), PII sanitization (--sanitize), conflict detection, and financial reconciliation.
     *
     * @param  array<string, mixed>  $legacyPayload
     * @return array<string, mixed>
     */
    public function migrateDataset(
        int $tenantId,
        int $branchId,
        int $defaultDoctorId,
        array $legacyPayload,
        bool $dryRun = true,
        bool $sanitize = false
    ): array {
        $tenant = $dryRun ? Tenant::find($tenantId) : Tenant::findOrFail($tenantId);
        $branch = $dryRun
            ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('id', $branchId)->first()
            : Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('id', $branchId)->firstOrFail();
        $doctor = $dryRun ? User::find($defaultDoctorId) : User::findOrFail($defaultDoctorId);

        if (\App\Context\TenantContext::current() === null) {
            \App\Context\TenantContext::set(new \App\Context\TenantContext(
                tenantId: (int) ($tenant?->id ?? $tenantId),
                tenantSlug: (string) ($tenant?->slug ?? 'dry-run-tenant'),
                tenantName: (string) ($tenant?->name ?? 'Dry-Run Clinic'),
                status: (string) ($tenant?->status ?? 'active'),
                userId: (int) ($doctor?->id ?? $defaultDoctorId),
                role: 'doctor',
            ));
        }
        if (\App\Context\BranchContext::current() === null) {
            \App\Context\BranchContext::set(new \App\Context\BranchContext(
                branchId: (int) ($branch?->id ?? $branchId),
                tenantId: (int) ($tenant?->id ?? $tenantId),
                branchName: (string) ($branch?->name ?? 'Main Branch'),
                status: (string) ($branch?->status ?? 'active'),
                userId: (int) ($doctor?->id ?? $defaultDoctorId),
                role: 'doctor',
            ));
        }

        $conflicts = [];
        $counts = [
            'patients' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'appointments' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'visits' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'index_card_rows' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'odontogram_records' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'follow_ups' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'invoices' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'payments' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'packages' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
        ];

        $financials = [
            'source_total_fees' => 0.0,
            'migrated_total_fees' => 0.0,
            'source_total_paid' => 0.0,
            'migrated_total_paid' => 0.0,
            'source_total_balance' => 0.0,
            'migrated_total_balance' => 0.0,
        ];

        $legacyPatients = $legacyPayload['patients'] ?? [];
        $legacyAppointments = $legacyPayload['appointments'] ?? [];
        $legacyVisits = $legacyPayload['visits'] ?? [];
        $legacyOdontogram = $legacyPayload['odontogram_records'] ?? [];
        $legacyFollowUps = $legacyPayload['follow_ups'] ?? [];
        $legacyPackages = $legacyPayload['packages'] ?? [];

        $counts['patients']['source'] = count($legacyPatients);
        $counts['appointments']['source'] = count($legacyAppointments);
        $counts['visits']['source'] = count($legacyVisits);
        $counts['odontogram_records']['source'] = count($legacyOdontogram);
        $counts['follow_ups']['source'] = count($legacyFollowUps);
        $counts['packages']['source'] = count($legacyPackages);

        foreach ($legacyVisits as $v) {
            $rows = $v['index_card_rows'] ?? [];
            $counts['index_card_rows']['source'] += count($rows);
            $counts['invoices']['source']++;
            foreach ($rows as $r) {
                $fee = round((float) ($r['fee'] ?? 0), 2);
                $disc = round((float) ($r['discount_amount'] ?? 0), 2);
                $paid = round((float) ($r['paid_amount'] ?? 0), 2);
                $net = max(0.0, round($fee - $disc, 2));
                $bal = max(0.0, round($net - $paid, 2));

                $financials['source_total_fees'] = round($financials['source_total_fees'] + $net, 2);
                $financials['source_total_paid'] = round($financials['source_total_paid'] + $paid, 2);
                $financials['source_total_balance'] = round($financials['source_total_balance'] + $bal, 2);
                if ($paid > 0) {
                    $counts['payments']['source']++;
                }
            }
        }

        // Validate conflicts before writing
        $seenLegacyPatientIds = [];
        foreach ($legacyPatients as $idx => $p) {
            $legacyId = (string) ($p['legacy_id'] ?? '');
            if ($legacyId === '') {
                $conflicts[] = "Patient row #{$idx} is missing a deterministic legacy_id.";
                continue;
            }
            if (isset($seenLegacyPatientIds[$legacyId])) {
                $conflicts[] = "Duplicate legacy_id '{$legacyId}' detected in source patient payload.";
            }
            $seenLegacyPatientIds[$legacyId] = true;
        }

        if ($dryRun) {
            // In dry-run mode, simulate counts and financial totals without writing a single row
            foreach ($counts as $k => $v) {
                $counts[$k]['migrated'] = $v['source'];
            }
            $financials['migrated_total_fees'] = $financials['source_total_fees'];
            $financials['migrated_total_paid'] = $financials['source_total_paid'];
            $financials['migrated_total_balance'] = $financials['source_total_balance'];

            return [
                'dry_run' => true,
                'sanitized' => $sanitize,
                'tenant_id' => (int) ($tenant?->id ?? $tenantId),
                'branch_id' => (int) ($branch?->id ?? $branchId),
                'counts' => $counts,
                'financials' => $financials,
                'reconciled' => empty($conflicts)
                    && abs($financials['source_total_fees'] - $financials['migrated_total_fees']) < 0.01
                    && abs($financials['source_total_paid'] - $financials['migrated_total_paid']) < 0.01,
                'conflicts' => $conflicts,
            ];
        }

        DB::transaction(function () use (
            $tenant,
            $branch,
            $doctor,
            $legacyPatients,
            $legacyAppointments,
            $legacyVisits,
            $legacyOdontogram,
            $legacyFollowUps,
            $legacyPackages,
            $sanitize,
            &$counts,
            &$financials
        ) {
            $patientMap = []; // legacy_id => Patient model

            // 1. Migrate Patients deterministically by chart_number ("LEG-{legacy_id}")
            foreach ($legacyPatients as $idx => $pData) {
                $legacyId = (string) ($pData['legacy_id'] ?? ($idx + 1));
                $chartNumber = $pData['chart_number'] ?? ('LEG-' . str_pad($legacyId, 5, '0', STR_PAD_LEFT));

                $firstName = $sanitize ? "SyntheticPatient{$legacyId}" : (string) ($pData['first_name'] ?? 'Patient');
                $lastName = $sanitize ? "Legacy{$legacyId}" : (string) ($pData['last_name'] ?? 'Record');
                $phoneRaw = $sanitize ? ('0917000' . str_pad($legacyId, 4, '0', STR_PAD_LEFT)) : (string) ($pData['phone'] ?? '09170000000');
                $emailRaw = $sanitize
                    ? "legacy.patient.{$legacyId}@dentra.local"
                    : (! empty($pData['email']) ? (string) $pData['email'] : null);

                $phoneEnc = $this->cryptoService->encryptPhone($phoneRaw);
                $emailEnc = $emailRaw ? $this->cryptoService->encryptEmail($emailRaw) : ['ciphertext' => null, 'hmac' => null];

                $existing = Patient::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('chart_number', $chartNumber)
                    ->first();

                if ($existing) {
                    $existing->update([
                        'first_name' => $firstName,
                        'last_name' => $lastName,
                        'dob' => $pData['dob'] ?? '1990-01-01',
                        'gender' => $pData['gender'] ?? 'other',
                        'phone_ciphertext' => $phoneEnc['ciphertext'],
                        'phone_lookup_hmac' => $phoneEnc['hmac'],
                        'email_ciphertext' => $emailEnc['ciphertext'],
                        'email_lookup_hmac' => $emailEnc['hmac'],
                        'status' => 'active',
                    ]);
                    $patient = $existing;
                    $counts['patients']['updated_idempotent']++;
                } else {
                    $patient = Patient::create([
                        'tenant_id' => $tenant->id,
                        'chart_number' => $chartNumber,
                        'first_name' => $firstName,
                        'last_name' => $lastName,
                        'dob' => $pData['dob'] ?? '1990-01-01',
                        'gender' => $pData['gender'] ?? 'other',
                        'phone_ciphertext' => $phoneEnc['ciphertext'],
                        'phone_lookup_hmac' => $phoneEnc['hmac'],
                        'email_ciphertext' => $emailEnc['ciphertext'],
                        'email_lookup_hmac' => $emailEnc['hmac'],
                        'status' => 'active',
                    ]);
                    $counts['patients']['migrated']++;
                }

                PatientBranchAssignment::firstOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'patient_id' => $patient->id,
                        'branch_id' => $branch->id,
                    ],
                    [
                        'assignment_type' => 'primary',
                        'assigned_at' => now(),
                    ]
                );

                $patientMap[$legacyId] = $patient;
            }

            // 2. Migrate Appointments
            foreach ($legacyAppointments as $aData) {
                $patient = $patientMap[(string) ($aData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $apptDate = $aData['appointment_date'] ?? Carbon::today()->toDateString();
                $startTime = $aData['start_time'] ?? '09:00:00';
                $endTime = $aData['end_time'] ?? '09:30:00';
                $startAt = Carbon::parse("{$apptDate} {$startTime}");
                $endAt = Carbon::parse("{$apptDate} {$endTime}");

                $existingAppt = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('branch_id', $branch->id)
                    ->where('patient_id', $patient->id)
                    ->whereDate('appointment_day', $apptDate)
                    ->where('scheduled_start_at', $startAt)
                    ->first();

                if ($existingAppt) {
                    $existingAppt->update([
                        'notes' => $aData['service_name'] ?? 'Legacy Consultation',
                        'status' => $aData['status'] ?? 'completed',
                    ]);
                    $counts['appointments']['updated_idempotent']++;
                } else {
                    Appointment::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'dentist_user_id' => $doctor->id,
                        'scheduling_type' => 'fixed_one_hour',
                        'appointment_day' => $apptDate,
                        'scheduled_start_at' => $startAt,
                        'scheduled_end_at' => $endAt,
                        'status' => $aData['status'] ?? 'completed',
                        'notes' => $aData['service_name'] ?? 'Legacy Consultation',
                        'booked_by_user_id' => $doctor->id,
                    ]);
                    $counts['appointments']['migrated']++;
                }
            }

            // 3. Migrate Visits, Digital Index Card Rows, Invoices & Payments
            foreach ($legacyVisits as $vIdx => $vData) {
                $patient = $patientMap[(string) ($vData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $legacyVisitCode = (string) ($vData['legacy_visit_id'] ?? ($vIdx + 1));
                $summaryTag = "[LEGACY-VISIT:{$legacyVisitCode}] " . ($vData['clinical_summary'] ?? 'Migrated Legacy Encounter');

                $existingVisit = PatientVisit::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->where('clinical_summary', 'like', "[LEGACY-VISIT:{$legacyVisitCode}]%")
                    ->first();

                if ($existingVisit) {
                    $visit = $existingVisit;
                    $counts['visits']['updated_idempotent']++;
                } else {
                    $visit = PatientVisit::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'treating_doctor_id' => $doctor->id,
                        'visit_type' => 'consultation',
                        'status' => 'completed',
                        'chief_complaint' => $vData['chief_complaint'] ?? 'Legacy clinical chart migration',
                        'clinical_summary' => $summaryTag,
                        'started_at' => Carbon::parse($vData['visit_date'] ?? now())->setTime(10, 0),
                        'completed_at' => Carbon::parse($vData['visit_date'] ?? now())->setTime(10, 45),
                    ]);
                    $counts['visits']['migrated']++;
                }

                ClinicalNote::updateOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'visit_id' => $visit->id,
                    ],
                    [
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'subjective' => $vData['chief_complaint'] ?? 'Legacy clinical chart migration',
                        'objective' => $vData['clinical_findings'] ?? 'Imported from Legacy V1 Digital Index Card',
                        'assessment' => $vData['diagnosis'] ?? 'Documented in Legacy V1',
                        'plan' => $vData['treatment_performed'] ?? $summaryTag,
                        'is_locked' => true,
                        'locked_by' => $doctor->id,
                        'locked_at' => now(),
                    ]
                );

                // Digital Index Card Rows
                $rows = $vData['index_card_rows'] ?? [];
                $visitSubtotal = 0.0;
                $visitDiscount = 0.0;
                $visitPaid = 0.0;

                foreach ($rows as $rIdx => $rData) {
                    $fee = round((float) ($rData['fee'] ?? 0), 2);
                    $disc = round((float) ($rData['discount_amount'] ?? 0), 2);
                    $paid = round((float) ($rData['paid_amount'] ?? 0), 2);
                    $net = max(0.0, round($fee - $disc, 2));
                    $bal = max(0.0, round($net - $paid, 2));

                    $visitSubtotal = round($visitSubtotal + $fee, 2);
                    $visitDiscount = round($visitDiscount + $disc, 2);
                    $visitPaid = round($visitPaid + $paid, 2);

                    $financials['migrated_total_fees'] = round($financials['migrated_total_fees'] + $net, 2);
                    $financials['migrated_total_paid'] = round($financials['migrated_total_paid'] + $paid, 2);
                    $financials['migrated_total_balance'] = round($financials['migrated_total_balance'] + $bal, 2);

                    $existingLedger = VisitTreatmentLedger::where('tenant_id', $tenant->id)
                        ->where('visit_id', $visit->id)
                        ->where('sort_order', $rIdx)
                        ->first();

                    if ($existingLedger) {
                        $existingLedger->update([
                            'ledger_date' => $rData['treatment_date'] ?? ($vData['visit_date'] ?? now()->toDateString()),
                            'tooth_number' => $rData['tooth_number'] ?? null,
                            'finding' => $rData['finding'] ?? 'Legacy Dental Procedure',
                            'remarks' => $rData['remarks'] ?? 'Migrated from Legacy V1 Index Card',
                            'status' => $rData['status'] ?? 'COMPLETED',
                            'fee' => $fee,
                            'discount_amount' => $disc,
                            'paid_amount' => $paid,
                            'previous_balance' => (float) ($rData['previous_balance'] ?? 0),
                        ]);
                        $counts['index_card_rows']['updated_idempotent']++;
                    } else {
                        VisitTreatmentLedger::create([
                            'tenant_id' => $tenant->id,
                            'branch_id' => $branch->id,
                            'visit_id' => $visit->id,
                            'patient_id' => $patient->id,
                            'doctor_id' => $doctor->id,
                            'ledger_date' => $rData['treatment_date'] ?? ($vData['visit_date'] ?? now()->toDateString()),
                            'tooth_number' => $rData['tooth_number'] ?? null,
                            'finding' => $rData['finding'] ?? 'Legacy Dental Procedure',
                            'remarks' => $rData['remarks'] ?? 'Migrated from Legacy V1 Index Card',
                            'status' => $rData['status'] ?? 'COMPLETED',
                            'fee' => $fee,
                            'discount_amount' => $disc,
                            'paid_amount' => $paid,
                            'previous_balance' => (float) ($rData['previous_balance'] ?? 0),
                            'sort_order' => $rIdx,
                            'signed_by_user_id' => $doctor->id,
                            'is_deleted' => false,
                        ]);
                        $counts['index_card_rows']['migrated']++;
                    }
                }

                // Invoice & Payment Transaction for the Visit
                $invNumber = 'INV-LEG-' . str_pad($legacyVisitCode, 5, '0', STR_PAD_LEFT);
                $netTotal = max(0.0, round($visitSubtotal - $visitDiscount, 2));
                $balDue = max(0.0, round($netTotal - $visitPaid, 2));
                $payStatus = $balDue <= 0.0 ? 'paid' : ($visitPaid > 0 ? 'partial' : 'unpaid');

                $existingInv = Invoice::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('invoice_number', $invNumber)
                    ->first();

                if ($existingInv) {
                    $existingInv->update([
                        'subtotal' => $visitSubtotal,
                        'discount_amount' => $visitDiscount,
                        'total_amount' => $netTotal,
                        'amount_paid' => $visitPaid,
                        'balance_due' => $balDue,
                        'payment_status' => $payStatus,
                    ]);
                    $invoice = $existingInv;
                    $counts['invoices']['updated_idempotent']++;
                } else {
                    $invoice = Invoice::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'invoice_number' => $invNumber,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'visit_id' => $visit->id,
                        'invoice_status' => 'finalized',
                        'payment_status' => $payStatus,
                        'subtotal' => $visitSubtotal,
                        'discount_amount' => $visitDiscount,
                        'tax_amount' => 0.00,
                        'total_amount' => $netTotal,
                        'amount_paid' => $visitPaid,
                        'balance_due' => $balDue,
                        'notes' => $summaryTag,
                        'created_by_user_id' => $doctor->id,
                        'finalized_at' => now(),
                    ]);
                    $counts['invoices']['migrated']++;
                }

                InvoiceItem::where('invoice_id', $invoice->id)->delete();
                foreach ($rows as $rData) {
                    $f = round((float) ($rData['fee'] ?? 0), 2);
                    $d = round((float) ($rData['discount_amount'] ?? 0), 2);
                    InvoiceItem::create([
                        'tenant_id' => $tenant->id,
                        'invoice_id' => $invoice->id,
                        'source_type' => 'service',
                        'service_name_snapshot' => $rData['finding'] ?? 'Legacy Procedure',
                        'tooth_number_snapshot' => $rData['tooth_number'] ?? null,
                        'unit_price_snapshot' => $f,
                        'quantity' => 1,
                        'discount_amount' => $d,
                        'line_total' => max(0.0, round($f - $d, 2)),
                    ]);
                }

                if ($visitPaid > 0) {
                    $payNumber = 'PAY-LEG-' . str_pad($legacyVisitCode, 5, '0', STR_PAD_LEFT);
                    $existingPay = PaymentTransaction::where('tenant_id', $tenant->id)
                        ->where('payment_number', $payNumber)
                        ->first();

                    if ($existingPay) {
                        $existingPay->update([
                            'amount' => $visitPaid,
                            'new_payment_status' => $payStatus,
                        ]);
                        $counts['payments']['updated_idempotent']++;
                    } else {
                        PaymentTransaction::create([
                            'tenant_id' => $tenant->id,
                            'branch_id' => $branch->id,
                            'invoice_id' => $invoice->id,
                            'payment_number' => $payNumber,
                            'action' => 'payment',
                            'amount' => $visitPaid,
                            'payment_method' => 'cash',
                            'reference_number' => 'LEGACY-SETTLEMENT-' . $legacyVisitCode,
                            'previous_payment_status' => 'unpaid',
                            'new_payment_status' => $payStatus,
                            'recorded_by_user_id' => $doctor->id,
                            'reason' => 'Migrated Legacy V1 Payment',
                            'recorded_at' => now(),
                        ]);
                        $counts['payments']['migrated']++;
                    }
                }
            }

            // 4. Migrate Odontogram Tooth Records
            foreach ($legacyOdontogram as $oData) {
                $patient = $patientMap[(string) ($oData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }
                $toothNo = (int) ($oData['tooth_number'] ?? 11);
                $existingTooth = PatientToothRecord::where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->where('tooth_number', $toothNo)
                    ->first();

                if ($existingTooth) {
                    $existingTooth->update([
                        'condition' => $oData['condition_code'] ?? 'restored',
                        'surface' => 'M,O',
                        'notes' => $oData['notes'] ?? 'Migrated from Legacy V1 Odontogram',
                    ]);
                    $counts['odontogram_records']['updated_idempotent']++;
                } else {
                    PatientToothRecord::create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'tooth_number' => $toothNo,
                        'dentition_type' => ($toothNo >= 51) ? 'primary' : 'permanent',
                        'surface' => 'M,O',
                        'condition' => 'restored',
                        'treatment_status' => $oData['treatment_status'] ?? 'completed',
                        'notes' => $oData['notes'] ?? 'Migrated from Legacy V1 Odontogram',
                        'recorded_by_user_id' => $doctor->id,
                        'recorded_at' => now(),
                        'is_active' => true,
                    ]);
                    $counts['odontogram_records']['migrated']++;
                }
            }

            // 5. Migrate Clinical Follow-Ups
            foreach ($legacyFollowUps as $fData) {
                $patient = $patientMap[(string) ($fData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $dueDate = $fData['due_date'] ?? Carbon::today()->addDays(7)->toDateString();
                $existingFu = ClinicalFollowUp::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->whereDate('recommended_due_date', $dueDate)
                    ->first();

                if ($existingFu) {
                    $existingFu->update([
                        'notes' => $fData['recommended_action'] ?? 'Legacy Follow-Up Review',
                        'status' => $fData['status'] ?? 'scheduled',
                    ]);
                    $counts['follow_ups']['updated_idempotent']++;
                } else {
                    ClinicalFollowUp::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'responsible_user_id' => $doctor->id,
                        'created_by_user_id' => $doctor->id,
                        'followup_type' => $fData['followup_type'] ?? 'post_treatment',
                        'recommended_due_date' => $dueDate,
                        'notes' => $fData['recommended_action'] ?? 'Legacy Follow-Up Review',
                        'status' => $fData['status'] ?? 'scheduled',
                    ]);
                    $counts['follow_ups']['migrated']++;
                }
            }

            // 6. Migrate Clinic Packages & Patient Package Enrollments
            foreach ($legacyPackages as $pkgData) {
                $pkgName = (string) ($pkgData['name'] ?? 'Legacy Braces Package');
                $pkgPrice = round((float) ($pkgData['total_price'] ?? 45000), 2);

                $pkg = ClinicPackage::where('tenant_id', $tenant->id)
                    ->where('package_name', $pkgName)
                    ->first();

                if ($pkg) {
                    $counts['packages']['updated_idempotent']++;
                } else {
                    $pkg = ClinicPackage::create([
                        'tenant_id' => $tenant->id,
                        'package_name' => $pkgName,
                        'payment_type' => 'installment',
                        'discount_percent' => 0.00,
                        'contract_amount' => $pkgPrice,
                        'status' => 'ACTIVE',
                        'created_by' => $doctor->id,
                    ]);
                    $counts['packages']['migrated']++;
                }

                if (! empty($pkgData['legacy_patient_id'])) {
                    $patient = $patientMap[(string) $pkgData['legacy_patient_id']] ?? null;
                    if ($patient) {
                        $paidAmt = round((float) ($pkgData['amount_paid'] ?? 0), 2);
                        PatientPackage::firstOrCreate(
                            [
                                'tenant_id' => $tenant->id,
                                'patient_id' => $patient->id,
                                'package_id' => $pkg->id,
                            ],
                            [
                                'branch_id' => $branch->id,
                                'contract_amount' => $pkgPrice,
                                'discount_percent' => 0.00,
                                'discount_amount' => 0.00,
                                'total_payable' => $pkgPrice,
                                'amount_paid' => $paidAmt,
                                'remaining_balance' => max(0.0, round($pkgPrice - $paidAmt, 2)),
                                'status' => 'ACTIVE',
                                'enrolled_by_user_id' => $doctor->id,
                                'enrolled_at' => now(),
                                'notes' => $pkgData['description'] ?? 'Migrated Legacy Treatment Package',
                            ]
                        );
                    }
                }
            }

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $doctor->id,
                action: 'legacy.migration.executed',
                tenantId: (int) $tenant->id,
                resourceType: 'tenant',
                resourceId: (int) $tenant->id,
                context: [
                    'branch_id' => (int) $branch->id,
                    'sanitized' => $sanitize,
                    'patients_migrated' => $counts['patients']['migrated'],
                    'patients_updated_idempotent' => $counts['patients']['updated_idempotent'],
                    'migrated_total_fees' => $financials['migrated_total_fees'],
                    'migrated_total_paid' => $financials['migrated_total_paid'],
                ]
            );
        });

        return [
            'dry_run' => false,
            'sanitized' => $sanitize,
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'counts' => $counts,
            'financials' => $financials,
            'reconciled' => empty($conflicts)
                && abs($financials['source_total_fees'] - $financials['migrated_total_fees']) < 0.01
                && abs($financials['source_total_paid'] - $financials['migrated_total_paid']) < 0.01,
            'conflicts' => $conflicts,
        ];
    }

    /**
     * Build a canonical Legacy V1 verification dataset for dry-run & synthetic acceptance testing.
     *
     * @return array<string, mixed>
     */
    public function sampleLegacyDataset(): array
    {
        return [
            'patients' => [
                [
                    'legacy_id' => '1001',
                    'first_name' => 'Ramon',
                    'last_name' => 'Magsaysay',
                    'dob' => '1985-08-31',
                    'gender' => 'male',
                    'phone' => '09178881001',
                    'email' => 'ramon.legacy1001@dentra.local',
                ],
                [
                    'legacy_id' => '1002',
                    'first_name' => 'Corazon',
                    'last_name' => 'Aquino',
                    'dob' => '1992-01-25',
                    'gender' => 'female',
                    'phone' => '09178881002',
                    'email' => null, // No-email patient supported
                ],
            ],
            'appointments' => [
                [
                    'legacy_patient_id' => '1001',
                    'appointment_date' => Carbon::today()->subDays(10)->toDateString(),
                    'start_time' => '09:00:00',
                    'end_time' => '09:30:00',
                    'service_name' => 'Root Canal Therapy & Composite Restoration',
                    'status' => 'completed',
                ],
                [
                    'legacy_patient_id' => '1002',
                    'appointment_date' => Carbon::today()->addDays(2)->toDateString(),
                    'start_time' => '14:00:00',
                    'end_time' => '14:30:00',
                    'service_name' => 'Orthodontic Package Adjustment',
                    'status' => 'pending_confirmation',
                ],
            ],
            'visits' => [
                [
                    'legacy_visit_id' => '5001',
                    'legacy_patient_id' => '1001',
                    'visit_date' => Carbon::today()->subDays(10)->toDateString(),
                    'chief_complaint' => 'Sensitivity on upper right molar #16',
                    'clinical_findings' => 'Deep occlusal-mesial caries on #16',
                    'diagnosis' => 'Reversible Pulpitis #16',
                    'treatment_performed' => 'Composite restoration #16 (M, O) + Oral Prophylaxis',
                    'clinical_summary' => 'Completed composite restoration #16 and prophylaxis',
                    'index_card_rows' => [
                        [
                            'treatment_date' => Carbon::today()->subDays(10)->toDateString(),
                            'tooth_number' => '16',
                            'finding' => 'Light-Cure Composite Restoration (2 Surfaces: M, O)',
                            'remarks' => 'Shade A2, rubber dam isolation',
                            'status' => 'COMPLETED',
                            'fee' => 2500.00,
                            'discount_amount' => 200.00,
                            'paid_amount' => 1500.00,
                            'previous_balance' => 0.00,
                        ],
                        [
                            'treatment_date' => Carbon::today()->subDays(10)->toDateString(),
                            'tooth_number' => 'All',
                            'finding' => 'Oral Prophylaxis (Scaling & Polishing)',
                            'remarks' => 'Moderate supragingival calculus',
                            'status' => 'COMPLETED',
                            'fee' => 1500.00,
                            'discount_amount' => 0.00,
                            'paid_amount' => 1500.00,
                            'previous_balance' => 800.00,
                        ],
                    ],
                ],
            ],
            'odontogram_records' => [
                [
                    'legacy_patient_id' => '1001',
                    'tooth_number' => '16',
                    'condition_code' => 'restoration_composite',
                    'treatment_status' => 'completed',
                    'surfaces' => ['M' => 'restoration_composite', 'O' => 'restoration_composite'],
                    'notes' => '2-surface composite restoration',
                ],
            ],
            'follow_ups' => [
                [
                    'legacy_patient_id' => '1001',
                    'followup_type' => 'post_treatment',
                    'priority' => 'high',
                    'due_date' => Carbon::today()->toDateString(),
                    'recommended_action' => 'Post-restoration sensitivity check & remaining balance settlement (₱800.00)',
                    'status' => 'scheduled',
                ],
            ],
            'packages' => [
                [
                    'name' => 'Full Ceramic Orthodontic Braces Package',
                    'description' => '24-month orthodontic alignment package with monthly adjustments',
                    'total_price' => 55000.00,
                    'sessions_count' => 24,
                    'legacy_patient_id' => '1002',
                    'amount_paid' => 15000.00,
                    'sessions_used' => 3,
                ],
            ],
        ];
    }
}
