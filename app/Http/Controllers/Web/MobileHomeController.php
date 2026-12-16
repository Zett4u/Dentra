<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use App\Models\WorkforceInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class MobileHomeController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Mobile Home Command Center (Tab 1 — /app/home).
     *
     * Serves a role-partitioned, real-DB-backed operational summary with:
     * - Zero synthetic metrics
     * - Zero cross-role PHI leakage
     * - Zero static 100-patient eager loads (QC-DB-01)
     * - Sargable date indexes (where('appointment_day', $today), where('queue_date', $today))
     */
    public function index(Request $request): Response|RedirectResponse
    {
        $user = $request->user();
        if (! $user) {
            return redirect()->route('login');
        }

        // Platform Super Admin Isolation (zero PHI, dedicated platform console)
        if ((bool) ($user->is_platform_operator ?? false) || (string) ($user->role ?? '') === 'system') {
            return redirect()->route('app.platform.index');
        }

        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = $branchContext ? (int) $branchContext->getBranchId() : 0;
        $membership = $this->resolveActiveTenantMembership($request, $user, $tenantId);
        $role = $membership?->role ?? $tenantContext->getRole();
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $capabilities = $this->resolveRequestCapabilities($request, $user, $tenantContext, $branchContext);
        $can = static fn (string $cap): bool => ! empty($capabilities[$cap]);

        $branch = $branchContext?->getBranch() ?: Branch::where('tenant_id', $tenantId)->find($branchId);
        $branchTz = $branch?->getTimezone() ?? ($tenantContext->getTimezone() ?: 'Asia/Manila');
        $timezone = $branchTz;

        $nowLocal = CarbonImmutable::now($branchTz);
        $today = $nowLocal->toDateString();
        $todayStartUtc = $nowLocal->startOfDay()->utc();
        $todayEndUtc = $nowLocal->endOfDay()->utc();
        $monthStartUtc = $nowLocal->startOfMonth()->utc();

        $isDentalAssistant = ($role === 'staff' && ($membership?->staff_category ?? '') === 'dental_assistant');
        $isAdmin = $tenantContext->isAdmin() || in_array($role, ['org_owner', 'admin', 'branch_admin'], true);
        $isVerifiedDoctor = ($role === 'doctor' || $isAdmin) && $user->isVerifiedDentist($tenantId);
        $displayRole = $isDentalAssistant ? 'dental_assistant' : $role;

        // Determine role-aware primary workspace destination
        if ($role === 'doctor' && ! $isAdmin) {
            $workspaceRoute = route('app.dcc.index');
            $workspaceLabel = 'Doctor Command Center';
        } elseif ($isAdmin) {
            if ($isVerifiedDoctor) {
                // DEC-09: Verified Doctor dual-hat administrative owner
                $workspaceRoute = route('app.dcc.index');
                $workspaceLabel = 'Doctor Command Center';
            } else {
                $workspaceRoute = route('app.foundation');
                $workspaceLabel = 'Admin Command Center';
            }
        } else {
            // Staff / Dental Assistant
            $hasQueue = $effectiveAccess->hasFeature('queue') || $effectiveAccess->hasFeature('emr');
            if ($hasQueue) {
                $workspaceRoute = route('app.staff.dashboard');
                $workspaceLabel = 'Reception & Queue';
            } else {
                $workspaceRoute = route('app.calendar.index');
                $workspaceLabel = 'Appointments Calendar';
            }
        }

        $greetingContext = [
            'dateLabel' => $nowLocal->isoFormat('dddd, MMMM D, YYYY'),
            'isoDate' => $today,
            'timezone' => $branchTz,
            'role' => $displayRole,
            'branchName' => $branchContext?->getBranchName() ?? ($branch?->name ?? 'Main Branch'),
            'tenantName' => $tenantContext->getTenantName(),
            'workspaceRoute' => $workspaceRoute,
            'workspaceLabel' => $workspaceLabel,
        ];

        // ---------------------------------------------------------------------
        // Role-Partitioned Summary Metrics & Cards
        // ---------------------------------------------------------------------
        $summaryCards = [];
        $metrics = [];
        $pendingConfirmCount = 0;
        $myQueueCount = 0;
        $waitingQueueCount = 0;

        if ($role === 'doctor' && ! $isAdmin) {
            // 1. Doctor Scope: Own appointments, own active queue, open visits, pending confirmations
            $myApptsCount = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->where('dentist_user_id', $user->id)
                ->whereNotIn('status', ['cancelled', 'no_show'])
                ->count();

            $myQueueCount = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->where('dentist_user_id', $user->id)
                ->whereIn('status', ['waiting', 'current'])
                ->count();

            $openVisitsCount = PatientVisit::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where(function ($q) use ($user) {
                    $q->where('treating_doctor_id', $user->id)
                        ->orWhere('doctor_id', $user->id);
                })
                ->whereIn('status', ['open', 'checked_in', 'in_progress'])
                ->count();

            $pendingConfirmCount = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', '>=', $today)
                ->where('dentist_user_id', $user->id)
                ->whereIn('status', ['pending_confirmation', 'needs_reschedule'])
                ->count();

            $metrics = [
                'todayAppointments' => $myApptsCount,
                'myQueue' => $myQueueCount,
                'openVisits' => $openVisitsCount,
                'pendingConfirmations' => $pendingConfirmCount,
            ];

            $summaryCards = [
                [
                    'id' => 'my_appointments',
                    'label' => "Today's Appointments",
                    'value' => $myApptsCount,
                    'icon' => 'bi-calendar-check',
                    'color' => 'blue',
                    'route' => route('app.calendar.index'),
                ],
                [
                    'id' => 'my_queue',
                    'label' => 'Active Queue',
                    'value' => $myQueueCount,
                    'icon' => 'bi-people',
                    'color' => 'teal',
                    'route' => route('app.dcc.index'),
                ],
                [
                    'id' => 'open_encounters',
                    'label' => 'Open Encounters',
                    'value' => $openVisitsCount,
                    'icon' => 'bi-journal-medical',
                    'color' => 'amber',
                    'route' => route('app.dcc.index'),
                ],
                [
                    'id' => 'pending_confirmations',
                    'label' => 'Pending Confirmations',
                    'value' => $pendingConfirmCount,
                    'icon' => 'bi-clock-history',
                    'color' => 'indigo',
                    'route' => route('app.follow-ups.index'),
                ],
            ];
        } elseif ($role === 'staff' || $isDentalAssistant) {
            // 2. Staff / Dental Assistant Scope: Branch appointments, branch waiting queue, walk-ins, pending confirmations
            $branchApptsCount = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->whereNotIn('status', ['cancelled', 'no_show'])
                ->count();

            $waitingQueueCount = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->where('status', 'waiting')
                ->count();

            $todayWalkInsCount = WalkInIntake::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('arrival_day', $today)
                ->count();

            $canViewAppointments = $can('appointments.view') || $can('reminders.view');

            $pendingConfirmCount = $canViewAppointments
                ? Appointment::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('appointment_day', '>=', $today)
                    ->whereIn('status', ['pending_confirmation', 'needs_reschedule'])
                    ->count()
                : 0;

            $metrics = [
                'todayAppointments' => $branchApptsCount,
                'waitingQueue' => $waitingQueueCount,
                'todayWalkIns' => $todayWalkInsCount,
                'pendingConfirmations' => $pendingConfirmCount,
            ];

            $summaryCards = [
                [
                    'id' => 'branch_appointments',
                    'label' => "Today's Appointments",
                    'value' => $branchApptsCount,
                    'icon' => 'bi-calendar-check',
                    'color' => 'blue',
                    'route' => route('app.calendar.index'),
                ],
                [
                    'id' => 'waiting_queue',
                    'label' => 'Waiting in Queue',
                    'value' => $waitingQueueCount,
                    'icon' => 'bi-people',
                    'color' => 'teal',
                    'route' => route('app.staff.dashboard'),
                ],
                [
                    'id' => 'today_walkins',
                    'label' => "Today's Walk-Ins",
                    'value' => $todayWalkInsCount,
                    'icon' => 'bi-person-walking',
                    'color' => 'indigo',
                    'route' => route('app.staff.dashboard'),
                ],
                [
                    'id' => 'pending_confirmations',
                    'label' => 'Pending Confirmations',
                    'value' => $pendingConfirmCount,
                    'icon' => 'bi-clock-history',
                    'color' => 'amber',
                    'route' => route('app.follow-ups.index'),
                ],
            ];
        } else {
            // 3. Org Owner / Admin Scope: Branch appointments, branch waiting queue, completed visits, pending confirmations, collections
            $branchApptsCount = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->whereNotIn('status', ['cancelled', 'no_show'])
                ->count();

            $waitingQueueCount = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->where('status', 'waiting')
                ->count();

            $completedVisitsCount = PatientVisit::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('status', 'completed')
                ->whereBetween('completed_at', [$todayStartUtc, $todayEndUtc])
                ->count();

            $pendingConfirmCount = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', '>=', $today)
                ->whereIn('status', ['pending_confirmation', 'needs_reschedule'])
                ->count();

            $canViewBilling = ($effectiveAccess->hasFeature('clinic_billing') || $effectiveAccess->hasFeature('billing'))
                && $can('billing.view');

            $todayCollected = 0.0;
            if ($canViewBilling) {
                $todayCollected = round((float) PaymentTransaction::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('action', 'payment')
                    ->whereBetween('recorded_at', [$todayStartUtc, $todayEndUtc])
                    ->whereHas('invoice', fn ($q) => $q->where('invoice_status', '!=', 'void'))
                    ->sum('amount'), 2);
            }

            $metrics = [
                'todayAppointments' => $branchApptsCount,
                'waitingQueue' => $waitingQueueCount,
                'completedVisits' => $completedVisitsCount,
                'pendingConfirmations' => $pendingConfirmCount,
                'todayCollected' => $todayCollected,
            ];

            $summaryCards = [
                [
                    'id' => 'branch_appointments',
                    'label' => "Today's Appointments",
                    'value' => $branchApptsCount,
                    'icon' => 'bi-calendar-check',
                    'color' => 'blue',
                    'route' => route('app.calendar.index'),
                ],
                [
                    'id' => 'waiting_queue',
                    'label' => 'Waiting in Queue',
                    'value' => $waitingQueueCount,
                    'icon' => 'bi-people',
                    'color' => 'teal',
                    'route' => route('app.staff.dashboard'),
                ],
                [
                    'id' => 'completed_visits',
                    'label' => 'Completed Visits',
                    'value' => $completedVisitsCount,
                    'icon' => 'bi-check2-circle',
                    'color' => 'emerald',
                    'route' => route('app.foundation'),
                ],
                [
                    'id' => 'pending_confirmations',
                    'label' => 'Pending Confirmations',
                    'value' => $pendingConfirmCount,
                    'icon' => 'bi-clock-history',
                    'color' => 'amber',
                    'route' => route('app.follow-ups.index'),
                ],
            ];

            if ($canViewBilling) {
                $summaryCards[] = [
                    'id' => 'today_collected',
                    'label' => "Today's Collections",
                    'value' => $todayCollected,
                    'formattedValue' => '₱'.number_format($todayCollected, 2),
                    'unit' => '₱',
                    'icon' => 'bi-cash-coin',
                    'color' => 'teal',
                    'route' => route('app.billing.index'),
                ];
            }
        }

        // ---------------------------------------------------------------------
        // Upcoming Appointments (Max 5, zero clinical notes, zero PHI diagnosis)
        // ---------------------------------------------------------------------
        $canViewAppointments = $can('appointments.view');
        $upcomingAppointments = [];

        if ($canViewAppointments) {
            $apptQuery = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->whereNotIn('status', ['cancelled', 'no_show']);

            if ($role === 'doctor' && ! $isAdmin) {
                $apptQuery->where('dentist_user_id', $user->id);
            }

            $rawAppts = $apptQuery
                ->with([
                    'patient:id,tenant_id,chart_number,first_name,middle_name,last_name,suffix',
                    'dentist:id,first_name,last_name',
                ])
                ->orderBy('scheduled_start_at', 'asc')
                ->limit(5)
                ->get();

            // If no more appointments today, query immediate future appointments
            if ($rawAppts->isEmpty()) {
                $futureQuery = Appointment::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('appointment_day', '>', $today)
                    ->whereNotIn('status', ['cancelled', 'no_show']);

                if ($role === 'doctor' && ! $isAdmin) {
                    $futureQuery->where('dentist_user_id', $user->id);
                }

                $rawAppts = $futureQuery
                    ->with([
                        'patient:id,tenant_id,chart_number,first_name,middle_name,last_name,suffix',
                        'dentist:id,first_name,last_name',
                    ])
                    ->orderBy('appointment_day', 'asc')
                    ->orderBy('scheduled_start_at', 'asc')
                    ->limit(5)
                    ->get();
            }

            $upcomingAppointments = $rawAppts->map(function (Appointment $appt) use ($timezone) {
                $timeLabel = $appt->scheduling_type === 'open_time'
                    ? 'Open Time'
                    : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Flexible');

                return [
                    'id' => (int) $appt->id,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $appt->patient ? $appt->patient->full_name : 'Patient',
                    'scheduled_start_at' => \App\Support\ClinicTimezone::wallClockToIso8601($appt->scheduled_start_at, $timezone),
                    'time_label' => $timeLabel,
                    'status' => (string) $appt->status,
                    'dentist_name' => $appt->dentist ? User::formatDoctorName($appt->dentist, 'Unassigned') : 'Unassigned',
                    'scheduling_type' => (string) $appt->scheduling_type,
                ];
            })->values()->all();
        }

        // ---------------------------------------------------------------------
        // Actionable Real Reminders
        // ---------------------------------------------------------------------
        $reminders = [];

        // 1. Unconfirmed appointments reminder
        if ($pendingConfirmCount > 0 && ($canViewAppointments || $can('reminders.view'))) {
            $reminders[] = [
                'id' => 'unconfirmed_appointments',
                'title' => "{$pendingConfirmCount} Pending Confirmation".($pendingConfirmCount > 1 ? 's' : ''),
                'description' => 'Appointments awaiting patient response or rescheduling.',
                'count' => $pendingConfirmCount,
                'severity' => 'warning',
                'actionLabel' => 'Follow-Up Center',
                'actionRoute' => route('app.follow-ups.index'),
            ];
        }

        // 2. Queue waiting reminder
        $activeWaitingCount = ($role === 'doctor' && ! $isAdmin)
            ? ($myQueueCount ?? 0)
            : ($waitingQueueCount ?? 0);

        if ($activeWaitingCount > 0 && ($effectiveAccess->hasFeature('queue') || $effectiveAccess->hasFeature('emr'))) {
            $reminders[] = [
                'id' => 'queue_waiting',
                'title' => "{$activeWaitingCount} Patient".($activeWaitingCount > 1 ? 's' : '').' Waiting in Queue',
                'description' => 'Patients currently checked in and waiting in the operatory or reception lobby.',
                'count' => $activeWaitingCount,
                'severity' => 'urgent',
                'actionLabel' => ($role === 'doctor' && ! $isAdmin) ? 'Open DCC' : 'Open Queue',
                'actionRoute' => ($role === 'doctor' && ! $isAdmin) ? route('app.dcc.index') : route('app.staff.dashboard'),
            ];
        }

        // 3. Pending workforce invitations (admin/owner only)
        if ($isAdmin && $can('users.manage')) {
            $pendingInvitesCount = WorkforceInvitation::where('tenant_id', $tenantId)
                ->whereNull('accepted_at')
                ->whereNull('revoked_at')
                ->where('expires_at', '>', now())
                ->count();

            if ($pendingInvitesCount > 0) {
                $reminders[] = [
                    'id' => 'pending_invitations',
                    'title' => "{$pendingInvitesCount} Pending Workforce Invitation".($pendingInvitesCount > 1 ? 's' : ''),
                    'description' => 'Staff and clinician invitations awaiting candidate acceptance.',
                    'count' => $pendingInvitesCount,
                    'severity' => 'info',
                    'actionLabel' => 'Manage Team',
                    'actionRoute' => route('app.admin.invitations'),
                ];
            }
        }

        // 4. Doctor unverified credentials notice
        if ($role === 'doctor' && ! $isVerifiedDoctor) {
            $reminders[] = [
                'id' => 'unverified_credentials',
                'title' => 'Professional Verification Pending',
                'description' => 'Your PRC dental credentials are awaiting administrator review before clinical charting.',
                'count' => 1,
                'severity' => 'warning',
                'actionLabel' => 'View Status',
                'actionRoute' => route('app.home'),
            ];
        }

        // ---------------------------------------------------------------------
        // Safe Recent Activity (Max 5, non-PHI labels only)
        // ---------------------------------------------------------------------
        $recentTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', $today)
            ->when($role === 'doctor' && ! $isAdmin, fn ($q) => $q->where('dentist_user_id', $user->id))
            ->orderByDesc('updated_at')
            ->limit(5)
            ->get();

        $recentActivity = $recentTickets->map(function (QueueTicket $ticket) use ($timezone) {
            $label = match ($ticket->status) {
                'current' => 'Called to Chair',
                'done' => 'Visit Completed',
                'waiting' => 'Checked In',
                'cancelled' => 'Queue Cancelled',
                default => 'Queue Ticket Active',
            };

            $badgeVariant = match ($ticket->status) {
                'done' => 'success',
                'current' => 'primary',
                'waiting' => 'warning',
                'cancelled' => 'neutral',
                default => 'info',
            };

            $timeObj = $ticket->completed_time ?? $ticket->started_at ?? $ticket->check_in_time ?? $ticket->updated_at;
            $timeLabel = \App\Support\ClinicTimezone::formatInstant($timeObj, 'h:i A', $timezone) ?? 'Today';

            return [
                'id' => 'qt-'.$ticket->id,
                'label' => $label,
                'detail' => 'Queue Ticket #'.($ticket->queue_code ?: $ticket->queue_number),
                'time' => $timeLabel,
                'timestamp' => \App\Support\ClinicTimezone::toIso8601($ticket->updated_at, $timezone) ?? \App\Support\ClinicTimezone::now($timezone)->toIso8601String(),
                'statusBadge' => $badgeVariant,
            ];
        })->values()->all();

        if (empty($recentActivity)) {
            $recentHistories = AppointmentStatusHistory::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->orderByDesc('created_at')
                ->limit(5)
                ->get();

            $recentActivity = $recentHistories->map(function (AppointmentStatusHistory $ash) use ($timezone) {
                $label = match (true) {
                    $ash->reason_code === 'patient_rescheduled' => 'Patient Reschedule Requested',
                    $ash->to_status === 'confirmed' => 'Appointment Confirmed',
                    $ash->to_status === 'checked_in' => 'Patient Checked In',
                    $ash->to_status === 'completed' => 'Appointment Completed',
                    $ash->to_status === 'cancelled' => 'Appointment Cancelled',
                    $ash->to_status === 'no_show' => 'Marked No-Show',
                    $ash->to_status === 'needs_reschedule' => 'Needs Reschedule',
                    default => 'Appointment Updated',
                };

                $badgeVariant = match ($ash->to_status) {
                    'confirmed', 'completed' => 'success',
                    'checked_in' => 'primary',
                    'needs_reschedule' => 'warning',
                    default => 'neutral',
                };

                return [
                    'id' => 'ash-'.$ash->id,
                    'label' => $label,
                    'detail' => 'Appointment #'.$ash->appointment_id,
                    'time' => \App\Support\ClinicTimezone::formatInstant($ash->created_at, 'h:i A', $timezone) ?? 'Recent',
                    'timestamp' => \App\Support\ClinicTimezone::toIso8601($ash->created_at, $timezone) ?? \App\Support\ClinicTimezone::now($timezone)->toIso8601String(),
                    'statusBadge' => $badgeVariant,
                ];
            })->values()->all();
        }

        // ---------------------------------------------------------------------
        // Role-Specific Native Experiences (Doctor, Receptionist, Admin)
        // ---------------------------------------------------------------------
        $doctorExperience = null;
        if ($role === 'doctor' || ($isAdmin && $isVerifiedDoctor)) {
            $branchStartOfTodayUtc = CarbonImmutable::parse("{$today} 00:00:00", $timezone)->utc();
            $activeVisits = PatientVisit::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereIn('status', ['open', 'checked_in', 'in_progress'])
                ->where(function ($q) use ($today, $branchStartOfTodayUtc) {
                    $q->where('started_at', '>=', $branchStartOfTodayUtc)
                        ->orWhereHas('queueTicket', fn ($qt) => $qt->withoutGlobalScopes()->where('queue_date', '>=', $today)->whereIn('status', ['current', 'seated']));
                })
                ->where(function ($q) use ($user) {
                    $q->where('treating_doctor_id', $user->id)
                        ->orWhere('doctor_id', $user->id);
                })
                ->with(['patient:id,tenant_id,chart_number,first_name,middle_name,last_name,suffix,gender,dob,medical_alerts_ciphertext'])
                ->orderByDesc('started_at')
                ->limit(5)
                ->get();

            $activeEncounters = $activeVisits->map(function (PatientVisit $v) {
                return [
                    'id' => (int) $v->id,
                    'patient_id' => (int) $v->patient_id,
                    'patient_name' => $v->patient ? $v->patient->full_name : 'Patient',
                    'chart_number' => (string) ($v->patient?->chart_number ?? ''),
                    'status' => (string) $v->status,
                    'visit_type' => (string) ($v->visit_type ?: 'General Consultation'),
                    'chief_complaint' => (string) ($v->chief_complaint ?: 'Routine dental exam & assessment'),
                    'started_at' => $v->started_at ? $v->started_at->toIso8601String() : null,
                    'has_medical_alerts' => ! empty($v->patient?->medical_alerts_ciphertext),
                    'workspace_url' => route('app.dcc.index'),
                ];
            })->values()->all();

            $todayDocAppts = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->where('dentist_user_id', $user->id)
                ->whereNotIn('status', ['cancelled', 'no_show'])
                ->with(['patient:id,tenant_id,chart_number,first_name,middle_name,last_name,suffix,medical_alerts_ciphertext'])
                ->orderBy('scheduled_start_at')
                ->limit(10)
                ->get();

            $doctorAppointments = $todayDocAppts->map(function (Appointment $appt) {
                $timeLabel = $appt->scheduling_type === 'open_time'
                    ? 'Open Time'
                    : ($appt->scheduled_start_at ? $appt->scheduled_start_at->format('h:i A') : 'Flexible');

                return [
                    'id' => (int) $appt->id,
                    'patient_id' => (int) $appt->patient_id,
                    'patient_name' => $appt->patient ? $appt->patient->full_name : 'Patient',
                    'chart_number' => (string) ($appt->patient?->chart_number ?? ''),
                    'status' => (string) $appt->status,
                    'time_label' => $timeLabel,
                    'scheduling_type' => (string) $appt->scheduling_type,
                    'has_medical_alerts' => ! empty($appt->patient?->medical_alerts_ciphertext),
                    'workspace_url' => route('app.dcc.index'),
                ];
            })->values()->all();

            $docFollowUps = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('responsible_user_id', $user->id)
                ->whereNotIn('status', ['completed', 'cancelled'])
                ->with('patient:id,tenant_id,chart_number,first_name,last_name')
                ->orderBy('recommended_due_date')
                ->limit(5)
                ->get()
                ->map(function (ClinicalFollowUp $cfu) {
                    return [
                        'id' => (int) $cfu->id,
                        'patient_id' => (int) $cfu->patient_id,
                        'patient_name' => $cfu->patient ? $cfu->patient->full_name : 'Patient',
                        'chart_number' => (string) ($cfu->patient?->chart_number ?? ''),
                        'type' => (string) ($cfu->followup_type ?? 'routine'),
                        'status' => (string) $cfu->status,
                        'due_date' => (string) ($cfu->recommended_due_date ?? ''),
                    ];
                })->values()->all();

            $alertsCount = $todayDocAppts->filter(fn ($a) => ! empty($a->patient?->medical_alerts_ciphertext))->count()
                + $activeVisits->filter(fn ($v) => ! empty($v->patient?->medical_alerts_ciphertext))->count();

            $doctorExperience = [
                'clinicalActivity' => [
                    'openEncounters' => $openVisitsCount ?? 0,
                    'todayAppointments' => $myApptsCount ?? 0,
                    'activeQueue' => $myQueueCount ?? 0,
                    'pendingConfirmations' => $pendingConfirmCount ?? 0,
                    'alertsCount' => $alertsCount,
                ],
                'activeEncounters' => $activeEncounters,
                'todayAppointments' => $doctorAppointments,
                'clinicalTasks' => [
                    'openVisitsWithoutNotes' => $openVisitsCount ?? 0,
                    'pendingConfirmations' => $pendingConfirmCount ?? 0,
                    'isVerifiedDoctor' => $isVerifiedDoctor,
                ],
                'followUpResponsibilities' => $docFollowUps,
            ];
        }

        $receptionistExperience = null;
        if ($role === 'staff' || $isDentalAssistant || $isAdmin) {
            $branchAppts = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('appointment_day', $today)
                ->get(['id', 'status', 'dentist_user_id']);

            $todayTickets = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->with([
                    'patient:id,tenant_id,chart_number,first_name,last_name',
                    'dentist:id,first_name,last_name',
                ])
                ->orderByDesc('created_at')
                ->limit(15)
                ->get();

            $waitingTickets = $todayTickets->where('status', 'waiting')->map(function (QueueTicket $t) use ($nowLocal) {
                $checkIn = $t->check_in_time ?? $t->created_at;
                $waitMinutes = $checkIn ? max(0, (int) $nowLocal->diffInMinutes($checkIn)) : 0;

                return [
                    'id' => (int) $t->id,
                    'queue_code' => (string) ($t->queue_code ?: $t->queue_number),
                    'patient_id' => (int) $t->patient_id,
                    'patient_name' => $t->patient ? $t->patient->full_name : 'Patient',
                    'chart_number' => (string) ($t->patient?->chart_number ?? ''),
                    'wait_minutes' => $waitMinutes,
                    'doctor_name' => $t->dentist ? User::formatDoctorName($t->dentist, 'First Available') : 'First Available Doctor',
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'status' => (string) $t->status,
                ];
            })->values()->all();

            $arrivalsList = $todayTickets->map(function (QueueTicket $t) use ($timezone) {
                return [
                    'id' => (int) $t->id,
                    'queue_code' => (string) ($t->queue_code ?: $t->queue_number),
                    'patient_id' => (int) $t->patient_id,
                    'patient_name' => $t->patient ? $t->patient->full_name : 'Patient',
                    'chart_number' => (string) ($t->patient?->chart_number ?? ''),
                    'status' => (string) $t->status,
                    'is_walk_in' => (bool) $t->is_walk_in,
                    'check_in_time' => \App\Support\ClinicTimezone::formatInstant($t->check_in_time ?? $t->created_at, 'h:i A', $timezone) ?? 'Today',
                    'doctor_name' => $t->dentist ? User::formatDoctorName($t->dentist, 'Unassigned') : 'Unassigned',
                ];
            })->values()->all();

            $receptionistExperience = [
                'appointmentOverview' => [
                    'totalToday' => $branchAppts->count(),
                    'confirmed' => $branchAppts->where('status', 'confirmed')->count(),
                    'waiting' => $todayTickets->where('status', 'waiting')->count(),
                    'inConsultation' => $todayTickets->where('status', 'current')->count(),
                    'completed' => $branchAppts->where('status', 'completed')->count(),
                    'walkIns' => $todayWalkInsCount ?? 0,
                ],
                'waitingPatients' => $waitingTickets,
                'patientArrivals' => $arrivalsList,
                'schedulingTasks' => [
                    'pendingConfirmations' => $pendingConfirmCount ?? 0,
                    'unassignedWalkIns' => $todayTickets->where('status', 'waiting')->whereNull('dentist_user_id')->count(),
                ],
                'quickLookupUrl' => route('app.patients.index'),
                'receptionWorkspaceUrl' => route('app.staff.dashboard'),
            ];
        }

        $adminExperience = null;
        if ($isAdmin) {
            $requestedMode = strtolower(trim((string) $request->query('admin_mode', '')));
            if (! in_array($requestedMode, ['all_in_one', 'team_based'], true)) {
                $requestedMode = ($tenantContext->getOperationsMode() === 'solo_practice' || $branch?->operations_mode === 'solo_practice')
                    ? 'all_in_one'
                    : 'team_based';
            }

            // All-in-One Data (Organization-wide across all branches)
            $allBranches = Branch::where('tenant_id', $tenantId)->get(['id', 'name', 'operations_mode']);
            $allApptsToday = Appointment::where('tenant_id', $tenantId)
                ->where('appointment_day', $today)
                ->get(['id', 'status', 'branch_id']);

            $allPatientsCount = Patient::where('tenant_id', $tenantId)->count();
            $newPatientsThisMonth = Patient::where('tenant_id', $tenantId)
                ->where('created_at', '>=', $monthStartUtc)
                ->count();
            $allVisitsToday = PatientVisit::where('tenant_id', $tenantId)
                ->whereBetween('started_at', [$todayStartUtc, $todayEndUtc])
                ->count();

            $allMemberships = TenantMembership::where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->get(['id', 'user_id', 'role']);
            $verifiedDentistsCount = DentistProfile::where('tenant_id', $tenantId)->whereNotNull('verified_at')->count();

            $allTodayCollected = (float) PaymentTransaction::where('tenant_id', $tenantId)
                ->where('action', 'payment')
                ->whereBetween('recorded_at', [$todayStartUtc, $todayEndUtc])
                ->whereHas('invoice', fn ($q) => $q->where('invoice_status', '!=', 'void'))
                ->sum('amount');

            $allPendingInvoices = Invoice::where('tenant_id', $tenantId)
                ->whereIn('invoice_status', ['issued', 'partially_paid'])
                ->count();

            $pendingInvitations = WorkforceInvitation::where('tenant_id', $tenantId)
                ->whereNull('accepted_at')
                ->whereNull('revoked_at')
                ->where('expires_at', '>', now())
                ->count();

            $allPendingConfirmations = Appointment::where('tenant_id', $tenantId)
                ->where('appointment_day', '>=', $today)
                ->whereIn('status', ['pending_confirmation', 'needs_reschedule'])
                ->count();

            $allOverdueFollowUps = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('recommended_due_date', '<=', $today)
                ->whereNotIn('status', ['completed', 'cancelled'])
                ->count();

            // Team-Based Data (Active Branch Scoped)
            $branchApptsToday = $allApptsToday->where('branch_id', $branchId);
            $branchTicketsToday = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->get(['id', 'status', 'dentist_user_id']);

            $branchStaffMemberships = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('status', 'active')
                ->get(['id', 'user_id', 'role']);

            $branchDoctors = User::whereIn('id', $branchStaffMemberships->where('role', 'doctor')->pluck('user_id'))
                ->get(['id', 'first_name', 'last_name']);

            $doctorStatuses = [];
            foreach ($branchDoctors as $doc) {
                $docActiveTickets = $branchTicketsToday->where('dentist_user_id', $doc->id);
                $isServing = $docActiveTickets->where('status', 'current')->isNotEmpty();
                $waiting = $docActiveTickets->where('status', 'waiting')->count();
                $doctorStatuses[] = [
                    'id' => (int) $doc->id,
                    'name' => User::formatDoctorName($doc, 'Dr. Clinician'),
                    'status' => $isServing ? 'In Chair' : 'Available',
                    'waiting_count' => $waiting,
                ];
            }

            // Admin Overview Integration: Onboarding progress & Administrative Alerts
            $workspaceService = app(\App\Domains\Admin\Services\ClinicAdminWorkspaceService::class);
            $onboarding = null;
            try {
                $onboarding = $workspaceService->getOnboardingProgress($tenantId);
            } catch (\Throwable) {
                $onboarding = null;
            }

            $adminAlerts = [];
            $unverifiedDocsCount = DentistProfile::where('tenant_id', $tenantId)->whereNull('verified_at')->count();
            if ($unverifiedDocsCount > 0) {
                $adminAlerts[] = [
                    'id' => 'unverified-doctors',
                    'severity' => 'warning',
                    'title' => "{$unverifiedDocsCount} Doctor(s) Awaiting PRC Verification",
                    'description' => 'Unverified clinicians cannot start encounters or sign notes until credentials review completes.',
                    'action_label' => 'Review',
                    'href' => '/app/admin/workforce?role=doctor',
                ];
            }
            if ($pendingInvitations > 0) {
                $adminAlerts[] = [
                    'id' => 'pending-invitations',
                    'severity' => 'info',
                    'title' => "{$pendingInvitations} Pending Workforce Invitation(s)",
                    'description' => 'Candidates are awaiting acceptance into practice staff and clinician rosters.',
                    'action_label' => 'Manage',
                    'href' => '/app/admin/workforce?tab=invitations',
                ];
            }

            $adminExperience = [
                'activeMode' => $requestedMode,
                'availableModes' => ['all_in_one', 'team_based'],
                'onboarding' => $onboarding,
                'alerts' => $adminAlerts,
                'allInOne' => [
                    'clinicName' => $tenantContext->getTenantName(),
                    'totalBranches' => $allBranches->count(),
                    'appointments' => [
                        'totalToday' => $allApptsToday->count(),
                        'confirmed' => $allApptsToday->where('status', 'confirmed')->count(),
                        'inClinic' => $allApptsToday->whereIn('status', ['checked_in', 'seated'])->count(),
                        'completed' => $allApptsToday->where('status', 'completed')->count(),
                        'cancelled' => $allApptsToday->whereIn('status', ['cancelled', 'no_show'])->count(),
                    ],
                    'patientActivity' => [
                        'totalActivePatients' => $allPatientsCount,
                        'newThisMonth' => $newPatientsThisMonth,
                        'visitsToday' => $allVisitsToday,
                    ],
                    'staffActivity' => [
                        'totalWorkforce' => $allMemberships->count(),
                        'verifiedDoctors' => $verifiedDentistsCount,
                        'activeBranches' => $allBranches->count(),
                    ],
                    'financialOverview' => [
                        'todayCollected' => round($allTodayCollected, 2),
                        'formattedTodayCollected' => '₱'.number_format($allTodayCollected, 2),
                        'pendingInvoices' => $allPendingInvoices,
                        'currency' => 'PHP',
                    ],
                    'operationalTasks' => [
                        'pendingInvitations' => $pendingInvitations,
                        'pendingConfirmations' => $allPendingConfirmations,
                        'overdueFollowUps' => $allOverdueFollowUps,
                    ],
                    'followUpWorkload' => [
                        'overdueFollowUps' => $allOverdueFollowUps,
                        'pendingConfirmations' => $allPendingConfirmations,
                    ],
                ],
                'teamBased' => [
                    'activeBranchId' => $branchId,
                    'activeBranchName' => $branchContext?->getBranchName() ?? ($branch?->name ?? 'Main Branch'),
                    'branchesList' => $allBranches->map(fn ($b) => ['id' => (int) $b->id, 'name' => (string) $b->name])->values()->all(),
                    'teamAppointments' => [
                        'todayTotal' => $branchApptsToday->count(),
                        'confirmed' => $branchApptsToday->where('status', 'confirmed')->count(),
                        'waiting' => $branchTicketsToday->where('status', 'waiting')->count(),
                        'inConsultation' => $branchTicketsToday->where('status', 'current')->count(),
                        'completed' => $branchApptsToday->where('status', 'completed')->count(),
                    ],
                    'staffWorkload' => [
                        'branchStaffCount' => $branchStaffMemberships->count(),
                        'activeDoctorsCount' => $branchDoctors->count(),
                    ],
                    'patientCoordination' => [
                        'waitingQueueCount' => $branchTicketsToday->where('status', 'waiting')->count(),
                        'inConsultationCount' => $branchTicketsToday->where('status', 'current')->count(),
                        'todayWalkIns' => WalkInIntake::where('tenant_id', $tenantId)->where('branch_id', $branchId)->where('arrival_day', $today)->count(),
                    ],
                    'teamResponsibilities' => [
                        'branchPendingConfirmations' => $branchApptsToday->whereIn('status', ['pending_confirmation', 'needs_reschedule'])->count(),
                        'branchFollowUps' => ClinicalFollowUp::where('tenant_id', $tenantId)->where('branch_id', $branchId)->where('recommended_due_date', '<=', $today)->whereNotIn('status', ['completed', 'cancelled'])->count(),
                    ],
                    'operationalIndicators' => [
                        'branchCollectedToday' => (float) ($todayCollected ?? 0.0),
                        'formattedCollectedToday' => '₱'.number_format((float) ($todayCollected ?? 0.0), 2),
                        'doctorStatuses' => $doctorStatuses,
                    ],
                ],
            ];
        }

        $homeData = [
            'greetingContext' => $greetingContext,
            'summaryCards' => $summaryCards,
            'metrics' => $metrics,
            'upcomingAppointments' => $upcomingAppointments,
            'reminders' => $reminders,
            'recentActivity' => $recentActivity,
            'doctorExperience' => $doctorExperience,
            'receptionistExperience' => $receptionistExperience,
            'adminExperience' => $adminExperience,
        ];

        return Inertia::render('Home/Index', [
            'homeData' => $homeData,
        ]);
    }

    /**
     * Mobile More Menu & Secondary Hub (Tab 5 — /app/more).
     *
     * Groups remaining authorized modules and actions strictly filtered by:
     * - effectiveAccess.modules and capabilities
     * - Zero Platform Super Admin leakage
     * - Zero fabricated Inventory/Payroll/Insurance items
     */
    public function more(Request $request): Response|RedirectResponse
    {
        $user = $request->user();
        if (! $user) {
            return redirect()->route('login');
        }

        if ((bool) ($user->is_platform_operator ?? false) || (string) ($user->role ?? '') === 'system') {
            return redirect()->route('app.platform.index');
        }

        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = $branchContext ? (int) $branchContext->getBranchId() : 0;
        $membership = $this->resolveActiveTenantMembership($request, $user, $tenantId);
        $role = $membership?->role ?? $tenantContext->getRole();
        $isAdmin = $tenantContext->isAdmin() || in_array($role, ['org_owner', 'admin', 'branch_admin'], true);
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $capabilities = $this->resolveRequestCapabilities($request, $user, $tenantContext, $branchContext);
        $can = static fn (string $cap): bool => ! empty($capabilities[$cap]);

        // 1. Pending Follow-Ups count (if authorized)
        $canFollowUp = $effectiveAccess->hasFeature('follow_up')
            && ($can('reminders.view') || $can('reminders.manage'));

        $pendingFollowUpsCount = 0;
        if ($canFollowUp) {
            $followUpBuilder = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereNotIn('status', ['completed', 'declined', 'cancelled']);

            if ($role === 'doctor' && ! $isAdmin) {
                $followUpBuilder->where('responsible_user_id', $user->id);
            }

            $pendingFollowUpsCount = $followUpBuilder->count();
        }

        // 2. Pending Invitations count (if admin/owner with users.manage)
        $pendingInvitationsCount = 0;
        if ($isAdmin && $can('users.manage')) {
            $pendingInvitationsCount = WorkforceInvitation::where('tenant_id', $tenantId)
                ->whereNull('accepted_at')
                ->whereNull('revoked_at')
                ->where('expires_at', '>', now())
                ->count();
        }

        // 3. Permission-Gated More Menu Sections
        $sections = [];

        // Clinical & Practice Operations Section
        $practiceItems = [];
        if ($canFollowUp) {
            $practiceItems[] = [
                'id' => 'follow-ups',
                'label' => 'Follow-Up Center',
                'href' => route('app.follow-ups.index'),
                'icon' => 'bi-clock-history',
                'badge' => $pendingFollowUpsCount > 0 ? $pendingFollowUpsCount : null,
                'description' => 'Recall tracking and post-op follow-ups',
            ];
        }

        $canBilling = ($effectiveAccess->hasFeature('clinic_billing') || $effectiveAccess->hasFeature('billing'))
            && $can('billing.view');

        if ($canBilling) {
            $practiceItems[] = [
                'id' => 'billing',
                'label' => 'Billing',
                'href' => route('app.billing.index'),
                'icon' => 'bi-cash-coin',
                'badge' => null,
                'description' => 'Invoices, POS payments, and collections',
            ];

        }

        // Package + service fee catalog MANAGEMENT is Clinic Administrator-only (org_owner / admin).
        if ($canBilling && in_array($role, ['org_owner', 'admin'], true)) {
            $practiceItems[] = [
                'id' => 'packages',
                'label' => 'Clinic Packages & Services',
                'href' => route('app.admin.packages-services'),
                'icon' => 'bi-box-seam',
                'badge' => null,
                'description' => 'Packages, installment plans and service fee catalog',
            ];
        }

        $practiceItems[] = [
            'id' => 'audit-logs',
            'label' => 'Audit Logs',
            'href' => route('app.audit-logs.index'),
            'icon' => 'bi-shield-check',
            'badge' => null,
            'description' => 'Access logs and compliance trails',
        ];

        if (! empty($practiceItems)) {
            $sections[] = [
                'id' => 'clinical_practice',
                'title' => 'Practice Operations',
                'items' => $practiceItems,
            ];
        }

        // Clinic Administration Section (Admin / Owner Only)
        if ($isAdmin) {
            $adminItems = [
                [
                    'id' => 'admin-dashboard',
                    'label' => 'Admin Overview',
                    'href' => route('app.admin.dashboard'),
                    'icon' => 'bi-speedometer2',
                    'badge' => null,
                    'description' => 'Clinic admin KPI overview and alerts',
                ],
                [
                    'id' => 'admin-workforce',
                    'label' => 'Workforce Management',
                    'href' => route('app.admin.workforce'),
                    'icon' => 'bi-people',
                    'badge' => $pendingInvitationsCount > 0 ? $pendingInvitationsCount : null,
                    'description' => 'Staff directory, doctors, and workforce shifts',
                ],
                [
                    'id' => 'admin-branches',
                    'label' => 'Branch Management',
                    'href' => route('app.admin.branches'),
                    'icon' => 'bi-building',
                    'badge' => null,
                    'description' => 'Location settings and chair capacity',
                ],
                [
                    'id' => 'admin-reports',
                    'label' => 'Management Reports',
                    'href' => route('app.admin.reports'),
                    'icon' => 'bi-bar-chart-line',
                    'badge' => null,
                    'description' => 'Operational and financial analytics',
                ],
                [
                    'id' => 'admin-settings',
                    'label' => 'Clinic Settings',
                    'href' => route('app.admin.settings'),
                    'icon' => 'bi-sliders2',
                    'badge' => null,
                    'description' => 'Branding and clinical preferences',
                ],
            ];

            if ($effectiveAccess->canExport()) {
                $adminItems[] = [
                    'id' => 'admin-exports',
                    'label' => 'Data Portability & Exports',
                    'href' => route('app.admin.exports'),
                    'icon' => 'bi-cloud-arrow-down',
                    'badge' => null,
                    'description' => 'DPA-compliant secure tenant export',
                ];
            }

            $sections[] = [
                'id' => 'clinic_admin',
                'title' => 'Administration',
                'items' => $adminItems,
            ];
        }

        $moreSummary = [
            'role' => $role,
            'branchName' => $branchContext?->getBranchName() ?? ($branchContext?->getBranch()?->name ?? 'Main Branch'),
            'tenantName' => $tenantContext->getTenantName(),
            'counts' => [
                'pendingFollowUpsCount' => $pendingFollowUpsCount,
                'pendingInvitationsCount' => $pendingInvitationsCount,
            ],
            'sections' => $sections,
        ];

        return Inertia::render('More/Index', [
            'moreSummary' => $moreSummary,
        ]);
    }

    /**
     * Resolve active tenant membership once per GET/HEAD request and share via request attributes.
     */
    private function resolveActiveTenantMembership(Request $request, User $user, int $tenantId): ?TenantMembership
    {
        $cacheKey = ((int) $user->id).':'.$tenantId;
        if ($request->route() !== null && $request->isMethodSafe()) {
            $memo = $request->attributes->get('_dentra_tenant_membership');
            if (is_array($memo) && array_key_exists($cacheKey, $memo)) {
                return $memo[$cacheKey] instanceof TenantMembership ? $memo[$cacheKey] : null;
            }
        }

        $membership = $user->getActiveTenantMembership($tenantId);

        if ($request->route() !== null && $request->isMethodSafe()) {
            $memo = $request->attributes->get('_dentra_tenant_membership');
            if (! is_array($memo)) {
                $memo = [];
            }
            $memo[$cacheKey] = $membership;
            $request->attributes->set('_dentra_tenant_membership', $memo);
        }

        return $membership;
    }

    /**
     * Resolve capability map once per request and share with HandleInertiaRequests.
     *
     * @return array<string, bool>
     */
    private function resolveRequestCapabilities(
        Request $request,
        User $user,
        TenantContext $tenantContext,
        ?BranchContext $branchContext
    ): array {
        $cached = $request->attributes->get('_inertia_resolved_capabilities');
        if (is_array($cached)) {
            return $cached;
        }

        $capabilities = $this->capabilityResolver->resolveCapabilities($user, $tenantContext, $branchContext);
        $request->attributes->set('_inertia_resolved_capabilities', $capabilities);

        return $capabilities;
    }
}
