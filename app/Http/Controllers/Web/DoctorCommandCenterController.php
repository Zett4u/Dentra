<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class DoctorCommandCenterController extends Controller
{
    /**
     * Render Doctor Command Center (DCC) Inertia Page.
     */
    public function index(Request $request): Response|JsonResponse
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

        // Enforce plan entitlement gating: DCC requires clinical EMR
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if ($effectiveAccess->getPlanCode() === 'clinic-starter' || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('emr', $entitlements, true))) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Doctor Command Center and clinical EMR require a Pro subscription.');
        }

        // Enforce DCC authorization: user must be verified dentist OR hold authorized clinical capabilities
        $actorRole = $tenantContext->getRole() ?: $user->role;
        $capabilityResolver = app(CapabilityResolver::class);
        $canAccessDcc = ($actorRole === 'doctor' && $user->isVerifiedDentist($tenantId))
            || $capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)
            || $capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext);

        if (! $canAccessDcc) {
            abort(403, 'UNAUTHORIZED_DCC_ACCESS: Doctor Command Center is restricted to licensed dentists and authorized clinicians.');
        }

        // If user is a dentist, use their user ID.
        // If user is staff/admin viewing DCC on behalf of a dentist, respect ?dentist_id parameter.
        $targetDentistUserId = (int) ($request->input('dentist_id') ?: $user->id);

        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $targetDentistUserId)
            ->first();

        // If no profile found for user (e.g. receptionist navigating to DCC without specifying dentist),
        // pick first verified branch dentist
        if (! $profile) {
            $firstDentist = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
                ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
                ->where('branch_memberships.branch_id', $branchId)
                ->where('branch_memberships.status', 'active')
                ->where('dentist_profiles.tenant_id', $tenantId)
                ->where('dentist_profiles.verification_status', 'verified')
                ->select(['users.id'])
                ->first();

            if ($firstDentist) {
                $targetDentistUserId = (int) $firstDentist->id;
                $profile = DentistProfile::where('tenant_id', $tenantId)
                    ->where('user_id', $targetDentistUserId)
                    ->first();
            }
        }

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

        $actorRole = $tenantContext->getRole() ?: $user->role;
        $capabilityResolver = app(CapabilityResolver::class);
        $canAccessDcc = ($actorRole === 'doctor' && $user->isVerifiedDentist($tenantId))
            || $capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)
            || $capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext);

        if (! $canAccessDcc) {
            abort(403, 'UNAUTHORIZED_DCC_ACCESS: Doctor Command Center is restricted to licensed dentists and authorized clinicians.');
        }

        $targetDentistUserId = (int) ($request->input('dentist_id') ?: $user->id);

        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $targetDentistUserId)
            ->first();

        $summary = $this->buildSummary($tenantId, $branchId, $targetDentistUserId, $profile);

        return response()->json(array_merge(['success' => true], $summary));
    }

    private function buildSummary(int $tenantId, int $branchId, int $dentistUserId, ?DentistProfile $profile): array
    {
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->toDateString();
        $dentistUser = User::find($dentistUserId);
        $dentistName = $dentistUser ? (string) preg_replace('/^(Dr\.\s*)+/i', 'Dr. ', trim("Dr. {$dentistUser->first_name} {$dentistUser->last_name}")) : 'Unknown Doctor';

        // 1. Doctor's queue tickets for today
        $doctorTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('dentist_user_id', $dentistUserId)
            ->whereDate('queue_date', $today)
            ->with(['patient', 'appointment'])
            ->orderBy('queue_number', 'asc')
            ->get();

        $currentTicket = $doctorTickets->where('status', 'current')->first();
        if ($currentTicket && ! $currentTicket->visit_id) {
            $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
            $openVisit = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $currentTicket->patient_id)
                ->whereIn('status', ['open', 'checked_in', 'in_progress'])
                ->latest('id')
                ->first();

            if (! $openVisit && ! $effectiveAccess->isReadOnly()) {
                $resolvedDocId = $dentistUserId ?: $currentTicket->dentist_user_id;
                $openVisit = PatientVisit::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'patient_id' => $currentTicket->patient_id,
                    'doctor_id' => $resolvedDocId,
                    'treating_doctor_id' => $resolvedDocId,
                    'appointment_id' => $currentTicket->appointment_id,
                    'queue_ticket_id' => $currentTicket->id,
                    'status' => 'open',
                    'visit_type' => $currentTicket->is_walk_in ? 'walk_in' : 'consultation',
                    'started_at' => now(),
                    'chief_complaint' => $currentTicket->notes,
                ]);
            }

            if ($openVisit) {
                $currentTicket->visit_id = $openVisit->id;
                if (! $effectiveAccess->isReadOnly()) {
                    $currentTicket->save();
                }
            }
        }
        $waitingTickets = $doctorTickets->where('status', 'waiting')->values();
        $completedTickets = $doctorTickets->where('status', 'done')->values();

        // 2. Unassigned walk-ins available for claim
        $availableWalkIns = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereNull('dentist_user_id')
            ->whereDate('queue_date', $today)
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
                    'patient_phone' => $ticket->patient?->phone_number,
                    'check_in_time' => $ticket->check_in_time ? $ticket->check_in_time->format('h:i A') : null,
                    'notes' => $ticket->notes,
                ];
            });

        // 3. Doctor's appointments today
        $appointments = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('dentist_user_id', $dentistUserId)
            ->whereDate('appointment_day', $today)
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
                    'patient_phone' => $appt->patient?->phone_number,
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
                'patient_phone' => $ticket->patient?->phone_number,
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

        return [
            'doctor' => [
                'id' => $dentistUserId,
                'name' => $dentistName,
                'specialization' => $profile?->specialization ?? 'General Dentistry',
                'queue_status' => $profile?->queue_status ?? 'available',
            ],
            'currentPatient' => $formatTicket($currentTicket),
            'waitingQueue' => $waitingTickets->map($formatTicket)->values(),
            'completedQueue' => $completedTickets->map($formatTicket)->values(),
            'availableWalkIns' => $availableWalkIns,
            'appointments' => $appointments,
            'patientOptions' => $patientOptions,
            'counters' => [
                'waiting' => $waitingTickets->count(),
                'inConsultation' => $currentTicket ? 1 : 0,
                'totalAppointments' => $appointments->count(),
                'completed' => $completedTickets->count(),
            ],
            'currentDate' => $today,
        ];
    }
}
