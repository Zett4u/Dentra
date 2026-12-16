<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Support\LedgerEditLogPresenter;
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
use Carbon\CarbonImmutable;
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
        $tenantCtx = TenantContext::current();
        $tenantId = (int) ($tenantCtx?->getTenantId() ?? 0);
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
        if (! in_array($role, ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff', 'receptionist'], true)) {
            abort(403, 'AUDIT_ACCESS_DENIED: Active clinic membership required to view clinic audit logs.');
        }

        $branchCtx = BranchContext::current();
        $canReadClinical = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class)
            ->can($user, 'clinical_records.read', $tenantCtx, $branchCtx);

        $isBranchScoped = in_array($role, ['branch_admin', 'doctor', 'staff', 'receptionist'], true);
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
        $dateFrom = $this->normalizeValidDate((string) $request->query('date_from', ''));
        $dateTo = $this->normalizeValidDate((string) $request->query('date_to', ''));

        $events = collect();

        // Non-admin team members (doctor/staff) can view their own actor events and operational
        // patient/clinical/appointment/queue events in their authorized branches, never clinic-wide admin/security governance logs.
        $isAdminAuditor = in_array($role, ['org_owner', 'admin', 'branch_admin'], true);

        // 1. Security & Domain Audit Events
        $secQuery = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->with('actor')
            ->orderByDesc('occurred_at')
            ->limit(200);
        if (! $isAdminAuditor) {
            $secQuery->where(function ($q) use ($user) {
                $q->where('actor_id', $user->id)
                    ->orWhereIn('resource_type', [
                        'patient',
                        'patient_visit',
                        'appointment',
                        'queue_ticket',
                        'clinical_follow_up',
                        'clinical_note',
                        'clinical_note_amendment',
                        'visit_attachment',
                        'visit_treatment_ledger',
                    ]);
            });
        }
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
            $secQuery->where('occurred_at', '>=', $dateFrom.' 00:00:00');
        }
        if ($dateTo !== '') {
            $secQuery->where('occurred_at', '<=', $dateTo.' 23:59:59');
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
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($ev->occurred_at ?? $ev->created_at),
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
                'actor_id' => $ah->actor_user_id ?? $ah->actor_patient_id,
                'actor_name' => $ah->resolveActorLabel('System'),
                'actor_type' => $ah->actor_type ?? 'user',
                'resource_type' => 'appointment',
                'resource_id' => (string) $ah->appointment_id,
                'patient_id' => $ah->actor_patient_id,
                'summary' => "Appointment #{$ah->appointment_id} transitioned {$ah->from_status} → {$ah->to_status}".($reasonText ? " ({$reasonText})" : ''),
                'context' => [
                    'from_status' => $ah->from_status,
                    'to_status' => $ah->to_status,
                    'reason' => $reasonText,
                ],
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($ah->created_at),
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
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($ql->created_at),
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
            $isFinancialField = in_array((string) $ll->field_changed, ['paid_amount', 'fee', 'discount_amount'], true);
            $redactClinicalDiff = ! $canReadClinical && ! $isFinancialField;
            $decodedOld = $redactClinicalDiff ? null : json_decode((string) $ll->old_value, true);
            $decodedNew = $redactClinicalDiff ? null : json_decode((string) $ll->new_value, true);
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
                'summary' => $redactClinicalDiff
                    ? "Digital Index Card (Visit #{$ll->visit_id}): {$fieldLabel} updated (Clinical details restricted)"
                    : "Digital Index Card (Visit #{$ll->visit_id}): {$fieldLabel} updated".($ll->edit_reason ? " ({$ll->edit_reason})" : ''),
                'context' => $this->auditService->scrubPhi([
                    'visit_id' => $ll->visit_id,
                    'ledger_id' => $ll->ledger_id,
                    'field_changed' => $ll->field_changed,
                    'old_value' => $redactClinicalDiff
                        ? '[REDACTED_CLINICAL_PHI]'
                        : (is_array($decodedOld) ? $this->auditService->scrubPhi($decodedOld) : $ll->old_value),
                    'new_value' => $redactClinicalDiff
                        ? '[REDACTED_CLINICAL_PHI]'
                        : (is_array($decodedNew) ? $this->auditService->scrubPhi($decodedNew) : $ll->new_value),
                    'reason' => $redactClinicalDiff ? '[REDACTED_CLINICAL_PHI]' : $ll->edit_reason,
                ]),
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($ll->created_at),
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
                'context' => $this->auditService->scrubPhi([
                    'from_status' => $fl->from_status,
                    'to_status' => $fl->to_status,
                    'notes' => $canReadClinical ? $fl->notes : '[REDACTED_CLINICAL_PHI]',
                ]),
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($fl->created_at),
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

        $capabilityResolver = app(CapabilityResolver::class);
        if (! $capabilityResolver->can($user, 'patients.view', $tenantCtx, $branchCtx, $patient)) {
            abort(403, 'Unauthorized to view activity for this patient.');
        }

        // SEC-S6-06: Redact clinical PHI details when caller lacks clinical_records.read
        $canReadClinical = $capabilityResolver->can($user, 'clinical_records.read', $tenantCtx, $branchCtx, $patient);

        // PERF-07: Gate source queries by requested filter and cap each source at 100 rows
        $filter = (string) $request->query('filter', 'all');
        $includeAll = ! in_array($filter, ['services', 'transfers', 'visits'], true);
        $includeVisits = $includeAll || $filter === 'visits';
        $includeTransfers = $includeAll || $filter === 'transfers';
        $includeServices = $includeAll || $filter === 'services';

        $timeline = collect();

        // 1. Patient Registration
        if ($includeVisits) {
            $timeline->push([
                'id' => 'pat-reg-'.$patient->id,
                'category' => 'patient_registration',
                'filter_group' => 'visits',
                'title' => "Patient Registered ({$patient->chart_number})",
                'description' => "Clinic chart {$patient->chart_number} created.",
                'actor_name' => 'Clinic Registration',
                'occurred_at' => \App\Support\ClinicTimezone::toIso8601($patient->created_at),
            ]);
        }

        // 1b & 1c. Doctor Assignments, Transfers & Release Logs
        if ($includeTransfers) {
            $assignments = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with(['doctor', 'assignedBy'])
                ->orderByDesc('id')
                ->limit(100)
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
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($asg->assigned_at ?? $asg->created_at),
                ]);
            }

            $releases = PatientReleaseLog::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with(['fromDoctor', 'releasedBy'])
                ->orderByDesc('id')
                ->limit(100)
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
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($rel->released_at ?? $rel->created_at),
                ]);
            }
        }

        // 2. Appointments & Confirmations / Reschedules / Cancellations
        if ($includeVisits || $includeTransfers) {
            $appointments = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with(['dentist', 'statusHistories.actor'])
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($appointments as $appt) {
                if ($includeVisits) {
                    $timeline->push([
                        'id' => 'appt-'.$appt->id,
                        'category' => 'appointment',
                        'filter_group' => 'visits',
                        'title' => 'Appointment Scheduled ('.strtoupper($appt->status).')',
                        'description' => ($appt->notes ?: 'Dental Appointment').' with '.User::formatDoctorName($appt->dentist, 'Any Dentist')." on {$appt->appointment_day?->format('Y-m-d')} at ".($appt->scheduled_start_at?->format('H:i') ?? 'Open Time'),
                        'actor_name' => $appt->dentist?->name ?? 'Scheduling',
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($appt->created_at),
                    ]);
                }

                foreach ($appt->statusHistories as $hist) {
                    $histGroup = $hist->reason_code === 'doctor_transfer' ? 'transfers' : 'visits';
                    if (($histGroup === 'transfers' && ! $includeTransfers) || ($histGroup === 'visits' && ! $includeVisits)) {
                        continue;
                    }
                    $reasonPart = $hist->notes ?: $hist->reason_code;
                    $timeline->push([
                        'id' => 'appt-hist-'.$hist->id,
                        'category' => 'appointment_lifecycle',
                        'filter_group' => $histGroup,
                        'title' => 'Appointment Status: '.strtoupper((string) $hist->to_status),
                        'description' => "Status {$hist->from_status} → {$hist->to_status}".($reasonPart ? " — {$reasonPart}" : ''),
                        'actor_name' => $hist->resolveActorLabel('Clinic Staff'),
                        'actor_type' => $hist->actor_type ?? 'user',
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($hist->created_at),
                    ]);
                }
            }
        }

        // 3. Queue Check-in / Call / Seat / Complete
        if ($includeVisits) {
            $tickets = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with('dentist')
                ->orderByDesc('id')
                ->limit(100)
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
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($ticket->check_in_time ?? $ticket->created_at),
                ]);
            }
        }

        // 4. Clinical Encounters & Hoisted Digital Index Card Rows (PERF-07: zero N+1, unused clinicalNote dropped)
        $visitsById = collect();
        if ($includeVisits || $includeServices) {
            $visits = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with('treatingDoctor')
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            $visitsById = $visits->keyBy('id');

            if ($includeVisits) {
                foreach ($visits as $visit) {
                    $attendingName = $visit->treatingDoctor?->name ?? 'Dentist';
                    $visitDescription = $canReadClinical
                        ? ($visit->clinical_summary ?: 'Attending: '.$attendingName)
                        : 'Attending: '.$attendingName.' • Clinical summary restricted';

                    $timeline->push([
                        'id' => 'visit-'.$visit->id,
                        'category' => 'clinical_encounter',
                        'filter_group' => 'visits',
                        'title' => "Clinical Encounter #{$visit->id} (".strtoupper($visit->status).')',
                        'description' => $visitDescription,
                        'actor_name' => $visit->treatingDoctor?->name ?? 'Attending Dentist',
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($visit->started_at ?? $visit->created_at),
                    ]);
                }
            }
        }

        if ($includeServices) {
            // Hoisted VisitTreatmentLedger query (eliminates 2N N+1 loop)
            $visitIds = $visitsById->keys()->all();
            $ledgerRows = ! empty($visitIds)
                ? VisitTreatmentLedger::where('tenant_id', $tenantId)
                    ->whereIn('visit_id', $visitIds)
                    ->where('is_deleted', false)
                    ->with('doctor')
                    ->orderByDesc('id')
                    ->limit(100)
                    ->get()
                : collect();

            foreach ($ledgerRows as $row) {
                $parentVisit = $visitsById->get($row->visit_id);
                $timeline->push([
                    'id' => 'ledger-'.$row->id,
                    'category' => 'digital_index_card',
                    'filter_group' => 'services',
                    'title' => $canReadClinical
                        ? "Digital Index Card: {$row->finding}"
                        : 'Treatment Ledger Entry (Clinical details restricted)',
                    'description' => $canReadClinical
                        ? 'Tooth: '.($row->tooth_number ?: 'General').' • Fee: ₱'.number_format((float) $row->fee, 2).' • Status: '.($row->status ?? 'COMPLETED')
                        : 'Fee: ₱'.number_format((float) $row->fee, 2).' • Status: '.($row->status ?? 'COMPLETED'),
                    'actor_name' => $row->doctor?->name ?? ($parentVisit?->treatingDoctor?->name ?? 'Dentist'),
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($row->created_at),
                ]);
            }

            // 4b. Treatment Audit History (LedgerEditLog via shared LedgerEditLogPresenter)
            $ledgerEditLogs = LedgerEditLog::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with('editor')
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($ledgerEditLogs as $editLog) {
                $formatted = LedgerEditLogPresenter::format($editLog);
                $isPaymentAudit = $formatted['field_changed'] === 'paid_amount';
                $description = ($canReadClinical || $isPaymentAudit)
                    ? $formatted['change_summary'].($formatted['visit_id'] ? " • Visit #{$formatted['visit_id']}" : '')
                    : 'Clinical ledger entry updated (restricted to attending clinicians)'.($formatted['visit_id'] ? " • Visit #{$formatted['visit_id']}" : '');

                $timeline->push([
                    'id' => 'ledger-edit-'.$formatted['id'],
                    'category' => 'ledger_audit',
                    'filter_group' => 'services',
                    'title' => 'Treatment Ledger Audit: '.$formatted['action'],
                    'description' => $description,
                    'actor_name' => $formatted['recorded_by'],
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($editLog->created_at),
                ]);
            }

            // 5. Odontogram Tooth Records
            $toothRecords = PatientToothRecord::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with('recordedBy')
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($toothRecords as $tr) {
                $timeline->push([
                    'id' => 'tooth-'.$tr->id,
                    'category' => 'odontogram',
                    'filter_group' => 'services',
                    'title' => $canReadClinical
                        ? "Odontogram Tooth #{$tr->tooth_number}: {$tr->condition}"
                        : 'Odontogram Chart Updated (Clinical details restricted)',
                    'description' => $canReadClinical
                        ? 'Dentition: '.($tr->dentition_type ?? 'permanent').' • Status: '.($tr->treatment_status ?? 'existing').($tr->notes ? " • {$tr->notes}" : '')
                        : 'Status: '.($tr->treatment_status ?? 'recorded').' • Restricted to attending clinicians',
                    'actor_name' => $tr->recordedBy?->name ?? 'Dentist',
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($tr->updated_at ?? $tr->created_at),
                ]);
            }
        }

        // 6. Clinical Follow-Ups
        if ($includeVisits) {
            $followUps = ClinicalFollowUp::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with('responsibleUser')
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($followUps as $fu) {
                $fuDesc = $canReadClinical
                    ? ($fu->notes ?: 'Follow-Up')
                    : 'Scheduled Care Follow-Up';
                $timeline->push([
                    'id' => 'fu-'.$fu->id,
                    'category' => 'follow_up',
                    'filter_group' => 'visits',
                    'title' => 'Clinical Follow-Up ('.strtoupper($fu->status).')',
                    'description' => $fuDesc." • Due: {$fu->recommended_due_date?->format('Y-m-d')}",
                    'actor_name' => $fu->responsibleUser?->name ?? 'Follow-Up Center',
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($fu->updated_at ?? $fu->created_at),
                ]);
            }
        }

        // 7 & 8. Invoices, Payments, Receipts, Voids & Package Enrollments
        if ($includeServices) {
            $invoices = Invoice::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with(['payments.recordedBy', 'doctor'])
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($invoices as $inv) {
                $timeline->push([
                    'id' => 'inv-'.$inv->id,
                    'category' => 'invoice',
                    'filter_group' => 'services',
                    'title' => "Official Invoice {$inv->invoice_number} (".strtoupper($inv->payment_status).')',
                    'description' => 'Total: ₱'.number_format((float) $inv->total_amount, 2).' • Balance: ₱'.number_format((float) $inv->balance_due, 2),
                    'actor_name' => $inv->doctor?->name ?? 'Billing',
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($inv->created_at),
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
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($pay->recorded_at ?? $pay->created_at),
                    ]);
                }
            }

            $packages = PatientPackage::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->with(['package', 'cancelledBy', 'voidedBy'])
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($packages as $pkg) {
                $pkgName = $pkg->package?->package_name ?? 'Treatment Package';
                $timeline->push([
                    'id' => 'pkg-'.$pkg->id,
                    'category' => 'package_enrollment',
                    'filter_group' => 'services',
                    'title' => 'Enrolled in Package: '.$pkgName,
                    'description' => 'Contract Total: ₱'.number_format((float) $pkg->total_payable, 2).' • Paid: ₱'.number_format((float) $pkg->amount_paid, 2),
                    'actor_name' => 'Clinic Packages',
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($pkg->created_at),
                ]);

                if ($pkg->cancelled_at) {
                    $timeline->push([
                        'id' => 'pkg-cancelled-'.$pkg->id,
                        'category' => 'package_cancelled',
                        'filter_group' => 'services',
                        'title' => 'Package Membership Cancelled: '.$pkgName,
                        'description' => 'Reason: '.($pkg->cancellation_reason ?: 'Cancelled').' • Paid Preserved: ₱'.number_format((float) $pkg->amount_paid, 2),
                        'actor_name' => $pkg->cancelledBy?->name ?? 'Clinic Staff',
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($pkg->cancelled_at),
                    ]);
                }

                if ($pkg->voided_at) {
                    $timeline->push([
                        'id' => 'pkg-voided-'.$pkg->id,
                        'category' => 'package_voided',
                        'filter_group' => 'services',
                        'title' => 'Package Membership Voided: '.$pkgName,
                        'description' => 'Reason: '.($pkg->void_reason ?: 'Voided').' • Historical Paid: ₱'.number_format((float) $pkg->amount_paid, 2),
                        'actor_name' => $pkg->voidedBy?->name ?? 'Admin',
                        'occurred_at' => \App\Support\ClinicTimezone::toIso8601($pkg->voided_at),
                    ]);
                }
            }
        }

        // 9. Transactional Email Deliveries
        if ($includeVisits) {
            $deliveries = NotificationDelivery::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->orderByDesc('id')
                ->limit(100)
                ->get();

            foreach ($deliveries as $del) {
                $timeline->push([
                    'id' => 'email-'.$del->id,
                    'category' => 'email_delivery',
                    'filter_group' => 'visits',
                    'title' => 'Email Notification: '.($del->subject_summary ?: $del->event_type),
                    'description' => 'Status: '.strtoupper((string) $del->status).' • Recipient: '.($del->recipient_reference ?: 'Masked'),
                    'actor_name' => 'Transactional Mailer',
                    'occurred_at' => \App\Support\ClinicTimezone::toIso8601($del->created_at),
                ]);
            }
        }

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

    private function normalizeValidDate(string $rawDate): string
    {
        $trimmed = trim($rawDate);
        if ($trimmed === '' || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed)) {
            return '';
        }

        try {
            $parsed = CarbonImmutable::createFromFormat('!Y-m-d', $trimmed);

            return ($parsed !== false && $parsed->format('Y-m-d') === $trimmed) ? $trimmed : '';
        } catch (\Throwable) {
            return '';
        }
    }

    private function formatAuditSummary(string $action, ?string $resourceType, ?string $resourceId, array $context): string
    {
        $res = $resourceType ? "{$resourceType}".($resourceId ? " #{$resourceId}" : '') : 'clinic resource';
        $reason = $context['reason'] ?? $context['status'] ?? $context['new_payment_status'] ?? null;

        return "{$action} on {$res}".($reason ? " ({$reason})" : '');
    }
}
