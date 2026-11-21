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
use App\Models\ClinicalFollowUp;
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
                $label = match ($ash->to_status) {
                    'confirmed' => 'Appointment Confirmed',
                    'checked_in' => 'Patient Checked In',
                    'completed' => 'Appointment Completed',
                    'cancelled' => 'Appointment Cancelled',
                    'no_show' => 'Marked No-Show',
                    'needs_reschedule' => 'Needs Reschedule',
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

        $homeData = [
            'greetingContext' => $greetingContext,
            'summaryCards' => $summaryCards,
            'metrics' => $metrics,
            'upcomingAppointments' => $upcomingAppointments,
            'reminders' => $reminders,
            'recentActivity' => $recentActivity,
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
                'label' => 'Billing & Invoices',
                'href' => route('app.billing.index'),
                'icon' => 'bi-receipt-cutoff',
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

        if ($isAdmin || $can('reports.view')) {
            $practiceItems[] = [
                'id' => 'audit-logs',
                'label' => 'Security & Audit Logs',
                'href' => route('app.audit-logs.index'),
                'icon' => 'bi-shield-lock',
                'badge' => null,
                'description' => 'Access logs and compliance trails',
            ];
        }

        if (! empty($practiceItems)) {
            $sections[] = [
                'id' => 'clinical_practice',
                'title' => 'Clinical & Practice Operations',
                'items' => $practiceItems,
            ];
        }

        // Clinic Administration Section (Admin / Owner Only)
        if ($isAdmin) {
            $adminItems = [
                [
                    'id' => 'admin-staff',
                    'label' => 'Team & Workforce',
                    'href' => route('app.admin.staff'),
                    'icon' => 'bi-people-fill',
                    'badge' => $pendingInvitationsCount > 0 ? $pendingInvitationsCount : null,
                    'description' => 'Staff directory and invitations',
                ],
                [
                    'id' => 'admin-doctors',
                    'label' => 'Doctors & Verification',
                    'href' => route('app.admin.doctors'),
                    'icon' => 'bi-person-badge',
                    'badge' => null,
                    'description' => 'Dentist credentials and PRC verification',
                ],
                [
                    'id' => 'admin-schedules',
                    'label' => 'Workforce Schedules',
                    'href' => route('app.admin.schedules'),
                    'icon' => 'bi-calendar-range',
                    'badge' => null,
                    'description' => 'Provider shifts and operating hours',
                ],
                [
                    'id' => 'admin-branches',
                    'label' => 'Branch Management',
                    'href' => route('app.admin.branches'),
                    'icon' => 'bi-buildings',
                    'badge' => null,
                    'description' => 'Location settings and chair capacity',
                ],
                [
                    'id' => 'admin-reports',
                    'label' => 'Practice Reports',
                    'href' => route('app.admin.reports'),
                    'icon' => 'bi-bar-chart-line',
                    'badge' => null,
                    'description' => 'Operational and financial analytics',
                ],
                [
                    'id' => 'admin-settings',
                    'label' => 'Clinic Settings',
                    'href' => route('app.admin.settings'),
                    'icon' => 'bi-gear',
                    'badge' => null,
                    'description' => 'Branding and clinical preferences',
                ],
            ];

            if ($effectiveAccess->canExport()) {
                $adminItems[] = [
                    'id' => 'admin-exports',
                    'label' => 'Cryptographic Data Export',
                    'href' => route('app.admin.exports'),
                    'icon' => 'bi-download',
                    'badge' => null,
                    'description' => 'DPA-compliant secure tenant export',
                ];
            }

            $sections[] = [
                'id' => 'clinic_admin',
                'title' => 'Clinic Administration',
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
