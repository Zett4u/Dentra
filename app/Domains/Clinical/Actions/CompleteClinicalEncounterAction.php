<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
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

        // 2. Strict Verified Dentist Credential & Branch Membership Governance
        if (! $actor->isVerifiedDentist($tenantId)) {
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

        // 3. State Invariant: Must be active 'open' visit
        if ($visit->status === 'completed') {
            throw new ConflictHttpException('This clinical encounter has already been completed.');
        }

        return DB::transaction(function () use ($visit, $actor, $data) {
            // Re-fetch and lock visit row to prevent concurrent checkout races
            $lockedVisit = PatientVisit::where('id', $visit->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedVisit->status === 'completed') {
                throw new ConflictHttpException('This clinical encounter has already been completed.');
            }

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $visit->tenant_id)
                ->find($visit->branch_id);
            $branchTimezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $nowBranch = CarbonImmutable::now($branchTimezone);

            // 4. Summarize Treatment Ledger Rows
            $ledgerRows = VisitTreatmentLedger::where('tenant_id', $visit->tenant_id)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->orderBy('sort_order')
                ->orderBy('id', 'asc')
                ->get();

            $totalFee = (float) $ledgerRows->sum('fee');
            $totalDiscount = (float) $ledgerRows->sum('discount_amount');
            $totalBilled = max(0, $totalFee - $totalDiscount);
            $totalPaid = (float) $ledgerRows->sum('paid_amount');

            // Apply checkout payment if recorded directly in completion modal
            if (!empty($data['payment_amount']) && (float) $data['payment_amount'] > 0) {
                $checkoutPay = round((float) $data['payment_amount'], 2);
                $unpaid = max(0, $totalBilled - $totalPaid);
                $toApply = min($checkoutPay, $unpaid);
                if ($toApply > 0) {
                    $remainingToApply = $toApply;
                    foreach ($ledgerRows as $row) {
                        if ($remainingToApply <= 0) break;
                        $rowNet = max(0, (float) $row->fee - (float) $row->discount_amount);
                        $rowDue = max(0, $rowNet - (float) $row->paid_amount);
                        if ($rowDue > 0) {
                            $payThis = min($rowDue, $remainingToApply);
                            $row->paid_amount = (float) $row->paid_amount + $payThis;
                            $row->save();
                            $remainingToApply -= $payThis;
                        }
                    }
                    $totalPaid += $toApply;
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
            if (!in_array($followUpDecision, ['none', 'scheduled', 'recall'], true)) {
                $followUpDecision = 'none';
            }

            $followUpAppointment = null;
            $followUpDate = null;
            $followUpNotes = $data['follow_up_notes'] ?? null;
            $targetDentistId = !empty($data['follow_up_dentist_id'])
                ? (int) $data['follow_up_dentist_id']
                : (int) $visit->treating_doctor_id;

            if ($followUpDecision === 'scheduled') {
                if (empty($data['follow_up_date'])) {
                    throw new DomainException('A follow-up date is required when scheduling a follow-up appointment.');
                }

                $followUpDate = $data['follow_up_date'];
                $schedulingType = $data['follow_up_scheduling_type'] ?? 'fixed_one_hour';
                if (!in_array($schedulingType, ['fixed_one_hour', 'open_time'], true)) {
                    $schedulingType = 'fixed_one_hour';
                }

                $startAt = null;
                $endAt = null;

                if ($schedulingType === 'fixed_one_hour') {
                    $timeStr = !empty($data['follow_up_time']) ? $data['follow_up_time'] : '09:00';
                    $startAt = Carbon::parse("{$followUpDate} {$timeStr}:00");
                    $endAt = (clone $startAt)->addHour();
                }

                $followUpAppointment = Appointment::create([
                    'tenant_id' => $visit->tenant_id,
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'dentist_user_id' => $targetDentistId,
                    'scheduling_type' => $schedulingType,
                    'appointment_day' => $followUpDate,
                    'scheduled_start_at' => $startAt,
                    'scheduled_end_at' => $endAt,
                    'status' => 'confirmed',
                    'notes' => 'Follow-up consultation: ' . ($followUpNotes ?? 'Routine dental follow-up'),
                    'booked_by_user_id' => $actor->id,
                ]);

                // Publish calendar update for the newly booked appointment
                $this->calendarChangePublisher->record(
                    tenantId: $visit->tenant_id,
                    branchId: $visit->branch_id,
                    changeType: CalendarChangePublisher::CREATED,
                    appointmentId: $followUpAppointment->id,
                    revision: 1,
                    changeDate: $followUpDate,
                    dentistUserId: $targetDentistId
                );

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
            // Compile formal BIR-compliant invoice (INV-YYYYMMDD-XXXX) from treatment ledger
            $invoice = $this->createInvoiceAction->execute($lockedVisit, $actor, [
                'payment_method' => $data['payment_method'] ?? 'cash',
                'reference_number' => $data['reference_number'] ?? null,
            ]);

            $receiptNumber = $invoice->invoice_number;
            $showReceipt = ($totalPaid > 0.001);

            $paymentStatus = 'UNPAID';
            if ($totalPaid >= $totalBilled && $totalBilled > 0) {
                $paymentStatus = 'PAID IN FULL';
            } elseif ($totalPaid > 0) {
                $paymentStatus = 'PARTIALLY PAID';
            } elseif ($totalBilled == 0) {
                $paymentStatus = 'NO CHARGE';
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

            // 8. Release Dental Chair Session (Immediately frees chair in DCC)
            $chairSession = DentistChairSession::where('tenant_id', $visit->tenant_id)
                ->where('branch_id', $visit->branch_id)
                ->where('dentist_user_id', $visit->treating_doctor_id)
                ->where('status', 'occupied')
                ->first();

            if ($chairSession) {
                $chairSession->status = 'available';
                $chairSession->queue_ticket_id = null;
                $chairSession->patient_id = null;
                $chairSession->visit_id = null;
                $chairSession->released_at = now();
                $chairSession->save();
            }

            // 9. Advance Queue Ticket to 'done' (if linked)
            $today = $nowBranch->toDateString();
            if ($lockedVisit->queue_ticket_id) {
                $ticket = QueueTicket::where('tenant_id', $visit->tenant_id)
                    ->where('id', $lockedVisit->queue_ticket_id)
                    ->lockForUpdate()
                    ->first();

                if ($ticket) {
                    $ticket->status = 'done';
                    $ticket->completed_time = now();
                    $ticket->revision += 1;
                    $ticket->save();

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
            }

            // 10. Advance Appointment to 'completed' (if linked)
            if ($lockedVisit->appointment_id) {
                $appt = Appointment::where('tenant_id', $visit->tenant_id)
                    ->where('id', $lockedVisit->appointment_id)
                    ->first();

                if ($appt && in_array($appt->status, ['checked_in', 'seated', 'confirmed'], true)) {
                    $appt->status = 'completed';
                    $appt->save();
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
                revision: 1,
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

            // 12. Build Receipt Line Items Payload
            $receiptItems = [];
            foreach ($ledgerRows as $row) {
                $net = max(0, (float) $row->fee - (float) $row->discount_amount);
                $bal = max(0, $net - (float) $row->paid_amount);
                $receiptItems[] = [
                    'tooth_number' => $row->tooth_number,
                    'procedure_name' => $row->finding,
                    'base_fee' => (float) $row->fee,
                    'discount_amount' => (float) $row->discount_amount,
                    'net_fee' => $net,
                    'paid_amount' => (float) $row->paid_amount,
                    'balance' => $bal,
                ];
            }

            $receipt = null;
            if ($showReceipt) {
                $patient = $lockedVisit->patient;
                $doctor = $lockedVisit->treatingDoctor;
                $receipt = [
                    'receipt_number' => $invoice->invoice_number,
                    'invoice_id' => (int) $invoice->id,
                    'receipt_date' => now()->format('M j, Y, g:i A'),
                    'patient_id' => $lockedVisit->patient_id,
                    'patient_name' => $patient ? "{$patient->first_name} {$patient->last_name}" : 'Patient',
                    'doctor_name' => $doctor ? $doctor->name : 'Attending Dentist',
                    'total_billed' => $totalBilled,
                    'total_paid' => $totalPaid,
                    'balance_due' => $balanceDue,
                    'payment_status' => $paymentStatus,
                    'items' => $receiptItems,
                ];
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
