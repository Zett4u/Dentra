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

        if ($actorRole === 'doctor') {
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

        $canAccessDcc = $capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)
            || $capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext);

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
            ->orderBy('queue_number', 'asc')
            ->get();

        $currentTicket = $doctorTickets->where('status', 'current')->first();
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
                    ->whereIn('status', ['open', 'checked_in', 'in_progress'])
                    ->where(function ($q) use ($lockedTicket) {
                        $q->where('queue_ticket_id', $lockedTicket->id);
                        if ($lockedTicket->appointment_id) {
                            $q->orWhere('appointment_id', $lockedTicket->appointment_id);
                        }
                        $q->orWhereNull('queue_ticket_id');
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
                        'doctor_id' => $resolvedDocId,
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
        $waitingTickets = $doctorTickets->whereIn('status', ['waiting', 'pending'])->values();
        $completedTickets = $doctorTickets->where('status', 'done')->values();

        // 2. Unassigned walk-ins available for claim
        $availableWalkIns = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereNull('dentist_user_id')
            ->where('queue_date', $today)
            ->whereIn('status', ['pending', 'waiting'])
            ->with('patient')
            ->orderBy('queue_number', 'asc')
            ->get()
            ->map(function (QueueTicket $ticket) {
                return [
                    'id' => (int) $ticket->id,
                    'queue_code' => $ticket->queue_code,
                    'patient_id' => (int) $ticket->patient_id,
                    'patient_name' => $ticket->patient ? trim("{$ticket->patient->first_name} {$ticket->patient->last_name}") : 'Walk-in Patient',
                    'patient_phone' => $ticket->patient?->phone,
                    'check_in_time' => $ticket->check_in_time ? $ticket->check_in_time->format('h:i A') : null,
                    'notes' => $ticket->notes,
                ];
            });

        // 3. Doctor's appointments today
        $appointments = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('dentist_user_id', $dentistUserId)
            ->where('appointment_day', $today)
            ->with(['patient', 'queueTickets'])
            ->orderBy('scheduled_start_at', 'asc')
            ->get()
            ->map(function (Appointment $appt) {
                $activeTicket = $appt->queueTickets
                    ->whereIn('status', ['waiting', 'current', 'pending', 'done'])
                    ->first();

                $timeStr = $appt->scheduling_type === 'open_time'
                    ? 'Open Time (Anytime)'
                    : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A').' - '.($appt->scheduled_end_at ? $appt->scheduled_end_at->format('h:i A') : '') : 'Flexible');

                return [
                    'id' => (int) $appt->id,
                    'time' => $timeStr,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $appt->patient ? trim("{$appt->patient->first_name} {$appt->patient->last_name}") : 'Patient',
                    'patient_phone' => $appt->patient?->phone,
                    'chart_number' => $appt->patient?->chart_number,
                    'status' => $appt->status,
                    'scheduling_type' => $appt->scheduling_type,
                    'queue_code' => $activeTicket?->queue_code ?? '-',
                    'queue_status' => $activeTicket?->status ?? null,
                    'queue_id' => $activeTicket?->id ?? null,
                    'visit_id' => $activeTicket?->visit_id ? (int) $activeTicket->visit_id : null,
                ];
            });

        $formatTicket = function (?QueueTicket $ticket) {
            if (! $ticket) {
                return null;
            }

            return [
                'id' => (int) $ticket->id,
                'queue_code' => $ticket->queue_code,
                'queue_number' => (int) $ticket->queue_number,
                'status' => $ticket->status,
                'queue_type' => $ticket->queue_type,
                'patient_id' => (int) $ticket->patient_id,
                'patient_name' => $ticket->patient ? trim("{$ticket->patient->first_name} {$ticket->patient->last_name}") : 'Patient',
                'patient_phone' => $ticket->patient?->phone,
                'chart_number' => $ticket->patient?->chart_number,
                'check_in_time' => $ticket->check_in_time ? $ticket->check_in_time->format('h:i A') : null,
                'started_at' => $ticket->started_at ? $ticket->started_at->format('h:i A') : null,
                'completed_time' => $ticket->completed_time ? $ticket->completed_time->format('h:i A') : null,
                'appointment_id' => $ticket->appointment_id ? (int) $ticket->appointment_id : null,
                'visit_id' => $ticket->visit_id ? (int) $ticket->visit_id : null,
                'is_walk_in' => (bool) $ticket->is_walk_in,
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

        // 4. Incomplete Clinical Notes / Open Encounters for this practitioner in active branch
        $incompleteClinicalNotes = PatientVisit::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where(function ($q) use ($dentistUserId) {
                $q->where('treating_doctor_id', $dentistUserId)
                    ->orWhere('doctor_id', $dentistUserId);
            })
            ->where('status', '!=', 'cancelled')
            ->where(function ($q) {
                $q->whereIn('status', ['open', 'checked_in', 'in_progress'])
                    ->orWhereHas('clinicalNote', function ($cn) {
                        $cn->where('is_locked', false);
                    });
            })
            ->with(['patient', 'clinicalNote'])
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->limit(15)
            ->get()
            ->map(function (PatientVisit $visit) {
                return [
                    'visit_id' => (int) $visit->id,
                    'patient_id' => (int) $visit->patient_id,
                    'patient_name' => $visit->patient ? trim("{$visit->patient->first_name} {$visit->patient->last_name}") : 'Patient',
                    'chart_number' => $visit->patient?->chart_number,
                    'visit_status' => $visit->status,
                    'chief_complaint' => $visit->chief_complaint,
                    'started_at' => $visit->started_at?->format('M j, g:i A'),
                    'has_note' => $visit->clinicalNote !== null,
                    'is_locked' => (bool) ($visit->clinicalNote?->is_locked ?? false),
                ];
            })
            ->values();

        // 5. Pending Treatment Plans (planned ledger rows + proposed odontogram items without linked ledger row)
        $plannedLedgerRows = VisitTreatmentLedger::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('is_deleted', false)
            ->where('status', 'planned')
            ->where(function ($q) use ($dentistUserId) {
                $q->where('doctor_id', $dentistUserId)
                    ->orWhereHas('visit', function ($vq) use ($dentistUserId) {
                        $vq->where('treating_doctor_id', $dentistUserId);
                    });
            })
            ->with('patient')
            ->orderByDesc('ledger_date')
            ->orderByDesc('id')
            ->limit(15)
            ->get()
            ->map(function (VisitTreatmentLedger $row) {
                return [
                    'id' => 'ledger-'.$row->id,
                    'source_type' => 'ledger',
                    'visit_id' => $row->visit_id ? (int) $row->visit_id : null,
                    'patient_id' => (int) $row->patient_id,
                    'patient_name' => $row->patient ? trim("{$row->patient->first_name} {$row->patient->last_name}") : 'Patient',
                    'chart_number' => $row->patient?->chart_number,
                    'tooth_number' => $row->tooth_number,
                    'finding' => $row->finding,
                    'fee' => round((float) $row->fee, 2),
                    'ledger_date' => $row->ledger_date?->format('Y-m-d'),
                ];
            });

        $proposedToothRows = PatientToothRecord::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('is_active', true)
            ->where('treatment_status', 'proposed')
            ->whereNull('linked_ledger_id')
            ->where(function ($q) use ($dentistUserId) {
                $q->where('recorded_by_user_id', $dentistUserId)
                    ->orWhereHas('visit', function ($vq) use ($dentistUserId) {
                        $vq->where('treating_doctor_id', $dentistUserId);
                    });
            })
            ->with('patient')
            ->orderByDesc('recorded_at')
            ->orderByDesc('id')
            ->limit(15)
            ->get()
            ->map(function (PatientToothRecord $rec) {
                return [
                    'id' => 'tooth-'.$rec->id,
                    'source_type' => 'odontogram',
                    'visit_id' => $rec->visit_id ? (int) $rec->visit_id : null,
                    'patient_id' => (int) $rec->patient_id,
                    'patient_name' => $rec->patient ? trim("{$rec->patient->first_name} {$rec->patient->last_name}") : 'Patient',
                    'chart_number' => $rec->patient?->chart_number,
                    'tooth_number' => (string) $rec->tooth_number,
                    'finding' => $rec->procedure_name ?: ucfirst(str_replace('_', ' ', (string) $rec->condition)),
                    'fee' => 0.0,
                    'ledger_date' => $rec->recorded_at?->format('Y-m-d'),
                ];
            });

        $pendingTreatmentPlans = $plannedLedgerRows->concat($proposedToothRows)->take(15)->values();

        // 6. Follow-Up Cases assigned to this doctor (or unassigned in active branch)
        $followUpCases = ClinicalFollowUp::where('tenant_id', $tenantId)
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
            })
            ->with('patient')
            ->orderBy('recommended_due_date', 'asc')
            ->orderBy('id', 'asc')
            ->limit(15)
            ->get()
            ->map(function (ClinicalFollowUp $followUp) {
                return [
                    'id' => (int) $followUp->id,
                    'patient_id' => (int) $followUp->patient_id,
                    'patient_name' => $followUp->patient ? trim("{$followUp->patient->first_name} {$followUp->patient->last_name}") : 'Patient',
                    'chart_number' => $followUp->patient?->chart_number,
                    'source_visit_id' => $followUp->source_visit_id ? (int) $followUp->source_visit_id : null,
                    'recommended_due_date' => $followUp->recommended_due_date?->format('Y-m-d'),
                    'followup_type' => $followUp->followup_type,
                    'interval_label' => $followUp->interval_label,
                    'status' => $followUp->status,
                    'notes' => $followUp->notes,
                ];
            })
            ->values();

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
                'inConsultation' => $currentTicket ? 1 : 0,
                'totalAppointments' => $appointments->count(),
                'completed' => $completedTickets->count(),
                'incompleteNotes' => $incompleteClinicalNotes->count(),
                'pendingPlans' => $pendingTreatmentPlans->count(),
                'followUpsDue' => $followUpCases->count(),
            ],
            'currentDate' => $today,
        ];
    }
}
