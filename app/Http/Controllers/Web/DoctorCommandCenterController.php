<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class DoctorCommandCenterController extends Controller
{
    /**
     * Render Doctor Command Center (DCC) Inertia Page.
     */
    public function index(Request $request): Response|JsonResponse
    {
        [$tenantContext, $branchContext] = $this->assertDccAuthorized($request);

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        [$targetDentistUserId, $profile] = $this->resolveTargetDentist($request, $tenantId, $branchId);

        $summary = $this->buildSummary($tenantId, $branchId, $targetDentistUserId, $profile);

        if ($request->wantsJson()) {
            return response()->json(array_merge(['success' => true], $summary));
        }

        return Inertia::render('DCC/CommandCenter', $summary);
    }

    /**
     * AJAX endpoint matching Legacy V1 doctor_command_center_ajax.php?action=get_summary
     */
    public function summary(Request $request): JsonResponse
    {
        [$tenantContext, $branchContext] = $this->assertDccAuthorized($request);

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        [$targetDentistUserId, $profile] = $this->resolveTargetDentist($request, $tenantId, $branchId);

        $summary = $this->buildSummary($tenantId, $branchId, $targetDentistUserId, $profile);

        return response()->json(array_merge(['success' => true], $summary));
    }

    /**
     * Enforce tenant/branch contexts, EMR plan entitlement, verified practitioner credentials, and branch membership.
     *
     * @return array{0: TenantContext, 1: BranchContext}
     */
    private function assertDccAuthorized(Request $request): array
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $user = $request->user();

        if (! $user) {
            abort(403, 'UNAUTHENTICATED');
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $actorRole = $tenantContext->getRole() ?: $user->role;
        $capabilityResolver = app(CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        if ($actorRole === 'doctor' && ! $isSoloPractice) {
            if (! $user->isVerifiedDentist($tenantId)) {
                abort(403, 'UNAUTHORIZED_DCC_ACCESS: Your practitioner credentials must be verified before accessing Doctor Command Center.');
            }

            $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->exists();

            if ($tenantTracksBranches && ! ($branchContext->isOrgAdminBypass() ?? false)) {
                if (! $user->getActiveBranchMembership($tenantId, $branchId)) {
                    abort(403, 'BRANCH_ACCESS_DENIED: Doctor does not hold active membership in the selected branch.');
                }
            }

            return [$tenantContext, $branchContext];
        }

        $canAccessDcc = ($actorRole === 'doctor')
            || ($isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true))
            || ($actorRole !== 'staff' && ($capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)
                || $capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext)));

        if (! $canAccessDcc) {
            abort(403, 'UNAUTHORIZED_DCC_ACCESS: Doctor Command Center is restricted to licensed dentists and authorized clinicians.');
        }

        return [$tenantContext, $branchContext];
    }

    /**
     * Resolve the practitioner whose DCC queue is rendered (supervisors/admins may inspect a colleague; ordinary doctors see self).
     *
     * @return array{0: int, 1: ?DentistProfile}
     */
    private function resolveTargetDentist(Request $request, int $tenantId, int $branchId): array
    {
        $user = $request->user();
        $actorRole = TenantContext::current()?->getRole() ?: $user->role;
        $ownProfile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $user->id)
            ->first();

        $requestedDentistId = (int) ($request->input('dentist_id') ?? $request->input('doctor_id') ?? 0);
        if ($requestedDentistId > 0 && $requestedDentistId !== (int) $user->id) {
            $canSupervise = (bool) ($ownProfile?->can_supervise) || in_array($actorRole, ['org_owner', 'admin'], true);
            if (! $canSupervise) {
                abort(403, 'UNAUTHORIZED_HORIZONTAL_LOOKUP: Only clinic administrators or supervising dentists may view another practitioner queue.');
            }

            $supervisedProfile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $requestedDentistId)
                ->first();
            if (! $supervisedProfile) {
                abort(404, 'Target practitioner not found in this clinic tenant.');
            }

            return [$requestedDentistId, $supervisedProfile];
        }

        $tenantOperationsMode = TenantContext::current()?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = BranchContext::current()?->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        // In All-in-One (Solo Practice) mode, administrators operate DCC directly as the attending practitioner
        if ($isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true)) {
            $profile = DentistProfile::ensureSoloPracticeProfile($tenantId, (int) $user->id, $branchId);

            return [(int) $user->id, $profile];
        }

        if ($ownProfile) {
            return [(int) $user->id, $ownProfile];
        }

        $firstDentist = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
            ->where('branch_memberships.branch_id', $branchId)
            ->where('branch_memberships.status', 'active')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('dentist_profiles.verification_status', 'verified')
            ->select(['users.id'])
            ->first();

        if ($firstDentist) {
            $targetId = (int) $firstDentist->id;
            $profile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $targetId)
                ->first();

            return [$targetId, $profile];
        }

        return [(int) $user->id, null];
    }

    private function buildSummary(int $tenantId, int $branchId, int $dentistUserId, ?DentistProfile $profile): array
    {
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->toDateString();
        $dentistUser = User::find($dentistUserId);
        $dentistName = User::formatDoctorName($dentistUser, 'Unknown Doctor');

        // 1. Doctor's queue tickets for today
        $doctorTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where(function ($q) use ($dentistUserId) {
                $q->where('dentist_user_id', $dentistUserId)
                    ->orWhere(function ($sub) use ($dentistUserId) {
                        $sub->whereNull('dentist_user_id')
                            ->where('scheduled_dentist_user_id', $dentistUserId);
                    });
            })
            ->where('queue_date', $today)
            ->with(['patient', 'appointment'])
            ->orderByRaw("CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC")
            ->orderByRaw("
                CASE 
                    WHEN scheduled_start_at IS NOT NULL AND queue_type != 'open_time' THEN scheduled_start_at 
                    ELSE check_in_time 
                END ASC
            ")
            ->orderBy('check_in_time', 'asc')
            ->orderBy('queue_number', 'asc')
            ->get();

        $currentTicket = $doctorTickets->where('status', 'current')->first();
        $calledTickets = collect([]);
        if ($currentTicket && ! $currentTicket->visit_id) {
            $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
            $currentTicket = DB::transaction(function () use ($tenantId, $branchId, $dentistUserId, $currentTicket, $effectiveAccess) {
                $lockedTicket = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('id', $currentTicket->id)
                    ->lockForUpdate()
                    ->first();

                if (! $lockedTicket) {
                    return $currentTicket;
                }

                if ($lockedTicket->visit_id) {
                    $currentTicket->visit_id = $lockedTicket->visit_id;

                    return $currentTicket;
                }

                $openVisit = PatientVisit::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('patient_id', $lockedTicket->patient_id)
                    ->where('status', 'open')
                    ->where(function ($q) use ($lockedTicket) {
                        $q->where('queue_ticket_id', $lockedTicket->id);
                        if ($lockedTicket->appointment_id) {
                            $q->orWhere('appointment_id', $lockedTicket->appointment_id);
                        }
                    })
                    ->latest('id')
                    ->lockForUpdate()
                    ->first();

                if (! $openVisit && ! $effectiveAccess->isReadOnly()) {
                    $resolvedDocId = $dentistUserId ?: $lockedTicket->dentist_user_id;
                    $openVisit = PatientVisit::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'patient_id' => $lockedTicket->patient_id,
                        'doctor_id' => $lockedTicket->scheduled_dentist_user_id ?: $resolvedDocId,
                        'treating_doctor_id' => $resolvedDocId,
                        'appointment_id' => $lockedTicket->appointment_id,
                        'queue_ticket_id' => $lockedTicket->id,
                        'status' => 'open',
                        'visit_type' => $lockedTicket->is_walk_in ? 'walk_in' : 'consultation',
                        'started_at' => now(),
                        'chief_complaint' => $lockedTicket->notes,
                    ]);
                }

                if ($openVisit) {
                    $currentTicket->visit_id = $openVisit->id;
                    if (! $effectiveAccess->isReadOnly()) {
                        $lockedTicket->visit_id = $openVisit->id;
                        $lockedTicket->save();
                    }
                }

                return $currentTicket;
            });
        }
        $waitingTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->whereIn('status', ['waiting', 'called', 'seated'])
            ->with(['patient', 'appointment', 'dentist', 'scheduledDentist'])
            ->orderByRaw(
                'CASE WHEN dentist_user_id = ? OR scheduled_dentist_user_id = ? THEN 0 ELSE 1 END ASC',
                [$dentistUserId, $dentistUserId]
            )
            ->orderByRaw('CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC')
            ->orderByRaw("
                CASE 
                    WHEN scheduled_start_at IS NOT NULL AND queue_type != 'open_time' THEN scheduled_start_at 
                    ELSE check_in_time 
                END ASC
            ")
            ->orderBy('check_in_time', 'asc')
            ->orderBy('queue_number', 'asc')
            ->get();
        $completedTickets = $doctorTickets->where('status', 'done')->values();

        // 2. Available walk-ins for claim or doctor acceptance:
        // - Unassigned walk-ins (dentist_user_id is null) with status 'pending' or 'waiting'
        // - OR walk-ins assigned to this doctor that are still 'pending' acceptance (e.g. assigned by reception)
        $availableWalkIns = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('is_walk_in', true)
            ->where('queue_date', $today)
            ->where(function ($q) use ($dentistUserId) {
                $q->where(function ($sub) {
                    $sub->whereNull('dentist_user_id')
                        ->whereIn('status', ['pending', 'waiting']);
                })->orWhere(function ($sub) use ($dentistUserId) {
                    $sub->where(function ($d) use ($dentistUserId) {
                        $d->where('dentist_user_id', $dentistUserId)
                            ->orWhere('scheduled_dentist_user_id', $dentistUserId);
                    })->where('status', 'pending');
                });
            })
            ->with('patient')
            ->orderBy('check_in_time', 'asc')
            ->orderBy('queue_number', 'asc')
            ->get()
            ->map(function (QueueTicket $ticket) use ($timezone, $dentistUserId) {
                $isAssignedToMe = (int) $ticket->dentist_user_id === (int) $dentistUserId || (int) $ticket->scheduled_dentist_user_id === (int) $dentistUserId;

                return [
                    'id' => (int) $ticket->id,
                    'queue_code' => $ticket->queue_code,
                    'patient_id' => (int) $ticket->patient_id,
                    'patient_name' => $ticket->patient ? trim("{$ticket->patient->first_name} {$ticket->patient->last_name}") : 'Walk-in Patient',
                    'patient_first_name' => $ticket->patient?->first_name,
                    'patient_last_name' => $ticket->patient?->last_name,
                    'patient_phone' => $ticket->patient?->phone,
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($ticket->check_in_time, 'h:i A', $timezone),
                    'notes' => $ticket->notes,
                    'is_assigned_to_me' => $isAssignedToMe,
                    'assigned_label' => $isAssignedToMe ? 'Assigned to You' : 'Unassigned',
                ];
            });

        // 3. Shared branch appointments and walk-in encounters for today (own-doctor prioritized first)
        $scheduledAppointments = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('appointment_day', $today)
            ->with(['patient', 'dentist', 'queueTickets'])
            ->orderByRaw('CASE WHEN dentist_user_id = ? THEN 0 ELSE 1 END ASC', [$dentistUserId])
            ->orderBy('scheduled_start_at', 'asc')
            ->get()
            ->map(function (Appointment $appt) use ($dentistUserId) {
                $activeTicket = $appt->queueTickets
                    ->sortByDesc('id')
                    ->whereIn('status', ['waiting', 'called', 'seated', 'current', 'pending', 'done'])
                    ->first();

                $timeStr = $appt->scheduling_type === 'open_time'
                    ? 'Open Time (Anytime)'
                    : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A').' - '.($appt->scheduled_end_at ? $appt->scheduled_end_at->format('h:i A') : '') : 'Flexible');

                $assignedDocName = $appt->dentist ? User::formatDoctorName($appt->dentist) : 'Assigned Dentist';

                return [
                    'id' => (int) $appt->id,
                    'revision' => (int) $appt->revision,
                    'appointment_day' => $appt->appointment_day instanceof \DateTimeInterface ? $appt->appointment_day->format('Y-m-d') : (string) $appt->appointment_day,
                    'time' => $timeStr,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $appt->patient ? trim("{$appt->patient->first_name} {$appt->patient->last_name}") : 'Patient',
                    'patient_first_name' => $appt->patient?->first_name,
                    'patient_last_name' => $appt->patient?->last_name,
                    'patient_phone' => $appt->patient?->phone,
                    'chart_number' => $appt->patient?->chart_number,
                    'status' => $appt->status,
                    'scheduling_type' => $appt->scheduling_type,
                    'purpose' => $appt->purpose,
                    'dentist_user_id' => (int) $appt->dentist_user_id,
                    'dentist_name' => $assignedDocName,
                    'is_assigned_to_me' => (int) $appt->dentist_user_id === $dentistUserId,
                    'current_dentist_user_id' => $activeTicket?->dentist_user_id ? (int) $activeTicket->dentist_user_id : null,
                    'queue_code' => $activeTicket?->queue_code ?? '-',
                    'queue_status' => $activeTicket?->status ?? null,
                    'queue_id' => $activeTicket?->id ?? null,
                    'visit_id' => $activeTicket?->visit_id ? (int) $activeTicket->visit_id : null,
                    'is_walk_in_ticket' => false,
                ];
            });

        // Shared branch walk-in tickets for today (own/unassigned first)
        $walkInAppointments = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->where('is_walk_in', true)
            ->whereNull('appointment_id')
            ->whereIn('status', ['pending', 'waiting', 'called', 'seated', 'current', 'done', 'cancelled'])
            ->with(['patient', 'dentist', 'scheduledDentist'])
            ->orderByRaw(
                'CASE WHEN dentist_user_id = ? OR scheduled_dentist_user_id = ? THEN 0 WHEN dentist_user_id IS NULL THEN 1 ELSE 2 END ASC',
                [$dentistUserId, $dentistUserId]
            )
            ->orderBy('check_in_time', 'asc')
            ->get()
            ->map(function (QueueTicket $ticket) use ($timezone, $dentistUserId) {
                $status = match ($ticket->status) {
                    'done' => 'completed',
                    'cancelled' => (str_contains(strtolower((string) $ticket->cancellation_reason), 'no-show') || str_contains(strtolower((string) $ticket->cancellation_reason), 'no show')) ? 'no_show' : 'cancelled',
                    'current', 'seated' => 'seated',
                    default => 'checked_in',
                };
                $assignedDoc = $ticket->dentist ?? $ticket->scheduledDentist;
                $isMine = (int) $ticket->dentist_user_id === $dentistUserId || (int) $ticket->scheduled_dentist_user_id === $dentistUserId;

                return [
                    'id' => null,
                    'row_key' => 'walkin-' . (int) $ticket->id,
                    'revision' => null,
                    'appointment_day' => $ticket->queue_date?->format('Y-m-d'),
                    'time' => 'Walk-in (' . \App\Support\ClinicTimezone::formatInstant($ticket->check_in_time, 'h:i A', $timezone) . ')',
                    'patient_id' => (int) $ticket->patient_id,
                    'patient_name' => $ticket->patient ? trim("{$ticket->patient->first_name} {$ticket->patient->last_name}") : 'Walk-in Patient',
                    'patient_first_name' => $ticket->patient?->first_name,
                    'patient_last_name' => $ticket->patient?->last_name,
                    'patient_phone' => $ticket->patient?->phone,
                    'chart_number' => $ticket->patient?->chart_number,
                    'status' => $status,
                    'scheduling_type' => 'walk_in',
                    'purpose' => $ticket->notes,
                    'dentist_user_id' => $ticket->dentist_user_id ? (int) $ticket->dentist_user_id : null,
                    'dentist_name' => $assignedDoc ? User::formatDoctorName($assignedDoc) : 'First Available',
                    'is_assigned_to_me' => $isMine,
                    'current_dentist_user_id' => $ticket->status === 'current' && $ticket->dentist_user_id ? (int) $ticket->dentist_user_id : null,
                    'queue_code' => $ticket->queue_code ?? '-',
                    'queue_status' => $ticket->status,
                    'queue_id' => (int) $ticket->id,
                    'visit_id' => $ticket->visit_id ? (int) $ticket->visit_id : null,
                    'is_walk_in_ticket' => true,
                ];
            });

        $appointments = $scheduledAppointments->concat($walkInAppointments)->values();

        $patientIdsForResched = $appointments
            ->filter(fn ($a) => in_array($a['status'], ['no_show', 'cancelled', 'needs_reschedule'], true))
            ->pluck('patient_id')
            ->unique()
            ->values();

        if ($patientIdsForResched->isNotEmpty()) {
            $reschedByPatient = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereIn('patient_id', $patientIdsForResched)
                ->where('status', 'needs_reschedule')
                ->where('appointment_day', '>=', $today)
                ->orderByDesc('id')
                ->get(['id', 'patient_id', 'appointment_day'])
                ->unique('patient_id')
                ->keyBy('patient_id');

            $appointments = $appointments->map(function ($row) use ($reschedByPatient) {
                $resched = $reschedByPatient->get($row['patient_id']);
                if ($resched && in_array($row['status'], ['no_show', 'cancelled', 'needs_reschedule'], true)) {
                    $row['status'] = 'needs_reschedule';
                    $row['rescheduled_day'] = $resched->appointment_day?->format('Y-m-d');
                }
                return $row;
            });
        }

        $formatTicket = function (?QueueTicket $ticket) use ($timezone, $dentistUserId) {
            if (! $ticket) {
                return null;
            }

            $isAssignedToMe = (int) $ticket->dentist_user_id === $dentistUserId || (int) $ticket->scheduled_dentist_user_id === $dentistUserId;
            $assignedDoc = $ticket->scheduledDentist ?? $ticket->dentist;

            return [
                'id' => (int) $ticket->id,
                'queue_code' => $ticket->queue_code,
                'queue_number' => (int) $ticket->queue_number,
                'status' => $ticket->status,
                'queue_type' => $ticket->queue_type,
                'patient_id' => (int) $ticket->patient_id,
                'patient_name' => $ticket->patient ? trim("{$ticket->patient->first_name} {$ticket->patient->last_name}") : 'Patient',
                'patient_first_name' => $ticket->patient?->first_name,
                'patient_last_name' => $ticket->patient?->last_name,
                'patient_phone' => $ticket->patient?->phone,
                'chart_number' => $ticket->patient?->chart_number,
                'check_in_time' => \App\Support\ClinicTimezone::formatInstant($ticket->check_in_time, 'h:i A', $timezone),
                'called_at' => \App\Support\ClinicTimezone::formatInstant($ticket->called_at, 'h:i A', $timezone),
                'seated_at' => \App\Support\ClinicTimezone::formatInstant($ticket->seated_at, 'h:i A', $timezone),
                'started_at' => \App\Support\ClinicTimezone::formatInstant($ticket->started_at, 'h:i A', $timezone),
                'completed_time' => \App\Support\ClinicTimezone::formatInstant($ticket->completed_time, 'h:i A', $timezone),
                'appointment_id' => $ticket->appointment_id ? (int) $ticket->appointment_id : null,
                'visit_id' => $ticket->visit_id ? (int) $ticket->visit_id : null,
                'is_walk_in' => (bool) $ticket->is_walk_in,
                'is_assigned_to_me' => $isAssignedToMe,
                'assigned_label' => $isAssignedToMe ? 'Assigned to You' : ($assignedDoc ? User::formatDoctorName($assignedDoc) : 'Unassigned'),
                'notes' => $ticket->notes,
            ];
        };

        $branchContext = BranchContext::current();
        $patientOptionsQuery = Patient::where('tenant_id', $tenantId)
            ->where('status', 'active');

        if (! ($branchContext?->isOrgAdminBypass() ?? false) && $branchId > 0) {
            $patientOptionsQuery->whereHas('branchAssignments', function ($sub) use ($tenantId, $branchId) {
                $sub->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId);
            });
        }

        $patientOptions = $patientOptionsQuery
            ->orderBy('first_name', 'asc')
            ->limit(100)
            ->get()
            ->map(function (Patient $p) {
                return [
                    'id' => (int) $p->id,
                    'name' => trim("{$p->first_name} {$p->last_name}"),
                    'chart_number' => $p->chart_number,
                ];
            });

        // 4. Reception-specific panels (Incomplete Clinical Notes, Pending Treatment Plans, Follow-Up Cases)
        // are removed from the dedicated Doctor Command Center clinical workspace per part 2.docx specifications.
        $incompleteClinicalNotes = collect([]);
        $pendingTreatmentPlans = collect([]);
        $followUpCases = collect([]);

        $pendingPlansCount = VisitTreatmentLedger::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('is_deleted', false)
            ->where('status', 'planned')
            ->where(function ($q) use ($dentistUserId) {
                $q->where('doctor_id', $dentistUserId)
                    ->orWhereHas('visit', function ($vq) use ($dentistUserId) {
                        $vq->where('treating_doctor_id', $dentistUserId);
                    });
            })->count();

        $followUpsDueCount = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereIn('status', [
                ClinicalFollowUp::STATUS_SCHEDULED,
                ClinicalFollowUp::STATUS_CONTACTED,
                ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
                ClinicalFollowUp::STATUS_CONFIRMED,
            ])
            ->where(function ($q) use ($dentistUserId) {
                $q->where('responsible_user_id', $dentistUserId)
                    ->orWhereNull('responsible_user_id');
            })->count();

        // 7. Doctor Schedule & Leave Status for Today
        $nowBranch = CarbonImmutable::now($timezone);
        $dayCode = strtolower($nowBranch->format('D'));
        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $leaveDates = is_array($profile?->leave_dates) ? $profile->leave_dates : [];
        $isOnLeaveToday = in_array($today, $leaveDates, true);
        $isWorkingDay = $schedule ? $schedule->isWorkingDay($dayCode) : false;

        $todaySchedule = [
            'branch_name' => $branch?->name ?? 'Active Branch',
            'day_label' => $nowBranch->format('l'),
            'date' => $today,
            'has_configured_schedule' => $schedule !== null,
            'is_working_day' => $isWorkingDay && ! $isOnLeaveToday,
            'is_on_leave_today' => $isOnLeaveToday,
            'start_time' => ($schedule && $isWorkingDay) ? $schedule->getDayStart($dayCode) : null,
            'end_time' => ($schedule && $isWorkingDay) ? $schedule->getDayEnd($dayCode) : null,
            'lunch_start' => $schedule?->lunch_start,
            'lunch_end' => $schedule?->lunch_end,
            'slot_duration_minutes' => $schedule?->slot_duration_minutes ?? 60,
            'leave_dates' => array_values($leaveDates),
        ];

        return [
            'doctor' => [
                'id' => $dentistUserId,
                'name' => $dentistName,
                'specialization' => $profile?->specialization ?? 'General Dentistry',
                'license_number' => $profile?->license_number,
                'verification_status' => $profile?->verification_status ?? 'unverified',
                'can_prescribe' => (bool) ($profile?->canPrescribe() ?? false),
                'queue_status' => $profile?->queue_status ?? 'available',
            ],
            'todaySchedule' => $todaySchedule,
            'currentPatient' => $formatTicket($currentTicket),
            'calledQueue' => $calledTickets->map($formatTicket)->values(),
            'waitingQueue' => $waitingTickets->map($formatTicket)->values(),
            'completedQueue' => $completedTickets->map($formatTicket)->values(),
            'availableWalkIns' => $availableWalkIns,
            'appointments' => $appointments,
            'incompleteClinicalNotes' => $incompleteClinicalNotes,
            'pendingTreatmentPlans' => $pendingTreatmentPlans,
            'followUpCases' => $followUpCases,
            'patientOptions' => $patientOptions,
            'counters' => [
                'waiting' => $waitingTickets->count(),
                'called' => $calledTickets->count(),
                'inConsultation' => $currentTicket ? 1 : 0,
                'totalAppointments' => $appointments->count(),
                'completed' => $completedTickets->count(),
                'incompleteNotes' => $incompleteClinicalNotes->count(),
                'pendingPlans' => $pendingPlansCount,
                'followUpsDue' => $followUpsDueCount,
            ],
            'currentDate' => $today,
        ];
    }
}
