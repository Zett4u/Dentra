<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\BranchCapacityService;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\LedgerEditLog;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use DomainException;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class CompleteClinicalEncounterAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher,
        private readonly CreateInvoiceFromVisitAction $createInvoiceAction
    ) {}

    /**
     * Atomically complete a patient clinical visit, release dental chair session,
     * record explicit follow-up decision, finalize treatment ledger rows, and determine receipt issuance.
     *
     * @param  array{
     *     clinical_summary?: ?string,
     *     follow_up_decision?: string,
     *     linked_appointment_id?: ?int,
     *     follow_up_date?: ?string,
     *     follow_up_time?: ?string,
     *     follow_up_scheduling_type?: ?string,
     *     follow_up_notes?: ?string,
     *     follow_up_dentist_id?: ?int
     * }  $data
     * @return array{
     *     success: bool,
     *     visit: PatientVisit,
     *     follow_up_appointment: ?Appointment,
     *     receipt: ?array,
     *     show_receipt: bool,
     *     payment_status: string,
     *     message: string
     * }
     */
    public function execute(PatientVisit $visit, User $actor, array $data = []): array
    {
        // 1. Strict Tenant, Subscription & Branch Boundary Isolation
        $tenantId = (int) TenantContext::current()->getTenantId();
        if ((int) $visit->tenant_id !== $tenantId) {
            throw new AccessDeniedHttpException('Cross-tenant clinical access is strictly denied.');
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            throw new AccessDeniedHttpException('READ_ONLY_MODE: Cannot complete clinical encounters while subscription is in read-only mode.');
        }

        $branchContext = BranchContext::current();
        $activeBranchId = (int) ($branchContext?->getBranchId() ?? 0);
        if ($activeBranchId > 0 && ! ($branchContext?->isOrgAdminBypass() ?? false) && (int) $visit->branch_id !== $activeBranchId) {
            throw new AccessDeniedHttpException('Cross-branch encounter completion is prohibited.');
        }

        $tenantMembership = TenantMembership::where('tenant_id', $visit->tenant_id)
            ->where('user_id', $actor->id)
            ->where('status', 'active')
            ->first();

        if (! $tenantMembership) {
            throw new AccessDeniedHttpException('Actor is not a member of this clinic tenant.');
        }

        // 2. Strict Verified Dentist Credential & Branch Membership Governance (waived for authorized clinicians in Solo Practice mode)
        $tenantContext = TenantContext::current();
        $tenantOperationsMode = $tenantContext?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext?->getOperationsMode() ?? Branch::withoutGlobalScopes()->find((int) $visit->branch_id)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantMembership->role ?: ($tenantContext?->getRole() ?: $actor->role);
        $isSoloClinician = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true);

        if (! $isSoloClinician && ! $actor->isVerifiedDentist($tenantId)) {
            throw new AccessDeniedHttpException('Only a verified dentist may complete a clinical encounter.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $visit->tenant_id)
            ->exists();

        if ($tenantTracksBranches && ! ($branchContext?->isOrgAdminBypass() ?? false)) {
            if (! $actor->getActiveBranchMembership((int) $visit->tenant_id, (int) $visit->branch_id)) {
                throw new AccessDeniedHttpException('Doctor is not authorized for this branch encounter.');
            }
        }

        $attendingDoctorId = (int) ($visit->treating_doctor_id ?: $visit->doctor_id ?: 0);
        if ($attendingDoctorId > 0 && (int) $actor->id !== $attendingDoctorId) {
            $actorRole = strtolower((string) ($actor->getActiveTenantMembership((int) $visit->tenant_id)?->role ?? ''));
            if (! in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true)) {
                throw new AccessDeniedHttpException('Only the attending doctor for this active consultation can complete this encounter.');
            }
        }

        // 3. State Invariant: Must be active 'open' visit
        if ($visit->status !== 'open') {
            throw new ConflictHttpException("Only an active open clinical encounter can be completed (current status: {$visit->status}).");
        }

        return DB::transaction(function () use ($visit, $actor, $data, $tenantTracksBranches) {
            // Re-fetch and lock visit row to prevent concurrent checkout races
            $lockedVisit = PatientVisit::where('id', $visit->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedVisit->status !== 'open') {
                throw new ConflictHttpException("Only an active open clinical encounter can be completed (current status: {$lockedVisit->status}).");
            }

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $visit->tenant_id)
                ->find($visit->branch_id);
            $branchTimezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $nowBranch = CarbonImmutable::now($branchTimezone);

            // 4. Summarize Treatment Ledger Rows (integer-cents safe; exclude cancelled procedures from billable charges)
            $ledgerRows = VisitTreatmentLedger::where('tenant_id', $visit->tenant_id)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->orderBy('sort_order')
                ->orderBy('id', 'asc')
                ->lockForUpdate()
                ->get();

            $billableRows = $ledgerRows->filter(fn ($r) => strtolower(trim((string) ($r->status ?? ''))) !== 'cancelled');
            $totalFeeCents = 0;
            $totalDiscountCents = 0;
            $totalPaidCents = 0;
            foreach ($billableRows as $r) {
                $f = max(0, PatientFinancialSummaryService::toCents($r->fee));
                $d = min($f, max(0, PatientFinancialSummaryService::toCents($r->discount_amount)));
                $totalFeeCents += $f;
                $totalDiscountCents += $d;
                $totalPaidCents += max(0, PatientFinancialSummaryService::toCents($r->paid_amount));
            }
            $totalFee = PatientFinancialSummaryService::fromCents($totalFeeCents);
            $totalDiscount = PatientFinancialSummaryService::fromCents($totalDiscountCents);
            $totalBilled = PatientFinancialSummaryService::fromCents(max(0, $totalFeeCents - $totalDiscountCents));
            $totalPaid = PatientFinancialSummaryService::fromCents($totalPaidCents);
            $appliedCheckoutPay = 0.0;

            // Apply checkout payment if recorded directly in completion modal (with idempotency check)
            if (! empty($data['payment_amount']) && (float) $data['payment_amount'] > 0) {
                $idemKey = ! empty($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;
                if ($idemKey !== null && $idemKey !== '') {
                    $escapedKey = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $idemKey);
                    $alreadyProcessed = \App\Models\PaymentTransaction::where('tenant_id', $visit->tenant_id)
                        ->whereRaw("notes LIKE ? ESCAPE '!'", ["%[idempotency:{$escapedKey}]%"])
                        ->exists();
                    if ($alreadyProcessed) {
                        throw new ConflictHttpException("Duplicate checkout payment rejected for idempotency key '{$idemKey}'.");
                    }
                }

                $checkoutPay = PatientFinancialSummaryService::fromCents(PatientFinancialSummaryService::toCents($data['payment_amount']));
                $unpaid = max(0.0, round($totalBilled - $totalPaid, 2));
                $toApply = min($checkoutPay, $unpaid);
                if ($toApply > 0) {
                    $remainingCents = PatientFinancialSummaryService::toCents($toApply);
                    $targetLedgerId = ! empty($data['target_ledger_id']) ? (int) $data['target_ledger_id'] : 0;
                    $orderedRows = $targetLedgerId > 0
                        ? $billableRows->sortBy(fn ($r) => ((int) $r->id === $targetLedgerId ? 0 : 1))->values()
                        : $billableRows;
                    foreach ($orderedRows as $row) {
                        if ($remainingCents <= 0) {
                            break;
                        }
                        $rowFeeCents = max(0, PatientFinancialSummaryService::toCents($row->fee));
                        $rowDiscCents = min($rowFeeCents, max(0, PatientFinancialSummaryService::toCents($row->discount_amount)));
                        $rowNetCents = max(0, $rowFeeCents - $rowDiscCents);
                        $rowPaidCents = max(0, PatientFinancialSummaryService::toCents($row->paid_amount));
                        $rowDueCents = max(0, $rowNetCents - $rowPaidCents);
                        if ($rowDueCents > 0) {
                            $oldPaid = number_format(PatientFinancialSummaryService::fromCents($rowPaidCents), 2, '.', '');
                            $payThisCents = min($rowDueCents, $remainingCents);
                            $newPaid = PatientFinancialSummaryService::fromCents($rowPaidCents + $payThisCents);
                            $row->paid_amount = $newPaid;
                            $rowDueAfterCents = max(0, $rowDueCents - $payThisCents);
                            if ($rowNetCents > 0 && $rowDueAfterCents === 0) {
                                $row->status = ($row->status === 'locked') ? 'locked' : 'completed';
                            } elseif ($rowDueAfterCents > 0) {
                                $row->status = 'partial';
                            }
                            $row->save();

                            LedgerEditLog::create([
                                'tenant_id' => $visit->tenant_id,
                                'branch_id' => (int) ($row->branch_id ?: $visit->branch_id),
                                'ledger_id' => (int) $row->id,
                                'visit_id' => (int) $visit->id,
                                'patient_id' => (int) $visit->patient_id,
                                'doctor_id' => (int) ($row->doctor_id ?: $visit->treating_doctor_id ?: $actor->id),
                                'field_changed' => 'paid_amount',
                                'old_value' => $oldPaid,
                                'new_value' => number_format($newPaid, 2, '.', ''),
                                'edit_reason' => 'Doctor Chair Visit Checkout Payment',
                                'edited_by_user_id' => (int) $actor->id,
                            ]);

                            $remainingCents -= $payThisCents;
                        }
                    }
                    $appliedCheckoutPay = $toApply;
                    $totalPaid = round($totalPaid + $toApply, 2);
                }
            }

            // Apply subscription / package payment if recorded directly in completion modal
            $packagePaymentRecord = null;
            $pkgPaymentAmount = 0.0;
            $patientPackage = null;
            if (! empty($data['package_payment_amount']) && (float) $data['package_payment_amount'] > 0) {
                $requestedPkgAmount = round((float) $data['package_payment_amount'], 2);
                $packageQuery = \App\Models\PatientPackage::where('tenant_id', $visit->tenant_id)
                    ->where('patient_id', $visit->patient_id)
                    ->where('status', 'ACTIVE');

                if (! empty($data['patient_package_id'])) {
                    $packageQuery->where('id', (int) $data['patient_package_id']);
                }

                $patientPackage = $packageQuery->lockForUpdate()->first();

                if ($patientPackage) {
                    $pkgBalance = (float) $patientPackage->remaining_balance;
                    $actualPkgPay = min($requestedPkgAmount, $pkgBalance);

                    if ($actualPkgPay > 0) {
                        $newPkgBal = max(0.00, round($pkgBalance - $actualPkgPay, 2));

                        $packagePaymentRecord = \App\Models\PackagePayment::create([
                            'tenant_id' => $visit->tenant_id,
                            'branch_id' => $visit->branch_id,
                            'patient_package_id' => $patientPackage->id,
                            'amount_paid' => $actualPkgPay,
                            'previous_balance' => $pkgBalance,
                            'new_balance' => $newPkgBal,
                            'status' => 'completed',
                            'payment_date' => $nowBranch->toDateString(),
                            'recorded_by_user_id' => $actor->id,
                            'payment_method' => $data['payment_method'] ?? 'cash',
                            'remarks' => 'Collected during clinical encounter completion #' . $visit->id,
                            'visit_id' => $visit->id,
                        ]);

                        $patientPackage->remaining_balance = $newPkgBal;
                        $patientPackage->amount_paid = round((float) $patientPackage->amount_paid + $actualPkgPay, 2);
                        if ($newPkgBal <= 0.001) {
                            $patientPackage->status = 'COMPLETED';
                            $patientPackage->completed_at = now();
                        }
                        $patientPackage->save();

                        $pkgPaymentAmount = $actualPkgPay;
                        $totalBilled += $actualPkgPay;
                        $totalPaid += $actualPkgPay;
                    }
                }
            }

            $balanceDue = max(0, $totalBilled - $totalPaid);

            // Sign any unsigned ledger rows for this visit
            VisitTreatmentLedger::where('tenant_id', $visit->tenant_id)
                ->where('visit_id', $visit->id)
                ->whereNull('signed_by_user_id')
                ->update(['signed_by_user_id' => $actor->id]);

            // 5. Explicit Follow-Up Decision (Manual pp. 89–95) & ClinicalFollowUp persistence
            $followUpDecision = $data['follow_up_decision'] ?? 'none';
            if (! in_array($followUpDecision, ['none', 'scheduled', 'recall'], true)) {
                $followUpDecision = 'none';
            }

            $followUpAppointment = null;
            $followUpDate = null;
            $followUpNotes = $data['follow_up_notes'] ?? null;
            $targetDentistId = ! empty($data['follow_up_dentist_id'])
                ? (int) $data['follow_up_dentist_id']
                : (int) $visit->treating_doctor_id;

            if ($followUpDecision === 'scheduled' || ($followUpDecision === 'recall' && ! empty($data['follow_up_dentist_id']))) {
                $hasTargetTenantMembership = TenantMembership::withoutGlobalScopes()
                    ->where('tenant_id', $visit->tenant_id)
                    ->where('user_id', $targetDentistId)
                    ->where('status', 'active')
                    ->exists();

                if (! $hasTargetTenantMembership) {
                    throw new DomainException('Selected follow-up dentist does not belong to this clinic.');
                }

                if ($tenantTracksBranches) {
                    $hasTargetBranchMembership = BranchMembership::withoutGlobalScopes()
                        ->where('tenant_id', $visit->tenant_id)
                        ->where('branch_id', $visit->branch_id)
                        ->where('user_id', $targetDentistId)
                        ->where('status', 'active')
                        ->exists();

                    if (! $hasTargetBranchMembership) {
                        throw new DomainException('Selected follow-up dentist is not active in this branch.');
                    }
                }

                $hasVerifiedTargetProfile = DentistProfile::withoutGlobalScopes()
                    ->where('tenant_id', $visit->tenant_id)
                    ->where('user_id', $targetDentistId)
                    ->where('status', 'active')
                    ->where('verification_status', 'verified')
                    ->exists();

                if (! $hasVerifiedTargetProfile) {
                    throw new DomainException('Selected follow-up dentist must hold an active verified profile.');
                }
            }

            if (! empty($data['linked_appointment_id']) && in_array($followUpDecision, ['scheduled', 'recall'], true)) {
                $linkedAppointment = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $visit->tenant_id)
                    ->where('branch_id', $visit->branch_id)
                    ->where('patient_id', $visit->patient_id)
                    ->where('id', (int) $data['linked_appointment_id'])
                    ->lockForUpdate()
                    ->first();

                if (! $linkedAppointment || in_array($linkedAppointment->status, ['cancelled', 'no_show'], true)) {
                    throw new DomainException('Linked follow-up appointment is missing or no longer active.');
                }

                $followUpAppointment = $linkedAppointment;
                $followUpDate = $linkedAppointment->appointment_day?->format('Y-m-d');
                $targetDentistId = (int) $linkedAppointment->dentist_user_id;
                $fuStatus = $linkedAppointment->status === 'pending_confirmation' ? 'awaiting_response' : 'confirmed';

                $existingFollowUp = \App\Models\ClinicalFollowUp::where('tenant_id', $visit->tenant_id)
                    ->where('source_visit_id', $visit->id)
                    ->first();

                if (! $existingFollowUp) {
                    $clinicalFollowUp = \App\Models\ClinicalFollowUp::create([
                        'tenant_id' => $visit->tenant_id,
                        'branch_id' => $visit->branch_id,
                        'patient_id' => $visit->patient_id,
                        'source_visit_id' => $visit->id,
                        'source_appointment_id' => $visit->appointment_id,
                        'linked_appointment_id' => $followUpAppointment->id,
                        'responsible_user_id' => $targetDentistId,
                        'created_by_user_id' => $actor->id,
                        'followup_type' => $followUpDecision === 'recall' ? 'recall' : ($data['followup_type'] ?? 'post_treatment'),
                        'recommended_due_date' => $followUpDate,
                        'interval_label' => $followUpDecision === 'recall'
                            ? ($data['interval_label'] ?? '6 months recall')
                            : ($data['interval_label'] ?? 'Scheduled Follow-Up'),
                        'status' => $fuStatus,
                        'notes' => $followUpNotes ?? ($linkedAppointment->notes ?: ($followUpDecision === 'recall' ? '6-month recall appointment booked via calendar workflow.' : 'Follow-up appointment booked via calendar workflow.')),
                    ]);

                    \App\Models\ClinicalFollowupLog::create([
                        'tenant_id' => $visit->tenant_id,
                        'branch_id' => $visit->branch_id,
                        'clinical_follow_up_id' => $clinicalFollowUp->id,
                        'actor_user_id' => $actor->id,
                        'action' => 'created',
                        'from_status' => null,
                        'to_status' => $fuStatus,
                        'notes' => 'Linked canonical calendar appointment during visit completion.',
                    ]);
                }
            } elseif ($followUpDecision === 'scheduled') {
                if (empty($data['follow_up_date'])) {
                    throw new DomainException('A follow-up date is required when scheduling a follow-up appointment.');
                }

                $followUpDate = $data['follow_up_date'];
                $schedulingType = $data['follow_up_scheduling_type'] ?? 'fixed_one_hour';
                if (! in_array($schedulingType, ['fixed_one_hour', 'open_time'], true)) {
                    $schedulingType = 'fixed_one_hour';
                }

                // Prevent duplicate open/in-flight appointment for the same patient on the same follow-up date
                $sameDayDuplicate = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $visit->tenant_id)
                    ->where('patient_id', $visit->patient_id)
                    ->where('appointment_day', $followUpDate)
                    ->openOrInFlight()
                    ->lockForUpdate()
                    ->exists();
                if ($sameDayDuplicate) {
                    throw new DomainException("This patient already has an active appointment scheduled for {$followUpDate}.");
                }

                $startAt = null;
                $endAt = null;
                $dayCode = strtolower(CarbonImmutable::parse($followUpDate, $branchTimezone)->format('D'));
                $followUpSchedule = \App\Models\DentistSchedule::where('tenant_id', $visit->tenant_id)
                    ->where('dentist_user_id', $targetDentistId)
                    ->where(function ($q) use ($visit) {
                        $q->where('branch_id', $visit->branch_id)->orWhereNull('branch_id');
                    })
                    ->orderByRaw('branch_id IS NULL ASC')
                    ->first();

                $effectiveSchedule = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $followUpSchedule, $dayCode);
                if (! $effectiveSchedule['is_working_day']) {
                    $msg = match ($effectiveSchedule['reason']) {
                        'branch_closed' => "Cannot schedule follow-up: the branch is closed on {$followUpDate}.",
                        'off_duty' => "Cannot schedule follow-up: the selected doctor is off duty on {$followUpDate}.",
                        default => "Cannot schedule follow-up: outside operating hours on {$followUpDate}.",
                    };
                    throw new DomainException($msg);
                }

                if ($schedulingType === 'fixed_one_hour') {
                    $followUpDuration = ! empty($data['follow_up_duration_minutes'])
                        ? max(15, min(480, (int) $data['follow_up_duration_minutes']))
                        : max(15, (int) ($effectiveSchedule['slot_duration_minutes'] ?? 60));

                    $timeStr = ! empty($data['follow_up_time']) ? trim((string) $data['follow_up_time']) : substr((string) ($effectiveSchedule['effective_start'] ?? '09:00'), 0, 5);
                    $normalizedTime = strlen($timeStr) === 5 ? "{$timeStr}:00" : $timeStr;
                    $startAt = CarbonImmutable::parse("{$followUpDate} {$normalizedTime}", $branchTimezone);
                    $endAt = $startAt->addMinutes($followUpDuration);

                    app(BranchCapacityService::class)->lockBranchAndAssertHourlyCapacity(
                        tenantId: $visit->tenant_id,
                        branchId: $visit->branch_id,
                        startDt: $startAt,
                        endDt: $endAt
                    );

                    $effStart = CarbonImmutable::parse("{$followUpDate} {$effectiveSchedule['effective_start']}", $branchTimezone);
                    $effEnd = CarbonImmutable::parse("{$followUpDate} {$effectiveSchedule['effective_end']}", $branchTimezone);
                    if ($startAt->lt($effStart) || $endAt->gt($effEnd)) {
                        throw new DomainException('Selected follow-up time falls outside effective branch/doctor operating hours.');
                    }

                    $hasOverlap = Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $visit->tenant_id)
                        ->where('dentist_user_id', $targetDentistId)
                        ->where('scheduling_type', 'fixed_one_hour')
                        ->where('appointment_day', $followUpDate)
                        ->whereNotIn('status', ['cancelled', 'no_show', 'rescheduled', 'completed'])
                        ->where('scheduled_start_at', '<', $endAt->format('Y-m-d H:i:s'))
                        ->where('scheduled_end_at', '>', $startAt->format('Y-m-d H:i:s'))
                        ->lockForUpdate()
                        ->exists();

                    if ($hasOverlap) {
                        throw new DomainException('Selected follow-up time slot conflicts with an existing appointment for this dentist.');
                    }
                } else {
                    app(BranchCapacityService::class)->assertBranchDateAndLeadTimeRules($branch, $followUpDate);
                }

                $followUpAppointment = Appointment::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'dentist_user_id' => $targetDentistId,
                    'scheduling_type' => $schedulingType,
                    'appointment_day' => $followUpDate,
                    'scheduled_start_at' => $startAt?->format('Y-m-d H:i:s'),
                    'scheduled_end_at' => $endAt?->format('Y-m-d H:i:s'),
                    'duration_minutes' => $schedulingType === 'fixed_one_hour' ? ($followUpDuration ?? null) : null,
                    'status' => 'confirmed',
                    'notes' => 'Follow-up consultation: '.($followUpNotes ?? 'Routine dental follow-up'),
                    'booked_by_user_id' => $actor->id,
                ]);

                // Publish calendar update & staff notification for the newly booked follow-up appointment
                $this->calendarChangePublisher->record(
                    tenantId: $visit->tenant_id,
                    branchId: $visit->branch_id,
                    changeType: CalendarChangePublisher::CREATED,
                    appointmentId: $followUpAppointment->id,
                    revision: 1,
                    changeDate: $followUpDate,
                    dentistUserId: $targetDentistId
                );

                app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                    ->dispatchAppointmentEvent($followUpAppointment, 'appointment.confirmed', (int) $actor->id);

                // Persist ClinicalFollowUp record linked to the appointment
                $clinicalFollowUp = \App\Models\ClinicalFollowUp::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'source_visit_id' => $visit->id,
                    'source_appointment_id' => $visit->appointment_id,
                    'linked_appointment_id' => $followUpAppointment->id,
                    'responsible_user_id' => $targetDentistId,
                    'created_by_user_id' => $actor->id,
                    'followup_type' => $data['followup_type'] ?? 'post_treatment',
                    'recommended_due_date' => $followUpDate,
                    'interval_label' => $data['interval_label'] ?? 'Scheduled Follow-Up',
                    'status' => 'confirmed',
                    'notes' => $followUpNotes ?? 'Scheduled during encounter completion.',
                ]);

                \App\Models\ClinicalFollowupLog::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'clinical_follow_up_id' => $clinicalFollowUp->id,
                    'actor_user_id' => $actor->id,
                    'action' => 'created',
                    'from_status' => null,
                    'to_status' => 'confirmed',
                    'notes' => 'Created and linked to appointment during visit completion.',
                ]);
            } elseif ($followUpDecision === 'recall') {
                $followUpDate = !empty($data['follow_up_date'])
                    ? $data['follow_up_date']
                    : $nowBranch->addMonths(6)->toDateString();

                $clinicalFollowUp = \App\Models\ClinicalFollowUp::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'source_visit_id' => $visit->id,
                    'source_appointment_id' => $visit->appointment_id,
                    'responsible_user_id' => $targetDentistId,
                    'created_by_user_id' => $actor->id,
                    'followup_type' => $data['followup_type'] ?? 'recall',
                    'recommended_due_date' => $followUpDate,
                    'interval_label' => $data['interval_label'] ?? '6 months recall',
                    'status' => 'scheduled',
                    'notes' => $followUpNotes ?? 'Periodic clinical recall recommended at visit completion.',
                ]);

                \App\Models\ClinicalFollowupLog::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'clinical_follow_up_id' => $clinicalFollowUp->id,
                    'actor_user_id' => $actor->id,
                    'action' => 'created',
                    'from_status' => null,
                    'to_status' => 'scheduled',
                    'notes' => 'Recall scheduled during visit completion.',
                ]);
            }

            // 6. Gate C Domain Invariant & S1-11.1 Formal Invoicing Engine
            // Compile formal BIR-compliant invoice (INV-YYYYMMDD-XXXX) from treatment ledger and package installment
            $invoice = $this->createInvoiceAction->execute($lockedVisit, $actor, [
                'payment_method' => $data['payment_method'] ?? 'cash',
                'reference_number' => $data['reference_number'] ?? null,
                'payment_amount' => $appliedCheckoutPay,
                'idempotency_key' => $data['idempotency_key'] ?? null,
                'package_payment' => $packagePaymentRecord ? [
                    'id' => $packagePaymentRecord->id,
                    'patient_package_id' => $packagePaymentRecord->patient_package_id,
                    'package_name' => $patientPackage?->package?->package_name ?? 'Treatment Package',
                    'amount' => $pkgPaymentAmount,
                ] : null,
            ]);

            if ($packagePaymentRecord && $invoice) {
                $packagePaymentRecord->invoice_id = $invoice->id;
                $latestTx = \App\Models\PaymentTransaction::where('tenant_id', $visit->tenant_id)
                    ->where('invoice_id', $invoice->id)
                    ->where('action', 'payment')
                    ->latest('id')
                    ->first();
                if ($latestTx) {
                    $packagePaymentRecord->payment_transaction_id = $latestTx->id;
                }
                $packagePaymentRecord->save();
            }

            $receiptNumber = $invoice->invoice_number;
            $showReceipt = ($totalPaid > 0.001 || $pkgPaymentAmount > 0.001);

            $paymentStatus = 'UNPAID';
            if ($totalPaid >= $totalBilled && $totalBilled > 0) {
                $paymentStatus = 'PAID IN FULL';
            } elseif ($totalPaid > 0) {
                $paymentStatus = 'PARTIALLY PAID';
            }

            // 7. Update Visit Record
            $clinicalSummary = $data['clinical_summary'] ?? $lockedVisit->clinical_summary;
            $lockedVisit->status = 'completed';
            $lockedVisit->completed_at = now();
            $lockedVisit->clinical_summary = $clinicalSummary;
            $lockedVisit->follow_up_decision = $followUpDecision;
            $lockedVisit->follow_up_date = $followUpDate;
            $lockedVisit->follow_up_notes = $followUpNotes;
            $lockedVisit->follow_up_appointment_id = $followUpAppointment?->id;
            $lockedVisit->receipt_number = $receiptNumber;
            $lockedVisit->total_billed = $totalBilled;
            $lockedVisit->total_paid = $totalPaid;
            $lockedVisit->balance_due = $balanceDue;
            $lockedVisit->save();

            // 8. Release Dental Chair Session (Scoped to this visit / queue ticket so we never release another patient's chair)
            $chairSession = DentistChairSession::where('tenant_id', $visit->tenant_id)
                ->where('branch_id', $visit->branch_id)
                ->where('status', 'occupied')
                ->where(function ($q) use ($lockedVisit) {
                    $q->where('visit_id', $lockedVisit->id);
                    if ($lockedVisit->queue_ticket_id) {
                        $q->orWhere('queue_ticket_id', $lockedVisit->queue_ticket_id);
                    }
                })
                ->first();

            if ($chairSession) {
                $chairSession->status = 'available';
                $chairSession->queue_ticket_id = null;
                $chairSession->patient_id = null;
                $chairSession->visit_id = null;
                $chairSession->released_at = now();
                $chairSession->save();
            }

            // 9. Advance Queue Ticket to 'done' (matched by queue_ticket_id or visit_id)
            $today = $nowBranch->toDateString();
            $ticket = QueueTicket::where('tenant_id', $visit->tenant_id)
                ->where(function ($q) use ($lockedVisit) {
                    if ($lockedVisit->queue_ticket_id) {
                        $q->where('id', $lockedVisit->queue_ticket_id)
                            ->orWhere('visit_id', $lockedVisit->id);
                    } else {
                        $q->where('visit_id', $lockedVisit->id);
                    }
                })
                ->whereIn('status', ['pending', 'waiting', 'called', 'seated', 'current'])
                ->lockForUpdate()
                ->first();

            if ($ticket) {
                $ticket->status = 'done';
                $ticket->completed_time = now();
                $ticket->revision += 1;
                $ticket->save();

                if ($ticket->walk_in_intake_id) {
                    \App\Models\WalkInIntake::where('tenant_id', $visit->tenant_id)
                        ->where('id', $ticket->walk_in_intake_id)
                        ->whereIn('intake_status', ['pending_intake', 'queued'])
                        ->update(['intake_status' => 'completed']);
                }

                $this->calendarChangePublisher->record(
                    tenantId: $ticket->tenant_id,
                    branchId: $ticket->branch_id,
                    changeType: CalendarChangePublisher::QUEUE_TICKET_COMPLETED,
                    appointmentId: $ticket->appointment_id,
                    revision: $ticket->revision,
                    changeDate: $today,
                    dentistUserId: $visit->treating_doctor_id,
                    queueTicketId: $ticket->id
                );
            }

            // 10. Advance Appointment to 'completed' (if linked and non-terminal)
            $completedApptRevision = 1;
            if ($lockedVisit->appointment_id) {
                $appt = Appointment::where('tenant_id', $visit->tenant_id)
                    ->where('id', $lockedVisit->appointment_id)
                    ->lockForUpdate()
                    ->first();

                if ($appt && ! in_array($appt->status, ['completed', 'cancelled', 'no_show'], true)) {
                    $fromStatus = (string) $appt->status;
                    $completedApptRevision = (int) $appt->revision + 1;
                    $appt->status = 'completed';
                    $appt->revision = $completedApptRevision;
                    $appt->save();

                    AppointmentStatusHistory::create([
                        'tenant_id' => $visit->tenant_id,
                        'branch_id' => (int) ($appt->branch_id ?: $visit->branch_id),
                        'appointment_id' => $appt->id,
                        'from_status' => $fromStatus,
                        'to_status' => 'completed',
                        'actor_user_id' => $actor->id,
                        'revision' => $completedApptRevision,
                        'reason_code' => 'VISIT_COMPLETED',
                        'notes' => "Clinical encounter #{$lockedVisit->id} completed.",
                        'created_at' => now(),
                    ]);

                    app(\App\Domains\Notification\Services\ActionItemService::class)->closeByResource(
                        tenantId: (int) $visit->tenant_id,
                        resourceType: 'appointment',
                        resourceId: (int) $appt->id,
                        terminalStatus: 'completed',
                        actorUserId: (int) $actor->id,
                        note: "Closed on clinical encounter #{$lockedVisit->id} completion.",
                        itemTypes: ['appointment_confirmation', 'appointment_no_show_followup']
                    );
                }

                // Automatically close any open ClinicalFollowUp recommendation linked to this appointment
                $linkedFollowUps = \App\Models\ClinicalFollowUp::where('tenant_id', $visit->tenant_id)
                    ->where('linked_appointment_id', $lockedVisit->appointment_id)
                    ->whereIn('status', ['scheduled', 'contacted', 'awaiting_response', 'confirmed'])
                    ->lockForUpdate()
                    ->get();

                foreach ($linkedFollowUps as $cfu) {
                    $prevFuStatus = $cfu->status;
                    $cfu->status = 'completed';
                    $cfu->completed_at = now();
                    $cfu->save();

                    \App\Models\ClinicalFollowupLog::create([
                        'tenant_id' => $visit->tenant_id,
                        'branch_id' => (int) ($cfu->branch_id ?: $visit->branch_id),
                        'clinical_follow_up_id' => $cfu->id,
                        'actor_user_id' => $actor->id,
                        'action' => 'completed',
                        'from_status' => $prevFuStatus,
                        'to_status' => 'completed',
                        'notes' => "Auto-completed when linked clinical encounter #{$lockedVisit->id} finished.",
                    ]);

                    app(\App\Domains\Notification\Services\ActionItemService::class)->closeByResource(
                        tenantId: (int) $visit->tenant_id,
                        resourceType: 'clinical_follow_up',
                        resourceId: (int) $cfu->id,
                        terminalStatus: 'completed',
                        actorUserId: (int) $actor->id,
                        note: "Auto-completed when linked clinical encounter #{$lockedVisit->id} finished.",
                        itemTypes: ['clinical_followup_outreach']
                    );
                }
            }

            // 11. Sign and lock Clinical Note on encounter completion
            $clinicalNote = ClinicalNote::withoutGlobalScopes()->firstOrCreate(
                [
                    'tenant_id' => $visit->tenant_id,
                    'visit_id' => $lockedVisit->id,
                ],
                [
                    'branch_id' => $lockedVisit->branch_id,
                    'patient_id' => $lockedVisit->patient_id,
                    'doctor_id' => $actor->id,
                    'subjective' => $lockedVisit->chief_complaint ?? '',
                    'objective' => '',
                    'assessment' => '',
                    'plan' => $data['clinical_summary'] ?? '',
                    'is_locked' => true,
                    'locked_at' => now(),
                    'locked_by' => $actor->id,
                    'version' => 1,
                ]
            );

            if (! $clinicalNote->is_locked) {
                $clinicalNote->update([
                    'is_locked' => true,
                    'locked_at' => now(),
                    'locked_by' => $actor->id,
                    'doctor_id' => $actor->id,
                ]);
            }

            // 12. Broadcast VISIT_COMPLETED Event & Record Immutable Security Audit Event
            $this->calendarChangePublisher->record(
                tenantId: $visit->tenant_id,
                branchId: $visit->branch_id,
                changeType: CalendarChangePublisher::VISIT_COMPLETED,
                appointmentId: $lockedVisit->appointment_id,
                revision: $completedApptRevision,
                changeDate: $today,
                dentistUserId: $visit->treating_doctor_id,
                queueTicketId: $lockedVisit->queue_ticket_id
            );

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'clinical_encounter.completed',
                tenantId: (int) $visit->tenant_id,
                resourceType: 'patient_visit',
                resourceId: $lockedVisit->id,
                context: [
                    'visit_id' => $lockedVisit->id,
                    'patient_id' => $lockedVisit->patient_id,
                    'branch_id' => $lockedVisit->branch_id,
                    'follow_up_decision' => $followUpDecision,
                    'total_billed' => $totalBilled,
                    'total_paid' => $totalPaid,
                    'balance_due' => $balanceDue,
                ]
            );

            // 12. Build Receipt Line Items & Allocation Breakdown
            $serviceAllocations = [];
            $remainingServiceBalance = 0.0;
            foreach ($ledgerRows as $row) {
                $net = max(0, round((float) $row->fee - (float) $row->discount_amount, 2));
                $paid = round((float) $row->paid_amount, 2);
                $bal = max(0, round($net - $paid, 2));
                $remainingServiceBalance = round($remainingServiceBalance + $bal, 2);

                $serviceAllocations[] = [
                    'invoice_id' => (int) $invoice->id,
                    'invoice_number' => $invoice->invoice_number,
                    'tooth_number' => $row->tooth_number,
                    'procedure_name' => $row->finding,
                    'base_fee' => round((float) $row->fee, 2),
                    'discount_amount' => round((float) $row->discount_amount, 2),
                    'net_fee' => $net,
                    'paid_amount' => $paid,
                    'remaining_balance' => $bal,
                ];
            }

            $packageAllocations = [];
            $remainingPackageBalance = 0.0;
            if ($packagePaymentRecord && $pkgPaymentAmount > 0) {
                $remainingPackageBalance = round((float) ($patientPackage?->remaining_balance ?? $packagePaymentRecord->new_balance ?? 0), 2);
                $packageAllocations[] = [
                    'patient_package_id' => (int) $packagePaymentRecord->patient_package_id,
                    'package_name' => $patientPackage?->package?->package_name ?? 'Treatment Package',
                    'remarks' => $packagePaymentRecord->remarks,
                    'amount_paid' => round($pkgPaymentAmount, 2),
                    'previous_balance' => round((float) $packagePaymentRecord->previous_balance, 2),
                    'remaining_balance' => $remainingPackageBalance,
                ];
            }

            $receipt = null;
            if ($showReceipt) {
                $patient = $lockedVisit->patient;
                $doctor = $lockedVisit->treatingDoctor;
                $receipt = app(\App\Domains\Billing\Services\PaymentReceiptPayloadBuilder::class)->build(
                    $serviceAllocations,
                    $packageAllocations,
                    [
                        'receipt_number' => $receiptNumber,
                        'invoice_id' => (int) $invoice->id,
                        'visit_id' => (int) $lockedVisit->id,
                        'receipt_date' => $nowBranch,
                        'patient_id' => $lockedVisit->patient_id,
                        'patient_name' => $patient ? "{$patient->first_name} {$patient->last_name}" : 'Patient',
                        'patient_email' => $patient?->email,
                        'doctor_name' => $doctor ? $doctor->name : 'Attending Dentist',
                        'payment_method' => $data['payment_method'] ?? 'cash',
                        'reference_number' => $data['reference_number'] ?? null,
                        'total_billed' => $totalBilled,
                        'remaining_service_balance' => $remainingServiceBalance,
                        'remaining_package_balance' => $remainingPackageBalance,
                        'balance_due' => $balanceDue,
                        'payment_status' => $paymentStatus,
                    ]
                );
            }

            return [
                'success' => true,
                'visit' => $lockedVisit,
                'follow_up_appointment' => $followUpAppointment,
                'receipt' => $receipt,
                'show_receipt' => $showReceipt,
                'payment_status' => $paymentStatus,
                'message' => 'Visit successfully completed and dental chair released.',
            ];
        });
    }
}
