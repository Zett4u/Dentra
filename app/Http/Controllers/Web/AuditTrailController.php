<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalFollowupLog;
use App\Models\Invoice;
use App\Models\LedgerEditLog;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientReleaseLog;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\QueueAssignmentLog;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

class AuditTrailController extends Controller
{
    public function __construct(
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Render the Tamper-Resistant Clinic Audit & Activity Log Viewer (/app/audit-logs).
     */
    public function index(Request $request): InertiaResponse|JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) (BranchContext::current()?->getBranchId() ?? 0);
        $user = $request->user();

        if (! $user || $tenantId <= 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        if ($user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            abort(403, 'PLATFORM_OPERATOR_CLINICAL_ISOLATION: Platform operators cannot inspect clinic audit logs.');
        }

        $membership = $user->getActiveTenantMembership($tenantId);
        if (! $membership) {
            abort(403, 'TENANT_MEMBERSHIP_REVOKED: Active clinic membership required to view clinic audit logs.');
        }

        $role = $membership->role;
        if (! in_array($role, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            abort(403, 'AUDIT_ACCESS_DENIED: Administrative or Attending Clinician standing required to view clinic audit logs.');
        }

        $isBranchScoped = in_array($role, ['branch_admin', 'doctor'], true);
        $authorizedBranchIds = $isBranchScoped
            ? BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all()
            : [];
        $authorizedBranchStrings = array_map('strval', $authorizedBranchIds ?: [0]);

        $tenant = Tenant::findOrFail($tenantId);
        $branch = $branchId > 0
            ? Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first()
            : Branch::where('tenant_id', $tenantId)->orderBy('id')->first();

        $moduleFilter = (string) $request->query('module', 'all');
        $actorFilter = (int) $request->query('actor_id', 0);
        $actionFilter = trim((string) $request->query('action', ''));
        $dateFrom = (string) $request->query('date_from', '');
        $dateTo = (string) $request->query('date_to', '');

        $events = collect();

        // 1. Security & Domain Audit Events
        $secQuery = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->with('actor')
            ->orderByDesc('occurred_at')
            ->limit(200);
        if ($isBranchScoped) {
            $secQuery->where(function ($q) use ($authorizedBranchIds, $authorizedBranchStrings, $user) {
                $q->whereIn('branch_id', $authorizedBranchIds ?: [0])
                    ->orWhere(function ($q2) use ($authorizedBranchStrings, $user) {
                        $q2->whereNull('branch_id')
                            ->where(function ($q3) use ($authorizedBranchStrings, $user) {
                                $q3->where('actor_id', $user->id)
                                    ->orWhere(function ($q4) use ($authorizedBranchStrings) {
                                        $q4->where('resource_type', 'branch')
                                            ->whereIn('resource_id', $authorizedBranchStrings);
                                    });
                            });
                    });
            });
        }
        if ($actorFilter > 0) {
            $secQuery->where('actor_id', $actorFilter);
        }
        if ($actionFilter !== '') {
            $secQuery->where('action', 'like', "%{$actionFilter}%");
        }
        if ($dateFrom !== '') {
            $secQuery->whereDate('occurred_at', '>=', $dateFrom);
        }
        if ($dateTo !== '') {
            $secQuery->whereDate('occurred_at', '<=', $dateTo);
        }

        foreach ($secQuery->get() as $ev) {
            $mod = $this->inferModuleFromAction((string) $ev->action, (string) $ev->resource_type);
            $events->push([
                'id' => 'sec-'.$ev->id,
                'source' => 'security_audit',
                'module' => $mod,
                'action' => $ev->action,
                'actor_id' => $ev->actor_id,
                'actor_name' => $ev->actor?->name ?? ($ev->actor_type === 'system' ? 'System' : 'User #'.($ev->actor_id ?? '0')),
                'resource_type' => $ev->resource_type ?? 'system',
                'resource_id' => $ev->resource_id,
                'patient_id' => $ev->patient_id,
                'summary' => $this->formatAuditSummary($ev->action, $ev->resource_type, $ev->resource_id, $ev->context ?? []),
                'context' => $this->auditService->scrubPhi(is_array($ev->context) ? $ev->context : []),
                'occurred_at' => $ev->occurred_at?->toIso8601String() ?? $ev->created_at?->toIso8601String(),
            ]);
        }

        // 2. Appointment Status Histories
        $apptHistories = AppointmentStatusHistory::where('tenant_id', $tenantId)
            ->when($isBranchScoped, fn ($q) => $q->whereIn('branch_id', $authorizedBranchIds ?: [0]))
            ->with('actor')
            ->orderByDesc('id')
            ->limit(80)
            ->get();
        foreach ($apptHistories as $ah) {
            if ($actorFilter > 0 && (int) $ah->actor_user_id !== $actorFilter) {
                continue;
            }
            $reasonText = $ah->notes ?: $ah->reason_code;
            $events->push([
                'id' => 'appt-hist-'.$ah->id,
                'source' => 'appointment_history',
                'module' => 'appointments',
                'action' => "appointment.status.{$ah->to_status}",
                'actor_id' => $ah->actor_user_id,
                'actor_name' => $ah->actor?->name ?? 'System',
                'resource_type' => 'appointment',
                'resource_id' => (string) $ah->appointment_id,
                'patient_id' => null,
                'summary' => "Appointment #{$ah->appointment_id} transitioned {$ah->from_status} → {$ah->to_status}".($reasonText ? " ({$reasonText})" : ''),
                'context' => [
                    'from_status' => $ah->from_status,
                    'to_status' => $ah->to_status,
                    'reason' => $reasonText,
                ],
                'occurred_at' => $ah->created_at?->toIso8601String(),
            ]);
        }

        // 3. Queue Assignment Logs
        $queueLogs = QueueAssignmentLog::where('tenant_id', $tenantId)
            ->when($isBranchScoped, fn ($q) => $q->whereIn('branch_id', $authorizedBranchIds ?: [0]))
            ->with(['assignedBy', 'originalDentist', 'newDentist'])
            ->orderByDesc('id')
            ->limit(80)
            ->get();
        foreach ($queueLogs as $ql) {
            if ($actorFilter > 0 && (int) $ql->assigned_by_user_id !== $actorFilter) {
                continue;
            }
            $fromDoctorName = $ql->originalDentist ? User::formatDoctorName($ql->originalDentist) : null;
            $toDoctorName = $ql->newDentist ? User::formatDoctorName($ql->newDentist) : null;
            $events->push([
                'id' => 'queue-log-'.$ql->id,
                'source' => 'queue_log',
                'module' => 'queue',
                'action' => 'queue.dentist_reassigned',
                'actor_id' => $ql->assigned_by_user_id,
                'actor_name' => $ql->assignedBy?->name ?? 'Clinic Staff',
                'resource_type' => 'queue_ticket',
                'resource_id' => (string) $ql->queue_ticket_id,
                'patient_id' => null,
                'summary' => "Queue Ticket #{$ql->queue_ticket_id}: dentist reassigned".($toDoctorName ? " → {$toDoctorName}" : ''),
                'context' => [
                    'from_doctor' => $fromDoctorName,
                    'to_doctor' => $toDoctorName,
                    'reason' => $ql->reason,
                ],
                'occurred_at' => $ql->created_at?->toIso8601String(),
            ]);
        }

        // 4. Digital Index Card / Ledger Edit Logs
        $ledgerLogs = LedgerEditLog::where('tenant_id', $tenantId)
            ->when($isBranchScoped, fn ($q) => $q->whereIn('branch_id', $authorizedBranchIds ?: [0]))
            ->with('editor')
            ->orderByDesc('id')
            ->limit(80)
            ->get();
        foreach ($ledgerLogs as $ll) {
            if ($actorFilter > 0 && (int) $ll->edited_by_user_id !== $actorFilter) {
                continue;
            }
            $fieldLabel = $ll->field_changed ?: 'updated';
            $events->push([
                'id' => 'ledger-log-'.$ll->id,
                'source' => 'ledger_audit',
                'module' => 'clinical',
                'action' => "ledger.{$fieldLabel}",
                'actor_id' => $ll->edited_by_user_id,
                'actor_name' => $ll->editor?->name ?? 'Clinician',
                'resource_type' => 'visit_treatment_ledger',
                'resource_id' => (string) ($ll->ledger_id ?? $ll->visit_id),
                'patient_id' => null,
                'summary' => "Digital Index Card (Visit #{$ll->visit_id}): {$fieldLabel} updated".($ll->edit_reason ? " ({$ll->edit_reason})" : ''),
                'context' => [
                    'visit_id' => $ll->visit_id,
                    'ledger_id' => $ll->ledger_id,
                    'field_changed' => $ll->field_changed,
                    'old_value' => $ll->old_value,
                    'new_value' => $ll->new_value,
                    'reason' => $ll->edit_reason,
                ],
                'occurred_at' => $ll->created_at?->toIso8601String(),
            ]);
        }

        // 5. Clinical Follow-Up Logs
        $followUpLogs = ClinicalFollowupLog::where('tenant_id', $tenantId)
            ->when($isBranchScoped, fn ($q) => $q->whereIn('branch_id', $authorizedBranchIds ?: [0]))
            ->with('actor')
            ->orderByDesc('id')
            ->limit(80)
            ->get();
        foreach ($followUpLogs as $fl) {
            if ($actorFilter > 0 && (int) $fl->actor_user_id !== $actorFilter) {
                continue;
            }
            $events->push([
                'id' => 'followup-log-'.$fl->id,
                'source' => 'followup_audit',
                'module' => 'follow_up',
                'action' => "followup.{$fl->action}",
                'actor_id' => $fl->actor_user_id,
                'actor_name' => $fl->actor?->name ?? 'Staff',
                'resource_type' => 'clinical_follow_up',
                'resource_id' => (string) $fl->clinical_follow_up_id,
                'patient_id' => null,
                'summary' => "Follow-Up #{$fl->clinical_follow_up_id}: {$fl->action} ({$fl->from_status} → {$fl->to_status})",
                'context' => [
                    'from_status' => $fl->from_status,
                    'to_status' => $fl->to_status,
                    'notes' => $fl->notes,
                ],
                'occurred_at' => $fl->created_at?->toIso8601String(),
            ]);
        }

        if ($moduleFilter !== 'all') {
            $events = $events->where('module', $moduleFilter)->values();
        }
        if ($actionFilter !== '') {
            $needle = mb_strtolower($actionFilter);
            $events = $events->filter(function (array $ev) use ($needle) {
                return str_contains(mb_strtolower($ev['action']), $needle)
                    || str_contains(mb_strtolower($ev['summary']), $needle);
            })->values();
        }

        $sortedEvents = $events->sortByDesc('occurred_at')->values()->take(250);

        $scopedUserIds = $isBranchScoped
            ? BranchMembership::where('tenant_id', $tenantId)
                ->whereIn('branch_id', $authorizedBranchIds ?: [0])
                ->where('status', 'active')
                ->pluck('user_id')
                ->unique()
                ->values()
                ->all()
            : [];

        $workforceUsers = TenantMembership::where('tenant_id', $tenantId)
            ->when($isBranchScoped, fn ($q) => $q->whereIn('user_id', $scopedUserIds ?: [0]))
            ->with('user')
            ->get()
            ->map(fn (TenantMembership $m) => [
                'id' => $m->user_id,
                'name' => $m->user?->name ?? 'Staff',
                'role' => $m->role,
            ])
            ->values();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'events' => $sortedEvents,
            ]);
        }

        return Inertia::render('Admin/AuditLogs', [
            'events' => $sortedEvents,
            'workforceUsers' => $workforceUsers,
            'filters' => [
                'module' => $moduleFilter,
                'actor_id' => $actorFilter,
                'action' => $actionFilter,
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
            ],
        ]);
    }

    /**
     * Unified Patient All Activity Feed (/app/patients/{patient}/activity).
     * Covers all clinical, operational, assignment/transfer/release, scheduling, queue, follow-up, and financial events.
     */
    public function patientActivity(Request $request, int $patientId): JsonResponse
    {
        $tenantCtx = TenantContext::current();
        $branchCtx = BranchContext::current();
        $tenantId = (int) ($tenantCtx?->getTenantId() ?? 0);
        $user = $request->user();

        if (! $user || ! $tenantCtx || $tenantId <= 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $patient = Patient::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', $patientId)
            ->first();

        if (! $patient) {
            abort(404, 'Patient not found.');
        }

        if (! app(CapabilityResolver::class)->can($user, 'patients.view', $tenantCtx, $branchCtx, $patient)) {
            abort(403, 'Unauthorized to view activity for this patient.');
        }

        $timeline = collect();

        // 1. Patient Registration
        $timeline->push([
            'id' => 'pat-reg-'.$patient->id,
            'category' => 'patient_registration',
            'filter_group' => 'visits',
            'title' => "Patient Registered ({$patient->chart_number})",
            'description' => "Clinic chart {$patient->chart_number} created.",
            'actor_name' => 'Clinic Registration',
            'occurred_at' => $patient->created_at?->toIso8601String(),
        ]);

        // 1b. Doctor Assignments & Transfers
        $assignments = PatientDoctorAssignment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with(['doctor', 'assignedBy'])
            ->orderByDesc('id')
            ->get();

        foreach ($assignments as $asg) {
            $docName = User::formatDoctorName($asg->doctor, 'Doctor');
            $isTransfer = $asg->transfer_type === 'direct_transfer';
            $timeline->push([
                'id' => 'asg-'.$asg->id,
                'category' => $isTransfer ? 'doctor_transfer' : 'doctor_assignment',
                'filter_group' => 'transfers',
                'title' => $isTransfer ? "Transferred to {$docName}" : "Assigned to {$docName}",
                'description' => ($asg->transfer_reason ?: 'Direct patient doctor assignment').($asg->is_active ? ' • Currently Active' : ' • Closed'),
                'actor_name' => $asg->assignedBy?->name ?? 'Clinic Staff',
                'occurred_at' => $asg->assigned_at?->toIso8601String() ?? $asg->created_at?->toIso8601String(),
            ]);
        }

        // 1c. Doctor Release Logs
        $releases = PatientReleaseLog::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with(['fromDoctor', 'releasedBy'])
            ->orderByDesc('id')
            ->get();

        foreach ($releases as $rel) {
            $fromDocName = User::formatDoctorName($rel->fromDoctor, 'Doctor');
            $timeline->push([
                'id' => 'rel-'.$rel->id,
                'category' => 'doctor_release',
                'filter_group' => 'transfers',
                'title' => "Released from {$fromDocName} to Unassigned",
                'description' => $rel->reason,
                'actor_name' => $rel->releasedBy?->name ?? 'Clinic Staff',
                'occurred_at' => $rel->released_at?->toIso8601String() ?? $rel->created_at?->toIso8601String(),
            ]);
        }

        // 2. Appointments & Confirmations / Reschedules / Cancellations
        $appointments = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with(['dentist', 'statusHistories.actor'])
            ->get();

        foreach ($appointments as $appt) {
            $timeline->push([
                'id' => 'appt-'.$appt->id,
                'category' => 'appointment',
                'filter_group' => 'visits',
                'title' => 'Appointment Scheduled ('.strtoupper($appt->status).')',
                'description' => ($appt->notes ?: 'Dental Appointment').' with '.User::formatDoctorName($appt->dentist, 'Any Dentist')." on {$appt->appointment_day?->format('Y-m-d')} at ".($appt->scheduled_start_at?->format('H:i') ?? 'Open Time'),
                'actor_name' => $appt->dentist?->name ?? 'Scheduling',
                'occurred_at' => $appt->created_at?->toIso8601String(),
            ]);

            foreach ($appt->statusHistories as $hist) {
                $reasonPart = $hist->notes ?: $hist->reason_code;
                $timeline->push([
                    'id' => 'appt-hist-'.$hist->id,
                    'category' => 'appointment_lifecycle',
                    'filter_group' => $hist->reason_code === 'doctor_transfer' ? 'transfers' : 'visits',
                    'title' => 'Appointment Status: '.strtoupper((string) $hist->to_status),
                    'description' => "Status {$hist->from_status} → {$hist->to_status}".($reasonPart ? " — {$reasonPart}" : ''),
                    'actor_name' => $hist->actor?->name ?? 'Clinic Staff',
                    'occurred_at' => $hist->created_at?->toIso8601String(),
                ]);
            }
        }

        // 3. Queue Check-in / Call / Seat / Complete
        $tickets = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with('dentist')
            ->get();

        foreach ($tickets as $ticket) {
            $docLabel = User::formatDoctorName($ticket->dentist);
            $timeline->push([
                'id' => 'queue-'.$ticket->id,
                'category' => 'queue',
                'filter_group' => 'visits',
                'title' => "Queue Ticket {$ticket->queue_code} (".strtoupper($ticket->status).')',
                'description' => "Type: {$ticket->queue_type} • Assigned: {$docLabel}",
                'actor_name' => $docLabel !== 'Unassigned' ? $docLabel : 'Reception Queue',
                'occurred_at' => $ticket->check_in_time?->toIso8601String() ?? $ticket->created_at?->toIso8601String(),
            ]);
        }

        // 4. Clinical Encounters, SOAP Notes, Digital Index Card & Odontogram
        $visits = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with(['treatingDoctor', 'clinicalNote'])
            ->get();

        foreach ($visits as $visit) {
            $timeline->push([
                'id' => 'visit-'.$visit->id,
                'category' => 'clinical_encounter',
                'filter_group' => 'visits',
                'title' => "Clinical Encounter #{$visit->id} (".strtoupper($visit->status).')',
                'description' => $visit->clinical_summary ?: 'Attending: '.($visit->treatingDoctor?->name ?? 'Dentist'),
                'actor_name' => $visit->treatingDoctor?->name ?? 'Attending Dentist',
                'occurred_at' => $visit->started_at?->toIso8601String() ?? $visit->created_at?->toIso8601String(),
            ]);

            $ledgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
                ->where('visit_id', $visit->id)
                ->where('is_deleted', false)
                ->with('doctor')
                ->get();

            foreach ($ledgerRows as $row) {
                $timeline->push([
                    'id' => 'ledger-'.$row->id,
                    'category' => 'digital_index_card',
                    'filter_group' => 'services',
                    'title' => "Digital Index Card: {$row->finding}",
                    'description' => 'Tooth: '.($row->tooth_number ?: 'General').' • Fee: ₱'.number_format((float) $row->fee, 2).' • Status: '.($row->status ?? 'COMPLETED'),
                    'actor_name' => $row->doctor?->name ?? ($visit->treatingDoctor?->name ?? 'Dentist'),
                    'occurred_at' => $row->created_at?->toIso8601String(),
                ]);
            }
        }

        // 5. Odontogram Tooth Records
        $toothRecords = PatientToothRecord::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with('recordedBy')
            ->get();

        foreach ($toothRecords as $tr) {
            $timeline->push([
                'id' => 'tooth-'.$tr->id,
                'category' => 'odontogram',
                'filter_group' => 'services',
                'title' => "Odontogram Tooth #{$tr->tooth_number}: {$tr->condition}",
                'description' => 'Dentition: '.($tr->dentition_type ?? 'permanent').' • Status: '.($tr->treatment_status ?? 'existing').($tr->notes ? " • {$tr->notes}" : ''),
                'actor_name' => $tr->recordedBy?->name ?? 'Dentist',
                'occurred_at' => $tr->updated_at?->toIso8601String() ?? $tr->created_at?->toIso8601String(),
            ]);
        }

        // 6. Clinical Follow-Ups
        $followUps = ClinicalFollowUp::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with('responsibleUser')
            ->get();

        foreach ($followUps as $fu) {
            $timeline->push([
                'id' => 'fu-'.$fu->id,
                'category' => 'follow_up',
                'filter_group' => 'visits',
                'title' => 'Clinical Follow-Up ('.strtoupper($fu->status).')',
                'description' => ($fu->notes ?: 'Follow-Up')." • Due: {$fu->recommended_due_date?->format('Y-m-d')}",
                'actor_name' => $fu->responsibleUser?->name ?? 'Follow-Up Center',
                'occurred_at' => $fu->updated_at?->toIso8601String() ?? $fu->created_at?->toIso8601String(),
            ]);
        }

        // 7. Invoices, Payments, Receipts & Voids
        $invoices = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with(['payments.recordedBy', 'doctor'])
            ->get();

        foreach ($invoices as $inv) {
            $timeline->push([
                'id' => 'inv-'.$inv->id,
                'category' => 'invoice',
                'filter_group' => 'services',
                'title' => "Official Invoice {$inv->invoice_number} (".strtoupper($inv->payment_status).')',
                'description' => 'Total: ₱'.number_format((float) $inv->total_amount, 2).' • Balance: ₱'.number_format((float) $inv->balance_due, 2),
                'actor_name' => $inv->doctor?->name ?? 'Billing',
                'occurred_at' => $inv->created_at?->toIso8601String(),
            ]);

            foreach ($inv->payments as $pay) {
                $cat = in_array($pay->action, ['void', 'refund'], true) ? 'void_refund' : 'payment_receipt';
                $timeline->push([
                    'id' => 'pay-'.$pay->id,
                    'category' => $cat,
                    'filter_group' => 'services',
                    'title' => strtoupper($pay->action ?? 'PAYMENT')." Receipt {$pay->payment_number}",
                    'description' => 'Amount: ₱'.number_format((float) $pay->amount, 2).' via '.strtoupper($pay->payment_method).($pay->reason ? " — {$pay->reason}" : ''),
                    'actor_name' => $pay->recordedBy?->name ?? 'Cashier',
                    'occurred_at' => $pay->recorded_at?->toIso8601String() ?? $pay->created_at?->toIso8601String(),
                ]);
            }
        }

        // 8. Package Enrollments
        $packages = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with('package')
            ->get();

        foreach ($packages as $pkg) {
            $timeline->push([
                'id' => 'pkg-'.$pkg->id,
                'category' => 'package_enrollment',
                'filter_group' => 'services',
                'title' => 'Enrolled in Package: '.($pkg->package?->package_name ?? 'Treatment Package'),
                'description' => 'Contract Total: ₱'.number_format((float) $pkg->total_payable, 2).' • Paid: ₱'.number_format((float) $pkg->amount_paid, 2),
                'actor_name' => 'Clinic Packages',
                'occurred_at' => $pkg->created_at?->toIso8601String(),
            ]);
        }

        // 9. Transactional Email Deliveries
        $deliveries = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->get();

        foreach ($deliveries as $del) {
            $timeline->push([
                'id' => 'email-'.$del->id,
                'category' => 'email_delivery',
                'filter_group' => 'visits',
                'title' => 'Email Notification: '.($del->subject_summary ?: $del->event_type),
                'description' => 'Status: '.strtoupper((string) $del->status).' • Recipient: '.($del->recipient_reference ?: 'Masked'),
                'actor_name' => 'Transactional Mailer',
                'occurred_at' => $del->created_at?->toIso8601String(),
            ]);
        }

        $filter = (string) $request->query('filter', 'all');
        if (in_array($filter, ['services', 'transfers', 'visits'], true)) {
            $timeline = $timeline->where('filter_group', $filter)->values();
        }

        $sorted = $timeline->sortByDesc('occurred_at')->values();

        return response()->json([
            'success' => true,
            'patient_id' => $patient->id,
            'chart_number' => $patient->chart_number,
            'total_events' => $sorted->count(),
            'activity' => $sorted,
        ]);
    }

    private function inferModuleFromAction(string $action, string $resourceType): string
    {
        $haystack = strtolower($action.' '.$resourceType);
        if (str_contains($haystack, 'patient')) {
            return 'patients';
        }
        if (str_contains($haystack, 'appointment') || str_contains($haystack, 'calendar')) {
            return 'appointments';
        }
        if (str_contains($haystack, 'queue') || str_contains($haystack, 'walkin')) {
            return 'queue';
        }
        if (str_contains($haystack, 'billing') || str_contains($haystack, 'invoice') || str_contains($haystack, 'payment') || str_contains($haystack, 'package')) {
            return 'billing';
        }
        if (str_contains($haystack, 'followup') || str_contains($haystack, 'follow_up')) {
            return 'follow_up';
        }
        if (str_contains($haystack, 'email') || str_contains($haystack, 'notification')) {
            return 'email';
        }
        if (str_contains($haystack, 'clinical') || str_contains($haystack, 'odontogram') || str_contains($haystack, 'ledger') || str_contains($haystack, 'visit')) {
            return 'clinical';
        }

        return 'administration';
    }

    private function formatAuditSummary(string $action, ?string $resourceType, ?string $resourceId, array $context): string
    {
        $res = $resourceType ? "{$resourceType}".($resourceId ? " #{$resourceId}" : '') : 'clinic resource';
        $reason = $context['reason'] ?? $context['status'] ?? $context['new_payment_status'] ?? null;

        return "{$action} on {$res}".($reason ? " ({$reason})" : '');
    }
}
