<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\CreateOpenTimeAppointmentAction;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\PatientAvailabilityService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalFollowupLog;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use App\Support\ClinicTimezone;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class FollowUpCenterController extends Controller
{
    public function __construct(
        private readonly EntitlementResolver $entitlementResolver,
        private readonly TransactionalEmailService $emailService,
        private readonly SecurityAuditService $auditService,
        private readonly PatientAvailabilityService $availabilityService
    ) {}

    /**
     * Render the complete DENTRA V2 Follow-Up Center:
     * - Part A: Legacy 6-Tab Appointment Confirmation & Patient Follow-Up Center
     *   (all, pending_confirmation, confirmed, inactive, with_balance, ready_to_schedule)
     * - Part B: Clinical Follow-Ups & Recalls (due_today, upcoming, overdue, completed)
     * - Part C: Permissioned Transactional Email & Notification Delivery History
     */
    public function index(Request $request): Response|JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $isReadOnly = $effectiveAccess->getSubscriptionState()->isReadOnlyMode();

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = Carbon::now($timezone)->toDateString();

        // Filters
        $activeTab = (string) $request->input('tab', $request->input('activeTab', 'pending_confirmation'));
        $clinicalFilter = (string) $request->input('clinical_filter', 'all');
        $dentistFilter = (int) $request->input('dentist_id', 0);
        $searchQuery = trim((string) $request->input('search', ''));
        $emailStatusFilter = (string) $request->input('email_status', 'all');
        $dateFilter = (string) $request->input('date_filter', 'all');
        $dateFrom = trim((string) $request->input('date_from', ''));
        $dateTo = trim((string) $request->input('date_to', ''));

        // SEC-S7-P1-07: Non-supervising doctors are strictly locked to their own practitioner scope.
        $isLockedDoctor = false;
        if ($actorRole === 'doctor') {
            $isSupervisingDoctor = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            if (! $isSupervisingDoctor) {
                $dentistFilter = (int) $user->id;
                $isLockedDoctor = true;
            } elseif (! $request->has('dentist_id')) {
                $dentistFilter = (int) $user->id;
            }
        }

        // Can view full unmasked patient contact details (phone/email)
        $canViewFullContact = in_array($actorRole, ['admin', 'org_owner', 'branch_admin', 'staff', 'doctor'], true);

        // 1. Verified Dentists for filters and assignment
        $dentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('branch_memberships.branch_id', $branchId)
            ->where('branch_memberships.status', 'active')
            ->select(['users.id', 'users.first_name', 'users.last_name', 'dentist_profiles.specialization', 'dentist_profiles.license_number'])
            ->get()
            ->map(fn ($d) => [
                'id' => (int) $d->id,
                'name' => User::formatDoctorName($d),
                'specialization' => $d->specialization ?? 'General Dentistry',
                'license_number' => $d->license_number ?? '',
            ])
            ->values()
            ->all();

        // 2. Staff & Doctors for responsible user assignment
        $workforceUsers = User::join('tenant_memberships', 'tenant_memberships.user_id', '=', 'users.id')
            ->where('tenant_memberships.tenant_id', $tenantId)
            ->where('tenant_memberships.status', 'active')
            ->select(['users.id', 'users.first_name', 'users.last_name', 'tenant_memberships.role'])
            ->get()
            ->map(fn ($u) => [
                'id' => (int) $u->id,
                'name' => $u->role === 'doctor' ? User::formatDoctorName($u) : trim("{$u->first_name} {$u->last_name}"),
                'role' => $u->role,
            ])
            ->values()
            ->all();

        // 3. Part A: Legacy 6-Tab Appointment Confirmation & Patient Follow-Up Queue
        $appointmentsQuery = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->with(['patient', 'dentist']);

        if ($dentistFilter > 0) {
            $appointmentsQuery->where('dentist_user_id', $dentistFilter);
        }

        $allBranchAppointments = $appointmentsQuery
            ->orderByDesc('appointment_day')
            ->orderBy('scheduled_start_at')
            ->limit(250)
            ->get();

        // Preload latest email deliveries per appointment AND grouped by section event_type so
        // confirmation status never leaks into Confirmed reminders or Balance/Inactive sections (PERF-02).
        $apptIds = $allBranchAppointments->pluck('id')->all();
        $apptDeliveries = empty($apptIds)
            ? collect()
            : NotificationDelivery::where('tenant_id', $tenantId)
                ->where('resource_type', 'appointment')
                ->whereIn('resource_id', $apptIds)
                ->orderByDesc('id')
                ->get();

        $latestApptDeliveriesBySection = [
            'pending_confirmation' => $apptDeliveries
                ->whereIn('event_type', ['appointment.confirmation_requested', 'appointment.rescheduled'])
                ->groupBy('resource_id')
                ->map(fn ($group) => $group->first()),
            'confirmed' => $apptDeliveries
                ->whereIn('event_type', ['appointment.reminder', 'appointment.confirmed'])
                ->groupBy('resource_id')
                ->map(fn ($group) => $group->first()),
        ];

        $latestDeliveriesByAppt = $apptDeliveries
            ->groupBy('resource_id')
            ->map(fn ($group) => $group->first());

        // Preload patient outstanding balances (from Invoices + PatientPackages),
        // scoping branch_id IS NULL rows by patient_branch_assignments so cross-branch debtors never leak (API-02)
        $patientIds = $allBranchAppointments->pluck('patient_id')->unique()->values()->all();
        $applyBranchOrNullPatientScope = static function ($query, string $table) use ($tenantId, $branchId): void {
            $query->where("{$table}.branch_id", $branchId)
                ->orWhere(function ($nullQ) use ($tenantId, $branchId, $table) {
                    $nullQ->whereNull("{$table}.branch_id")
                        ->where(function ($assignQ) use ($tenantId, $branchId, $table) {
                            $assignQ->whereExists(function ($sub) use ($tenantId, $branchId, $table) {
                                $sub->selectRaw('1')
                                    ->from('patient_branch_assignments as pba')
                                    ->whereColumn('pba.patient_id', "{$table}.patient_id")
                                    ->where('pba.tenant_id', $tenantId)
                                    ->where('pba.branch_id', $branchId);
                            })->orWhereNotExists(function ($sub) use ($tenantId, $table) {
                                $sub->selectRaw('1')
                                    ->from('patient_branch_assignments as pba_any')
                                    ->whereColumn('pba_any.patient_id', "{$table}.patient_id")
                                    ->where('pba_any.tenant_id', $tenantId);
                            });
                        });
                });
        };

        $ledgerBalances = $this->resolveTenantLedgerBalances($tenantId, $branchId);

        $packageBalances = PatientPackage::where('patient_packages.tenant_id', $tenantId)
            ->where(fn ($q) => $applyBranchOrNullPatientScope($q, 'patient_packages'))
            ->where('patient_packages.status', 'ACTIVE')
            ->where('patient_packages.remaining_balance', '>', 0)
            ->groupBy('patient_packages.patient_id')
            ->selectRaw('patient_packages.patient_id, SUM(patient_packages.remaining_balance) as total_pkg_due')
            ->pluck('total_pkg_due', 'patient_id');

        // Preload latest patient availability invitations in this branch
        $latestInvitationsByPatient = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereNull('revoked_at')
            ->orderByDesc('id')
            ->get()
            ->groupBy('patient_id')
            ->map(fn ($group) => $group->first());

        // Identify patients who have an active upcoming appointment
        $patientsWithUpcomingAppts = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereIn('status', ['pending_confirmation', 'confirmed'])
            ->where('appointment_day', '>=', $today)
            ->pluck('patient_id')
            ->unique()
            ->all();

        // Keep patient references by ID to defer AES-256-GCM contact decryption until after tab/date/search filtering (PERF-02)
        /** @var array<int, Patient> $patientsById */
        $patientsById = [];

        $appointmentRows = $allBranchAppointments->map(function (Appointment $appt) use (
            $latestDeliveriesByAppt,
            $latestApptDeliveriesBySection,
            $latestInvitationsByPatient,
            $patientsWithUpcomingAppts,
            $ledgerBalances,
            $packageBalances,
            $today,
            &$patientsById
        ) {
            $patient = $appt->patient;
            if ($patient) {
                $patientsById[(int) $patient->id] = $patient;
            }
            $dentist = $appt->dentist;
            $delivery = match ($appt->status) {
                'pending_confirmation' => $latestApptDeliveriesBySection['pending_confirmation']->get($appt->id),
                'confirmed' => $latestApptDeliveriesBySection['confirmed']->get($appt->id),
                default => $latestDeliveriesByAppt->get($appt->id),
            };

            $ledgerDue = round((float) ($ledgerBalances[$appt->patient_id] ?? 0.0), 2);
            $pkgDue = round((float) ($packageBalances[$appt->patient_id] ?? 0.0), 2);
            $outstandingBalance = round($ledgerDue + $pkgDue, 2);

            $isLedger = $ledgerDue > 0;
            $isPkg = $pkgDue > 0;
            $balanceType = $isLedger && $isPkg ? 'both' : ($isLedger ? 'ledger_only' : ($isPkg ? 'subscription_only' : 'none'));
            $balanceTypeLabel = $isLedger && $isPkg ? 'Ledger & Subscription' : ($isLedger ? 'Ledger Only' : ($isPkg ? 'Subscription Only' : 'No Balance Due'));

            $apptDay = $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10);
            $isMissedOrInactive = in_array($appt->status, ['no_show', 'cancelled', 'needs_reschedule'], true)
                || ($appt->status === 'pending_confirmation' && $apptDay < $today);

            $invite = $latestInvitationsByPatient->get($appt->patient_id);
            $hasSubmittedInvite = $invite
                && in_array($invite->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true)
                && ! $invite->isExpired()
                && ! in_array($appt->patient_id, $patientsWithUpcomingAppts, true);

            $isReadyToSchedule = (bool) $hasSubmittedInvite;

            $emailDeliveryState = $delivery
                ? ($delivery->delivery_outcome ?? $delivery->status)
                : 'not_sent';

            return [
                'id' => (int) $appt->id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $patient ? trim("{$patient->last_name}, {$patient->first_name}") : 'Unknown Patient',
                'patient_chart_number' => $patient?->chart_number ?? '—',
                'patient_email' => null,
                'patient_phone' => null,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => User::formatDoctorName($dentist),
                'branch_id' => (int) $appt->branch_id,
                'scheduling_type' => $appt->scheduling_type,
                'duration_minutes' => $appt->duration_minutes ? (int) $appt->duration_minutes : null,
                'purpose' => $appt->purpose,
                'appointment_day' => $apptDay,
                'scheduled_start_at' => $appt->scheduled_start_at?->format('Y-m-d H:i:s'),
                'scheduled_end_at' => $appt->scheduled_end_at?->format('Y-m-d H:i:s'),
                'time_label' => $appt->scheduling_type === 'open_time'
                    ? 'Open-Time'
                    : ($appt->scheduled_start_at ? Carbon::parse($appt->scheduled_start_at)->format('h:i A') : 'TBD'),
                'status' => $appt->status,
                'revision' => (int) $appt->revision,
                'notes' => $appt->notes,
                'invoice_balance' => $ledgerDue,
                'ledger_balance' => $ledgerDue,
                'package_balance' => $pkgDue,
                'outstanding_balance' => $outstandingBalance,
                'balance_type' => $balanceType,
                'balance_type_label' => $balanceTypeLabel,
                'is_missed_or_inactive' => $isMissedOrInactive,
                'ready_to_schedule' => $isReadyToSchedule,
                'availability_invitation_id' => $invite ? (int) $invite->id : null,
                'availability_status' => $invite ? $invite->status : 'none',
                'today_morning' => (bool) ($invite?->today_morning ?? false),
                'today_afternoon' => (bool) ($invite?->today_afternoon ?? false),
                'today_evening' => (bool) ($invite?->today_evening ?? false),
                'preferred_dates' => $invite?->preferred_dates,
                'availability_today_morning' => (bool) ($invite?->today_morning ?? false),
                'availability_today_afternoon' => (bool) ($invite?->today_afternoon ?? false),
                'availability_today_evening' => (bool) ($invite?->today_evening ?? false),
                'availability_preferred_dates' => $invite?->preferred_dates,
                'availability_submitted_at' => ClinicTimezone::formatInstant($invite?->submitted_at, 'M j, Y g:i A'),
                'email_status' => $emailDeliveryState,
                'last_email_at' => ClinicTimezone::formatInstant($delivery?->updated_at, 'M j, Y g:i A'),
                'last_email_error' => $delivery?->last_error,
            ];
        });

        // Also include patients with outstanding balances who do not have a recent appointment row in this branch
        $debtorPatientIds = collect(array_keys($ledgerBalances))
            ->merge($packageBalances->keys())
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->diff($patientIds)
            ->values()
            ->all();

        if (! empty($debtorPatientIds)) {
            $debtorPatientsQuery = Patient::where('patients.tenant_id', $tenantId)
                ->whereIn('patients.id', $debtorPatientIds)
                ->where(function ($bq) use ($tenantId, $branchId) {
                    $bq->whereExists(function ($sub) use ($tenantId, $branchId) {
                        $sub->selectRaw('1')
                            ->from('patient_branch_assignments as pba')
                            ->whereColumn('pba.patient_id', 'patients.id')
                            ->where('pba.tenant_id', $tenantId)
                            ->where('pba.branch_id', $branchId);
                    })->orWhereNotExists(function ($sub) use ($tenantId) {
                        $sub->selectRaw('1')
                            ->from('patient_branch_assignments as pba_any')
                            ->whereColumn('pba_any.patient_id', 'patients.id')
                            ->where('pba_any.tenant_id', $tenantId);
                    });
                })
                ->with('activeDoctorAssignment.doctor');

            if ($dentistFilter > 0) {
                $debtorPatientsQuery->where(function ($q) use ($dentistFilter, $tenantId, $branchId) {
                    $q->whereHas('activeDoctorAssignment', fn ($aq) => $aq->where('doctor_id', $dentistFilter))
                        ->orWhereExists(function ($sub) use ($dentistFilter, $tenantId, $branchId) {
                            $sub->selectRaw('1')
                                ->from('invoices')
                                ->whereColumn('invoices.patient_id', 'patients.id')
                                ->where('invoices.tenant_id', $tenantId)
                                ->where('invoices.doctor_id', $dentistFilter)
                                ->where(function ($invBranch) use ($branchId) {
                                    $invBranch->where('invoices.branch_id', $branchId)
                                        ->orWhereNull('invoices.branch_id');
                                });
                        });
                });
            }

            foreach ($debtorPatientsQuery->limit(250)->get() as $debtor) {
                $ledgerDue = round((float) ($ledgerBalances[$debtor->id] ?? 0.0), 2);
                $pkgDue = round((float) ($packageBalances[$debtor->id] ?? 0.0), 2);
                $outstandingBalance = round($ledgerDue + $pkgDue, 2);
                if ($outstandingBalance <= 0) {
                    continue;
                }
                $patientsById[(int) $debtor->id] = $debtor;
                $assignedDoc = $debtor->activeDoctorAssignment?->doctor;

                $isLedger = $ledgerDue > 0;
                $isPkg = $pkgDue > 0;
                $balanceType = $isLedger && $isPkg ? 'both' : ($isLedger ? 'ledger_only' : ($isPkg ? 'subscription_only' : 'none'));
                $balanceTypeLabel = $isLedger && $isPkg ? 'Ledger & Subscription' : ($isLedger ? 'Ledger Only' : ($isPkg ? 'Subscription Only' : 'No Balance Due'));

                $invite = $latestInvitationsByPatient->get($debtor->id);
                $hasSubmittedInvite = $invite
                    && in_array($invite->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true)
                    && ! $invite->isExpired()
                    && ! in_array($debtor->id, $patientsWithUpcomingAppts, true);

                $isReadyToSchedule = (bool) $hasSubmittedInvite;

                $appointmentRows->push([
                    'id' => -((int) $debtor->id),
                    'patient_id' => (int) $debtor->id,
                    'patient_name' => trim("{$debtor->last_name}, {$debtor->first_name}"),
                    'patient_chart_number' => $debtor->chart_number ?? '—',
                    'patient_email' => null,
                    'patient_phone' => null,
                    'dentist_user_id' => (int) ($assignedDoc?->id ?? 0),
                    'dentist_name' => $assignedDoc ? User::formatDoctorName($assignedDoc) : 'Unassigned',
                    'scheduling_type' => 'walk_in',
                    'appointment_day' => 'No Upcoming Appt',
                    'time_label' => 'Balance Only',
                    'status' => 'completed',
                    'revision' => 1,
                    'notes' => 'Outstanding clinic balance follow-up',
                    'invoice_balance' => $ledgerDue,
                    'ledger_balance' => $ledgerDue,
                    'package_balance' => $pkgDue,
                    'outstanding_balance' => $outstandingBalance,
                    'balance_type' => $balanceType,
                    'balance_type_label' => $balanceTypeLabel,
                    'is_missed_or_inactive' => false,
                    'ready_to_schedule' => $isReadyToSchedule,
                    'availability_invitation_id' => $invite ? (int) $invite->id : null,
                    'availability_status' => $invite ? $invite->status : 'none',
                    'today_morning' => (bool) ($invite?->today_morning ?? false),
                    'today_afternoon' => (bool) ($invite?->today_afternoon ?? false),
                    'today_evening' => (bool) ($invite?->today_evening ?? false),
                    'preferred_dates' => $invite?->preferred_dates,
                    'availability_submitted_at' => ClinicTimezone::formatInstant($invite?->submitted_at, 'M j, Y g:i A'),
                    'email_status' => 'not_sent',
                    'last_email_at' => null,
                    'last_email_error' => null,
                ]);
            }
        }

        // Include ready-to-schedule patients who submitted availability and have no linked appointment or upcoming visit
        $readyInvitationsQuery = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->whereIn('status', [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED])
            ->whereNull('appointment_id')
            ->whereNull('revoked_at')
            ->where('expires_at', '>', Carbon::now())
            ->whereNotIn('patient_id', $patientsWithUpcomingAppts)
            ->orderByDesc('id')
            ->with(['patient.activeDoctorAssignment.doctor', 'invitedBy']);

        if ($dentistFilter > 0) {
            $readyInvitationsQuery->where(function ($q) use ($dentistFilter) {
                $q->whereHas('patient.activeDoctorAssignment', fn ($aq) => $aq->where('doctor_id', $dentistFilter))
                    ->orWhere('invited_by_user_id', $dentistFilter);
            });
        }

        $existingPatientIdsInRows = $appointmentRows->pluck('patient_id')->unique()->all();

        foreach ($readyInvitationsQuery->limit(250)->get() as $readyInv) {
            $p = $readyInv->patient;
            if (! $p) {
                continue;
            }

            if (in_array((int) $p->id, $existingPatientIdsInRows, true)) {
                continue;
            }

            $patientsById[(int) $p->id] = $p;
            $assignedDoc = $p->activeDoctorAssignment?->doctor;
            $ledgerDue = round((float) ($ledgerBalances[$p->id] ?? 0.0), 2);
            $pkgDue = round((float) ($packageBalances[$p->id] ?? 0.0), 2);
            $outstandingBalance = round($ledgerDue + $pkgDue, 2);

            $isLedger = $ledgerDue > 0;
            $isPkg = $pkgDue > 0;
            $balanceType = $isLedger && $isPkg ? 'both' : ($isLedger ? 'ledger_only' : ($isPkg ? 'subscription_only' : 'none'));
            $balanceTypeLabel = $isLedger && $isPkg ? 'Ledger & Subscription' : ($isLedger ? 'Ledger Only' : ($isPkg ? 'Subscription Only' : 'No Balance Due'));

            $appointmentRows->push([
                'id' => -((int) $p->id),
                'patient_id' => (int) $p->id,
                'patient_name' => trim("{$p->last_name}, {$p->first_name}"),
                'patient_chart_number' => $p->chart_number ?? '—',
                'patient_email' => null,
                'patient_phone' => null,
                'dentist_user_id' => (int) ($assignedDoc?->id ?? 0),
                'dentist_name' => $assignedDoc ? User::formatDoctorName($assignedDoc) : 'Unassigned',
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => 'Availability Submitted',
                'time_label' => 'Awaiting Slot',
                'status' => 'ready_to_schedule',
                'revision' => 1,
                'notes' => $readyInv->patient_notes ?? 'Patient submitted availability preferences.',
                'invoice_balance' => $ledgerDue,
                'ledger_balance' => $ledgerDue,
                'package_balance' => $pkgDue,
                'outstanding_balance' => $outstandingBalance,
                'balance_type' => $balanceType,
                'balance_type_label' => $balanceTypeLabel,
                'is_missed_or_inactive' => false,
                'ready_to_schedule' => true,
                'availability_invitation_id' => (int) $readyInv->id,
                'availability_version' => (int) ($readyInv->version ?? 1),
                'availability_status' => $readyInv->status,
                'availability_decision_status' => $readyInv->decision_status,
                'today_morning' => (bool) $readyInv->today_morning,
                'today_afternoon' => (bool) $readyInv->today_afternoon,
                'today_evening' => (bool) $readyInv->today_evening,
                'preferred_dates' => $readyInv->preferred_dates,
                'availability_submitted_at' => ClinicTimezone::formatInstant($readyInv->submitted_at, 'M j, Y g:i A'),
                'email_status' => 'not_sent',
                'last_email_at' => null,
                'last_email_error' => null,
            ]);
        }

        $tabCounts = [
            'all' => $appointmentRows->count(),
            'pending_confirmation' => $appointmentRows->where('status', 'pending_confirmation')->count(),
            'confirmed' => $appointmentRows->where('status', 'confirmed')->count(),
            'inactive' => $appointmentRows->where('is_missed_or_inactive', true)->count(),
            'with_balance' => $appointmentRows->where('outstanding_balance', '>', 0)->count(),
            'ready_to_schedule' => $appointmentRows->where('ready_to_schedule', true)->count(),
        ];

        $applyDeliveryToRow = static function (array $row, ?NotificationDelivery $delivery): array {
            $row['email_status'] = $delivery
                ? ($delivery->delivery_outcome ?? $delivery->status)
                : 'not_sent';
            $row['last_email_at'] = ClinicTimezone::formatInstant($delivery?->updated_at, 'M j, Y g:i A');
            $row['last_email_error'] = $delivery?->last_error;

            return $row;
        };

        if ($activeTab === 'pending_confirmation') {
            $appointmentRows = $appointmentRows->map(
                fn (array $row) => $row['id'] > 0
                    ? $applyDeliveryToRow($row, $latestApptDeliveriesBySection['pending_confirmation']->get($row['id']))
                    : $row
            );
        } elseif ($activeTab === 'confirmed') {
            $appointmentRows = $appointmentRows->map(
                fn (array $row) => $row['id'] > 0
                    ? $applyDeliveryToRow($row, $latestApptDeliveriesBySection['confirmed']->get($row['id']))
                    : $row
            );
        } elseif ($activeTab === 'with_balance') {
            $balancePatientIds = $appointmentRows
                ->where('outstanding_balance', '>', 0)
                ->pluck('patient_id')
                ->unique()
                ->values()
                ->all();
            $deliveriesByPatient = empty($balancePatientIds)
                ? collect()
                : NotificationDelivery::where('tenant_id', $tenantId)
                    ->where('resource_type', 'patient')
                    ->whereIn('resource_id', $balancePatientIds)
                    ->where('event_type', 'billing.payment_reminder')
                    ->orderByDesc('id')
                    ->get()
                    ->groupBy('resource_id')
                    ->map(fn ($group) => $group->first());

            $appointmentRows = $appointmentRows->map(
                fn (array $row) => $row['outstanding_balance'] > 0
                    ? $applyDeliveryToRow($row, $deliveriesByPatient->get($row['patient_id']))
                    : $row
            );
        } elseif ($activeTab === 'inactive') {
            $inactivePatientIds = $appointmentRows
                ->where('is_missed_or_inactive', true)
                ->pluck('patient_id')
                ->unique()
                ->values()
                ->all();
            $deliveriesByPatient = empty($inactivePatientIds)
                ? collect()
                : NotificationDelivery::where('tenant_id', $tenantId)
                    ->where('resource_type', 'patient')
                    ->whereIn('resource_id', $inactivePatientIds)
                    ->where('event_type', 'appointment.availability_invitation')
                    ->orderByDesc('id')
                    ->get()
                    ->groupBy('resource_id')
                    ->map(fn ($group) => $group->first());

            $appointmentRows = $appointmentRows->map(
                fn (array $row) => $row['is_missed_or_inactive']
                    ? $applyDeliveryToRow($row, $deliveriesByPatient->get($row['patient_id']))
                    : $row
            );
        } elseif ($activeTab === 'ready_to_schedule') {
            $readyRows = $appointmentRows->where('ready_to_schedule', true);
            $readyPatientIds = $readyRows->pluck('patient_id')->unique()->values()->all();
            $readyInvitationIds = $readyRows->pluck('availability_invitation_id')->filter()->unique()->values()->all();

            $inviteByPatient = empty($readyPatientIds)
                ? collect()
                : NotificationDelivery::where('tenant_id', $tenantId)
                    ->where('resource_type', 'patient')
                    ->whereIn('resource_id', $readyPatientIds)
                    ->where('event_type', 'appointment.availability_invitation')
                    ->orderByDesc('id')
                    ->get()
                    ->groupBy('resource_id')
                    ->map(fn ($group) => $group->first());

            $newReqByInv = empty($readyInvitationIds)
                ? collect()
                : NotificationDelivery::where('tenant_id', $tenantId)
                    ->where('resource_type', 'patient_availability_invitation')
                    ->whereIn('resource_id', $readyInvitationIds)
                    ->orderByDesc('id')
                    ->get()
                    ->groupBy('resource_id')
                    ->map(fn ($group) => $group->first());

            $appointmentRows = $appointmentRows->map(function (array $row) use ($inviteByPatient, $newReqByInv, $applyDeliveryToRow) {
                if (! $row['ready_to_schedule']) {
                    return $row;
                }
                $d1 = $inviteByPatient->get($row['patient_id']);
                $invId = $row['availability_invitation_id'] ?? null;
                $d2 = $invId ? $newReqByInv->get($invId) : null;
                $latest = ($d1 && $d2) ? ($d1->id >= $d2->id ? $d1 : $d2) : ($d1 ?? $d2);

                return $applyDeliveryToRow($row, $latest);
            });
        } elseif ($activeTab === 'all') {
            $syntheticDebtorPatientIds = $appointmentRows
                ->filter(fn (array $row) => $row['id'] < 0 && ! $row['ready_to_schedule'] && $row['outstanding_balance'] > 0)
                ->pluck('patient_id')
                ->unique()
                ->values()
                ->all();
            $debtorDeliveries = empty($syntheticDebtorPatientIds)
                ? collect()
                : NotificationDelivery::where('tenant_id', $tenantId)
                    ->where('resource_type', 'patient')
                    ->whereIn('resource_id', $syntheticDebtorPatientIds)
                    ->where('event_type', 'billing.payment_reminder')
                    ->orderByDesc('id')
                    ->get()
                    ->groupBy('resource_id')
                    ->map(fn ($group) => $group->first());

            $appointmentRows = $appointmentRows->map(
                fn (array $row) => ($row['id'] < 0 && ! $row['ready_to_schedule'] && $row['outstanding_balance'] > 0)
                    ? $applyDeliveryToRow($row, $debtorDeliveries->get($row['patient_id']))
                    : $row
            );
        }

        $validDateFrom = $this->isValidYmdDate($dateFrom) ? $dateFrom : '';
        $validDateTo = $this->isValidYmdDate($dateTo) ? $dateTo : '';
        $isExactDateFilter = $this->isValidYmdDate($dateFilter);

        $filteredAppointmentRows = $appointmentRows->filter(function (array $row) use (
            $activeTab,
            $searchQuery,
            $emailStatusFilter,
            $dateFilter,
            $isExactDateFilter,
            $validDateFrom,
            $validDateTo,
            $today
        ) {
            if ($activeTab === 'pending_confirmation' && $row['status'] !== 'pending_confirmation') {
                return false;
            }
            if ($activeTab === 'confirmed' && $row['status'] !== 'confirmed') {
                return false;
            }
            if ($activeTab === 'inactive' && ! $row['is_missed_or_inactive']) {
                return false;
            }
            if ($activeTab === 'with_balance' && $row['outstanding_balance'] <= 0) {
                return false;
            }
            if ($activeTab === 'ready_to_schedule' && ! $row['ready_to_schedule']) {
                return false;
            }
            if ($emailStatusFilter !== 'all' && $row['email_status'] !== $emailStatusFilter) {
                return false;
            }

            $rowDay = (string) ($row['appointment_day'] ?? '');
            $isDateStr = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rowDay) === 1;
            if (! in_array($activeTab, ['with_balance', 'ready_to_schedule', 'inactive'], true)) {
                if ($dateFilter !== '' && $dateFilter !== 'all') {
                    if ($dateFilter === 'today' && (! $isDateStr || $rowDay !== $today)) {
                        return false;
                    } elseif ($dateFilter === 'upcoming' && (! $isDateStr || $rowDay < $today)) {
                        return false;
                    } elseif (in_array($dateFilter, ['past_due', 'overdue', 'past'], true) && (! $isDateStr || $rowDay >= $today)) {
                        return false;
                    } elseif ($isExactDateFilter && $rowDay !== $dateFilter) {
                        return false;
                    }
                }
                if ($validDateFrom !== '' && (! $isDateStr || $rowDay < $validDateFrom)) {
                    return false;
                }
                if ($validDateTo !== '' && (! $isDateStr || $rowDay > $validDateTo)) {
                    return false;
                }
            }

            if ($searchQuery !== '') {
                $haystack = strtolower($row['patient_name'].' '.$row['patient_chart_number'].' '.$row['dentist_name'].' '.($row['notes'] ?? ''));
                if (! str_contains($haystack, strtolower($searchQuery))) {
                    return false;
                }
            }

            return true;
        })->map(function (array $row) use ($patientsById, $canViewFullContact) {
            // Decrypt contact fields strictly post-filter (PERF-02)
            $patient = $patientsById[$row['patient_id']] ?? null;
            if ($patient) {
                $email = $patient->email;
                $row['patient_email'] = $canViewFullContact ? ($email ?? null) : TransactionalEmailService::maskEmail($email);
                $row['patient_phone'] = $canViewFullContact ? ($patient->phone ?? null) : null;
            }

            return $row;
        })->values()->all();

        // 4. Part B: Clinical Follow-Ups & Recalls (`clinical_follow_ups`)
        $clinicalQuery = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->with(['patient', 'responsibleUser', 'creator', 'linkedAppointment', 'logs.actor']);

        if ($dentistFilter > 0) {
            $clinicalQuery->where('responsible_user_id', $dentistFilter);
        }

        $allClinicalFollowUps = $clinicalQuery
            ->orderBy('recommended_due_date')
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(function (ClinicalFollowUp $cf) use ($today, &$patientsById) {
                $patient = $cf->patient;
                if ($patient) {
                    $patientsById[(int) $patient->id] = $patient;
                }
                $resp = $cf->responsibleUser;
                $dueDate = $cf->recommended_due_date?->format('Y-m-d') ?? $today;
                $isActive = ! in_array($cf->status, ['completed', 'declined', 'cancelled'], true);

                $urgency = 'upcoming';
                if (! $isActive) {
                    $urgency = 'closed';
                } elseif ($dueDate < $today) {
                    $urgency = 'overdue';
                } elseif ($dueDate === $today) {
                    $urgency = 'due_today';
                }

                return [
                    'id' => (int) $cf->id,
                    'patient_id' => (int) $cf->patient_id,
                    'patient_name' => $patient ? trim("{$patient->last_name}, {$patient->first_name}") : 'Unknown Patient',
                    'patient_chart_number' => $patient?->chart_number ?? '—',
                    'patient_email' => null,
                    'patient_phone' => null,
                    'source_visit_id' => $cf->source_visit_id,
                    'source_appointment_id' => $cf->source_appointment_id,
                    'linked_appointment_id' => $cf->linked_appointment_id,
                    'responsible_user_id' => $cf->responsible_user_id,
                    'responsible_user_name' => $resp ? ($resp->role === 'doctor' ? User::formatDoctorName($resp) : trim("{$resp->first_name} {$resp->last_name}")) : 'Unassigned',
                    'followup_type' => $cf->followup_type,
                    'recommended_due_date' => $dueDate,
                    'interval_label' => $cf->interval_label,
                    'status' => $cf->status,
                    'urgency' => $urgency,
                    'notes' => $cf->notes,
                    'outcome_notes' => $cf->outcome_notes,
                    'cancellation_reason' => $cf->cancellation_reason,
                    'reminder_count' => (int) $cf->reminder_count,
                    'last_reminded_at' => ClinicTimezone::formatInstant($cf->last_reminded_at, 'M j, Y g:i A'),
                    'last_contacted_at' => ClinicTimezone::formatInstant($cf->last_contacted_at, 'M j, Y g:i A'),
                    'logs' => $cf->logs->take(10)->map(fn ($l) => [
                        'id' => (int) $l->id,
                        'action' => $l->action,
                        'from_status' => $l->from_status,
                        'to_status' => $l->to_status,
                        'notes' => $l->notes,
                        'actor_name' => $l->actor ? trim("{$l->actor->first_name} {$l->actor->last_name}") : 'System',
                        'created_at' => ClinicTimezone::formatInstant($l->created_at, 'M j, Y g:i A'),
                    ])->values()->all(),
                ];
            });

        $clinicalCounts = [
            'all' => $allClinicalFollowUps->count(),
            'due_today' => $allClinicalFollowUps->where('urgency', 'due_today')->count(),
            'overdue' => $allClinicalFollowUps->where('urgency', 'overdue')->count(),
            'upcoming' => $allClinicalFollowUps->where('urgency', 'upcoming')->count(),
            'closed' => $allClinicalFollowUps->where('urgency', 'closed')->count(),
        ];

        $filteredClinicalFollowUps = $allClinicalFollowUps->filter(function (array $item) use ($clinicalFilter, $searchQuery) {
            if ($clinicalFilter !== 'all' && $item['urgency'] !== $clinicalFilter) {
                return false;
            }
            if ($searchQuery !== '') {
                $haystack = strtolower($item['patient_name'].' '.$item['patient_chart_number'].' '.$item['responsible_user_name'].' '.($item['notes'] ?? ''));
                if (! str_contains($haystack, strtolower($searchQuery))) {
                    return false;
                }
            }

            return true;
        })->map(function (array $item) use ($patientsById, $canViewFullContact) {
            // Decrypt contact fields strictly post-filter (PERF-02)
            $patient = $patientsById[$item['patient_id']] ?? null;
            if ($patient) {
                $email = $patient->email;
                $item['patient_email'] = $canViewFullContact ? ($email ?? null) : TransactionalEmailService::maskEmail($email);
                $item['patient_phone'] = $canViewFullContact ? ($patient->phone ?? null) : null;
            }

            return $item;
        })->values()->all();

        // 5. Accessible patients for creating a new follow-up / recall directly (correlated SQL whereExists — avoids PDO bind cliff)
        $patientsQuery = Patient::where('patients.tenant_id', $tenantId);
        if ($actorRole === 'doctor') {
            $doctorUserId = (int) $user->id;
            $patientsQuery->where(function ($q) use ($tenantId, $branchId, $doctorUserId) {
                $q->whereExists(function ($sub) use ($tenantId, $doctorUserId) {
                    $sub->selectRaw('1')
                        ->from('patient_doctor_assignments as pda')
                        ->whereColumn('pda.patient_id', 'patients.id')
                        ->where('pda.tenant_id', $tenantId)
                        ->where('pda.doctor_id', $doctorUserId)
                        ->where('pda.is_active', true);
                })->orWhereExists(function ($sub) use ($tenantId, $branchId, $doctorUserId) {
                    $sub->selectRaw('1')
                        ->from('appointments as a')
                        ->whereColumn('a.patient_id', 'patients.id')
                        ->where('a.tenant_id', $tenantId)
                        ->where('a.branch_id', $branchId)
                        ->where('a.dentist_user_id', $doctorUserId);
                })->orWhereExists(function ($sub) use ($tenantId, $branchId, $doctorUserId) {
                    $sub->selectRaw('1')
                        ->from('queue_tickets as qt')
                        ->whereColumn('qt.patient_id', 'patients.id')
                        ->where('qt.tenant_id', $tenantId)
                        ->where('qt.branch_id', $branchId)
                        ->where('qt.dentist_user_id', $doctorUserId);
                })->orWhereExists(function ($sub) use ($tenantId, $branchId, $doctorUserId) {
                    $sub->selectRaw('1')
                        ->from('patient_visits as pv')
                        ->whereColumn('pv.patient_id', 'patients.id')
                        ->where('pv.tenant_id', $tenantId)
                        ->where('pv.branch_id', $branchId)
                        ->where(function ($docQ) use ($doctorUserId) {
                            $docQ->where('pv.treating_doctor_id', $doctorUserId)
                                ->orWhere('pv.doctor_id', $doctorUserId);
                        });
                });
            });
        }

        $patients = $patientsQuery
            ->orderBy('last_name')
            ->orderBy('first_name')
            ->limit(150)
            ->get(['id', 'chart_number', 'first_name', 'last_name', 'email_ciphertext'])
            ->map(function ($p) use ($canViewFullContact) {
                $resolvedEmail = $this->emailService->resolvePatientEmail($p);

                return [
                    'id' => (int) $p->id,
                    'chart_number' => $p->chart_number,
                    'name' => trim("{$p->last_name}, {$p->first_name}"),
                    'email' => $canViewFullContact ? $resolvedEmail : TransactionalEmailService::maskEmail($resolvedEmail),
                ];
            })
            ->values()
            ->all();

        // 6. Recent Transactional Email Delivery History for this tenant/branch
        // Correlated SQL WHERE NOT EXISTS replaces unbounded pluck() + NOT IN (PERF-02 / DB-08)
        $emailDeliveriesQuery = NotificationDelivery::where('notification_deliveries.tenant_id', $tenantId)
            ->where('notification_deliveries.channel', 'email')
            ->where(function ($q) use ($branchId) {
                $q->where('notification_deliveries.branch_id', $branchId)
                    ->orWhereNull('notification_deliveries.branch_id');
            })
            ->whereNotExists(function ($sub) use ($tenantId, $branchId) {
                $sub->selectRaw('1')
                    ->from('appointments')
                    ->whereColumn('appointments.id', 'notification_deliveries.resource_id')
                    ->where('notification_deliveries.resource_type', 'appointment')
                    ->where('appointments.tenant_id', $tenantId)
                    ->where('appointments.branch_id', '!=', $branchId);
            })
            ->whereNotExists(function ($sub) use ($tenantId, $branchId) {
                $sub->selectRaw('1')
                    ->from('clinical_follow_ups')
                    ->whereColumn('clinical_follow_ups.id', 'notification_deliveries.resource_id')
                    ->where('notification_deliveries.resource_type', 'clinical_follow_up')
                    ->where('clinical_follow_ups.tenant_id', $tenantId)
                    ->where('clinical_follow_ups.branch_id', '!=', $branchId);
            });

        if ($isLockedDoctor) {
            $emailDeliveriesQuery->where(function ($q) use ($tenantId, $user) {
                $q->where(function ($sub) use ($tenantId, $user) {
                    $sub->where('notification_deliveries.resource_type', 'appointment')
                        ->whereExists(function ($ex) use ($tenantId, $user) {
                            $ex->selectRaw('1')
                                ->from('appointments')
                                ->whereColumn('appointments.id', 'notification_deliveries.resource_id')
                                ->where('appointments.tenant_id', $tenantId)
                                ->where('appointments.dentist_user_id', (int) $user->id);
                        });
                })->orWhere(function ($sub) use ($tenantId, $user) {
                    $sub->where('notification_deliveries.resource_type', 'clinical_follow_up')
                        ->whereExists(function ($ex) use ($tenantId, $user) {
                            $ex->selectRaw('1')
                                ->from('clinical_follow_ups')
                                ->whereColumn('clinical_follow_ups.id', 'notification_deliveries.resource_id')
                                ->where('clinical_follow_ups.tenant_id', $tenantId)
                                ->where('clinical_follow_ups.responsible_user_id', (int) $user->id);
                        });
                })->orWhere(function ($sub) use ($tenantId, $user) {
                    $sub->where('notification_deliveries.resource_type', 'patient')
                        ->where(function ($patQ) use ($tenantId, $user) {
                            $patQ->where('notification_deliveries.triggered_by_user_id', (int) $user->id)
                                ->orWhereExists(function ($ex) use ($user) {
                                    $ex->selectRaw('1')
                                        ->from('patient_doctor_assignments as pda')
                                        ->whereColumn('pda.patient_id', 'notification_deliveries.resource_id')
                                        ->where('pda.doctor_id', (int) $user->id)
                                        ->where('pda.is_active', true);
                                })
                                ->orWhereExists(function ($ex) use ($tenantId, $user) {
                                    $ex->selectRaw('1')
                                        ->from('appointments as appt')
                                        ->whereColumn('appt.patient_id', 'notification_deliveries.resource_id')
                                        ->where('appt.tenant_id', $tenantId)
                                        ->where('appt.dentist_user_id', (int) $user->id);
                                });
                        });
                });
            });
        }

        $emailDeliveries = $emailDeliveriesQuery
            ->orderByDesc('id')
            ->limit(50)
            ->get()
            ->map(fn (NotificationDelivery $nd) => [
                'id' => (int) $nd->id,
                'event_type' => $nd->event_type ?? 'notification',
                'recipient_reference' => $canViewFullContact ? $nd->recipient_reference : TransactionalEmailService::maskEmail($nd->recipient_reference),
                'subject_summary' => $nd->subject_summary ?? 'Clinic Transactional Notification',
                'resource_type' => $nd->resource_type,
                'resource_id' => $nd->resource_id,
                'status' => $nd->status,
                'delivery_outcome' => $nd->delivery_outcome ?? $nd->status,
                'provider_message_id' => $nd->provider_message_id,
                'attempt_count' => (int) $nd->attempt_count,
                'last_error' => $nd->last_error,
                'updated_at' => ClinicTimezone::formatInstant($nd->updated_at, 'M j, Y g:i A'),
            ])
            ->values()
            ->all();

        $initialInvitationId = ctype_digit((string) $request->query('invitation_id', ''))
            ? (int) $request->query('invitation_id')
            : null;
        $initialFollowupId = ctype_digit((string) $request->query('followup_id', ''))
            ? (int) $request->query('followup_id')
            : null;
        $initialAppointmentId = ctype_digit((string) $request->query('appointment_id', ''))
            ? (int) $request->query('appointment_id')
            : null;

        $deepLinkNotice = null;
        if ($initialInvitationId !== null) {
            $invRecord = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereNull('revoked_at')
                ->find($initialInvitationId);

            if (! $invRecord) {
                $deepLinkNotice = 'This availability invitation is unavailable in the active branch.';
            } elseif ($tenantCtx->getRole() === 'doctor' && ! app(\App\Domains\Notification\Services\NotificationRecipientResolver::class)->isDoctorAssignedToPatient($tenantId, $branchId, (int) $invRecord->patient_id, (int) $request->user()->id)) {
                $deepLinkNotice = 'This availability invitation is restricted to the assigned doctor.';
                $initialInvitationId = null;
            } elseif (! collect($filteredAppointmentRows)->contains(fn (array $r) => ($r['availability_invitation_id'] ?? null) === $initialInvitationId || ($r['id'] ?? null) === $initialInvitationId)) {
                $unfilteredMatch = $appointmentRows->first(
                    fn (array $r) => ($r['availability_invitation_id'] ?? null) === $initialInvitationId || ($r['id'] ?? null) === $initialInvitationId
                );
                if ($unfilteredMatch) {
                    $matchedPatient = $patientsById[$unfilteredMatch['patient_id']] ?? null;
                    if ($matchedPatient) {
                        $email = $matchedPatient->email;
                        $unfilteredMatch['patient_email'] = $canViewFullContact ? ($email ?? null) : TransactionalEmailService::maskEmail($email);
                        $unfilteredMatch['patient_phone'] = $canViewFullContact ? ($matchedPatient->phone ?? null) : null;
                    }
                    array_unshift($filteredAppointmentRows, $unfilteredMatch);
                } else {
                    $deepLinkNotice = 'This availability invitation is no longer open for scheduling.';
                }
            }
        } elseif ($initialFollowupId !== null) {
            $cfRecord = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->find($initialFollowupId);

            if (! $cfRecord) {
                $deepLinkNotice = 'Clinical follow-up record is unavailable in the active branch.';
            } elseif ($tenantCtx->getRole() === 'doctor' && $cfRecord->patient_id && ! app(\App\Domains\Notification\Services\NotificationRecipientResolver::class)->isDoctorAssignedToPatient($tenantId, $branchId, (int) $cfRecord->patient_id, (int) $request->user()->id)) {
                $deepLinkNotice = 'Clinical follow-up record is restricted to the assigned doctor.';
                $initialFollowupId = null;
            }
        } elseif ($initialAppointmentId !== null) {
            $apptExists = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('id', $initialAppointmentId)
                ->exists();
            if (! $apptExists) {
                $deepLinkNotice = 'This appointment is unavailable in the active branch.';
            }
        }

        $payload = [
            'tenant' => [
                'id' => $tenantId,
                'name' => $tenantCtx->getTenantName(),
            ],
            'branch' => [
                'id' => $branchId,
                'name' => $branchCtx->getBranchName(),
                'timezone' => $timezone,
            ],
            'activeTab' => $activeTab,
            'clinicalFilter' => $clinicalFilter,
            'dentistFilter' => $dentistFilter,
            'searchQuery' => $searchQuery,
            'emailStatusFilter' => $emailStatusFilter,
            'dateFilter' => $dateFilter,
            'filters' => [
                'date_filter' => $dateFilter,
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
                'search' => $searchQuery,
                'dentist_id' => $dentistFilter,
                'email_status' => $emailStatusFilter,
            ],
            'tabCounts' => $tabCounts,
            'clinicalCounts' => $clinicalCounts,
            'appointmentFollowUps' => $filteredAppointmentRows,
            'clinicalFollowUps' => $filteredClinicalFollowUps,
            'emailDeliveries' => $emailDeliveries,
            'dentists' => $dentists,
            'workforceUsers' => $workforceUsers,
            'patients' => $patients,
            'isReadOnly' => $isReadOnly,
            'initialSection' => in_array((string) $request->query('section', ''), ['legacy_tabs', 'clinical_recalls', 'email_log'], true)
                ? (string) $request->query('section')
                : 'legacy_tabs',
            'initialInvitationId' => $initialInvitationId,
            'initialFollowupId' => $initialFollowupId,
            'initialAppointmentId' => $initialAppointmentId,
            'deepLinkNotice' => $deepLinkNotice,
        ];

        if ($request->wantsJson()) {
            return response()->json($payload);
        }

        unset($payload['tenant'], $payload['branch']);

        return Inertia::render('FollowUp/Index', $payload);
    }

    /**
     * Create a new Clinical Follow-Up or Recall item.
     */
    public function store(Request $request): RedirectResponse|JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage', 'clinical_records.write']);

        if (! $request->has('recommended_due_date') && $request->has('due_date')) {
            $request->merge(['recommended_due_date' => $request->input('due_date')]);
        }
        if (! $request->has('responsible_user_id') && $request->has('assigned_to_user_id')) {
            $request->merge(['responsible_user_id' => $request->input('assigned_to_user_id')]);
        }
        if (! $request->has('responsible_user_id') && $request->has('dentist_id')) {
            $request->merge(['responsible_user_id' => $request->input('dentist_id')]);
        }
        if (! $request->has('source_visit_id') && $request->has('visit_id')) {
            $request->merge(['source_visit_id' => $request->input('visit_id')]);
        }
        if (! $request->has('source_appointment_id') && $request->has('appointment_id')) {
            $request->merge(['source_appointment_id' => $request->input('appointment_id')]);
        }
        if (! $request->has('notes') && $request->has('recommended_action')) {
            $request->merge(['notes' => $request->input('recommended_action')]);
        }

        $validated = $request->validate([
            'patient_id' => ['required', 'integer'],
            'followup_type' => ['required', 'string', 'in:post_treatment,treatment_plan,recall,confirmation,missed_visit,balance_followup'],
            'recommended_due_date' => ['required', 'date'],
            'interval_label' => ['nullable', 'string', 'max:60'],
            'responsible_user_id' => ['nullable', 'integer'],
            'source_visit_id' => ['nullable', 'integer'],
            'source_appointment_id' => ['nullable', 'integer'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'idempotency_key' => ['nullable', 'string', 'max:64'],
        ]);

        $patient = Patient::where('tenant_id', $tenantId)->find((int) $validated['patient_id']);
        if (! $patient) {
            return response()->json(['message' => 'Patient not found in active clinic.', 'error' => 'PATIENT_NOT_FOUND'], 404);
        }

        if (! $this->isPatientAccessibleInBranch($patient, $tenantId, $branchId, $branchCtx)) {
            return response()->json(['message' => 'Cross-branch patient follow-up creation is forbidden.', 'error' => 'CROSS_BRANCH_PATIENT_FORBIDDEN'], 403);
        }

        // Validate optional foreign references within active tenant & branch (SEC-S6-05 / API-08)
        if (! empty($validated['source_visit_id'])) {
            $visitExists = PatientVisit::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patient->id)
                ->where('id', (int) $validated['source_visit_id'])
                ->exists();
            if (! $visitExists) {
                return response()->json(['message' => 'Source clinical visit was not found in the active branch for this patient.', 'error' => 'INVALID_SOURCE_VISIT'], 422);
            }
        }

        if (! empty($validated['source_appointment_id'])) {
            $apptExists = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patient->id)
                ->where('id', (int) $validated['source_appointment_id'])
                ->exists();
            if (! $apptExists) {
                return response()->json(['message' => 'Source appointment was not found in the active branch for this patient.', 'error' => 'INVALID_SOURCE_APPOINTMENT'], 422);
            }
        }

        if (! empty($validated['responsible_user_id'])) {
            if (! $this->isValidBranchAssignee((int) $validated['responsible_user_id'], $tenantId, $branchId)) {
                return response()->json(['message' => 'Assigned user is not an active member of the current clinic branch.', 'error' => 'INVALID_RESPONSIBLE_USER'], 422);
            }
        }

        $followUp = DB::transaction(function () use ($validated, $tenantId, $branchId, $user) {
            if (! empty($validated['idempotency_key'])) {
                $existing = ClinicalFollowUp::where('tenant_id', $tenantId)
                    ->where('idempotency_key', $validated['idempotency_key'])
                    ->first();
                if ($existing) {
                    return $existing;
                }
            }

            $cf = ClinicalFollowUp::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => (int) $validated['patient_id'],
                'source_visit_id' => $validated['source_visit_id'] ?? null,
                'source_appointment_id' => $validated['source_appointment_id'] ?? null,
                'responsible_user_id' => $validated['responsible_user_id'] ?? $user->id,
                'created_by_user_id' => $user->id,
                'followup_type' => $validated['followup_type'],
                'recommended_due_date' => $validated['recommended_due_date'],
                'interval_label' => $validated['interval_label'] ?? null,
                'status' => ClinicalFollowUp::STATUS_SCHEDULED,
                'notes' => $validated['notes'] ?? null,
                'idempotency_key' => $validated['idempotency_key'] ?? null,
            ]);

            ClinicalFollowupLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'clinical_follow_up_id' => $cf->id,
                'actor_user_id' => $user->id,
                'action' => 'created',
                'from_status' => null,
                'to_status' => ClinicalFollowUp::STATUS_SCHEDULED,
                'notes' => $validated['notes'] ?? 'Follow-up created.',
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $user->id,
                action: 'followup.created',
                tenantId: $tenantId,
                resourceType: 'clinical_follow_up',
                resourceId: $cf->id,
                context: [
                    'followup_id' => $cf->id,
                    'patient_id' => $cf->patient_id,
                    'followup_type' => $cf->followup_type,
                    'recommended_due_date' => $cf->recommended_due_date?->format('Y-m-d'),
                ]
            );

            return $cf;
        });

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Clinical follow-up created successfully.',
                'follow_up' => $followUp,
            ], 201);
        }

        return redirect()->back()->with('flash', ['type' => 'success', 'message' => 'Clinical follow-up created.']);
    }

    /**
     * Transition a Clinical Follow-Up status, reassign responsible user, link an appointment, or record patient response.
     */
    public function updateStatus(Request $request, string $id): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage', 'clinical_records.write']);

        if (! $request->has('responsible_user_id') && $request->has('assigned_to_user_id')) {
            $request->merge(['responsible_user_id' => $request->input('assigned_to_user_id')]);
        }
        if (! $request->has('linked_appointment_id') && $request->has('appointment_id')) {
            $request->merge(['linked_appointment_id' => $request->input('appointment_id')]);
        }

        $validated = $request->validate([
            'status' => ['required', 'string', 'in:scheduled,contacted,awaiting_response,confirmed,completed,declined,cancelled'],
            'outcome_notes' => ['nullable', 'string', 'max:1000'],
            'cancellation_reason' => ['nullable', 'string', 'max:255'],
            'responsible_user_id' => ['nullable', 'integer'],
            'recommended_due_date' => ['nullable', 'date'],
            'linked_appointment_id' => ['nullable', 'integer'],
        ]);

        if (! empty($validated['responsible_user_id'])) {
            if (! $this->isValidBranchAssignee((int) $validated['responsible_user_id'], $tenantId, $branchId)) {
                return response()->json([
                    'message' => 'Assigned user is not an active member of the current clinic branch.',
                    'error' => 'INVALID_RESPONSIBLE_USER',
                ], 422);
            }
        }

        return DB::transaction(function () use ($id, $tenantId, $branchId, $user, $validated) {
            $followUp = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->find((int) $id);

            if (! $followUp) {
                return response()->json(['message' => 'Follow-up record not found in active branch.', 'error' => 'FOLLOWUP_NOT_FOUND'], 404);
            }

            $fromStatus = $followUp->status;
            $toStatus = $validated['status'];

            if ($toStatus === 'cancelled' && empty($validated['cancellation_reason']) && empty($validated['outcome_notes'])) {
                return response()->json([
                    'message' => 'A cancellation reason is required when cancelling a clinical follow-up.',
                    'error' => 'CANCELLATION_REASON_REQUIRED',
                ], 422);
            }

            if (! empty($validated['linked_appointment_id'])) {
                $appt = Appointment::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('patient_id', $followUp->patient_id)
                    ->find((int) $validated['linked_appointment_id']);
                if (! $appt) {
                    return response()->json([
                        'message' => 'Linked appointment was not found in the active branch for this patient.',
                        'error' => 'INVALID_LINKED_APPOINTMENT',
                    ], 422);
                }
                $followUp->linked_appointment_id = $appt->id;
            }

            $followUp->status = $toStatus;
            if (array_key_exists('outcome_notes', $validated) && $validated['outcome_notes'] !== null) {
                $followUp->outcome_notes = $validated['outcome_notes'];
            }
            if (! empty($validated['cancellation_reason'])) {
                $followUp->cancellation_reason = $validated['cancellation_reason'];
            }
            if (! empty($validated['responsible_user_id'])) {
                $followUp->responsible_user_id = (int) $validated['responsible_user_id'];
            }
            if (! empty($validated['recommended_due_date'])) {
                $followUp->recommended_due_date = $validated['recommended_due_date'];
            }

            if (in_array($toStatus, ['contacted', 'awaiting_response'], true)) {
                $followUp->last_contacted_at = now();
            }
            if (in_array($toStatus, ['confirmed', 'declined'], true)) {
                $followUp->patient_response_at = now();
            }
            if ($toStatus === 'completed') {
                $followUp->completed_at = now();
            }
            if ($toStatus === 'cancelled') {
                $followUp->cancelled_at = now();
            }

            $followUp->save();

            if (in_array($toStatus, ['completed', 'declined', 'cancelled'], true) || ! empty($followUp->linked_appointment_id)) {
                $terminalStatus = $toStatus === 'cancelled' ? 'cancelled' : 'completed';
                app(\App\Domains\Notification\Services\ActionItemService::class)->closeByResource(
                    tenantId: $tenantId,
                    resourceType: 'clinical_follow_up',
                    resourceId: (int) $followUp->id,
                    terminalStatus: $terminalStatus,
                    actorUserId: (int) $user->id,
                    note: $followUp->linked_appointment_id
                        ? "Follow-up updated ({$toStatus}) and linked to appointment #{$followUp->linked_appointment_id}."
                        : "Follow-up status changed to {$toStatus}.",
                    itemTypes: ['clinical_followup_outreach']
                );
            }

            ClinicalFollowupLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'clinical_follow_up_id' => $followUp->id,
                'actor_user_id' => $user->id,
                'action' => "status_changed_to_{$toStatus}",
                'from_status' => $fromStatus,
                'to_status' => $toStatus,
                'notes' => $validated['outcome_notes'] ?? $validated['cancellation_reason'] ?? "Updated status from {$fromStatus} to {$toStatus}.",
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $user->id,
                action: "followup.{$toStatus}",
                tenantId: $tenantId,
                resourceType: 'clinical_follow_up',
                resourceId: $followUp->id,
                context: [
                    'followup_id' => $followUp->id,
                    'from_status' => $fromStatus,
                    'to_status' => $toStatus,
                    'linked_appointment_id' => $followUp->linked_appointment_id,
                ]
            );

            return response()->json([
                'success' => true,
                'status' => $toStatus,
                'message' => "Follow-up updated to {$toStatus}.",
                'follow_up' => $followUp->fresh(),
            ]);
        });
    }

    /**
     * Alias for sendFollowUpReminder.
     */
    public function sendReminder(Request $request, string $id): JsonResponse
    {
        return $this->sendFollowUpReminder($request, $id);
    }

    /**
     * Send a follow-up reminder email for a Clinical Follow-Up record.
     */
    public function sendFollowUpReminder(Request $request, string $id): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage', 'clinical_records.write']);

        // DB-06: Lock row inside transaction, capture real $fromStatus, and dispatch before incrementing reminder_count
        // so TransactionalEmailService's ($followUp->reminder_count + 1) idempotency key does not double-increment.
        $delivery = DB::transaction(function () use ($id, $user, $tenantId, $branchId) {
            $followUp = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->with(['patient', 'responsibleUser', 'tenant', 'branch'])
                ->lockForUpdate()
                ->find((int) $id);

            if (! $followUp) {
                return null;
            }

            $fromStatus = (string) $followUp->status;
            $delivery = $this->emailService->dispatchFollowUpReminderEmail($followUp, $user->id);

            $followUp->reminder_count = (int) $followUp->reminder_count + 1;
            $followUp->last_reminded_at = now();
            if ($fromStatus === ClinicalFollowUp::STATUS_SCHEDULED) {
                $followUp->status = ClinicalFollowUp::STATUS_AWAITING_RESPONSE;
            }
            $followUp->save();

            ClinicalFollowupLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'clinical_follow_up_id' => $followUp->id,
                'actor_user_id' => $user->id,
                'action' => 'reminded',
                'from_status' => $fromStatus,
                'to_status' => $followUp->status,
                'notes' => 'Dispatched follow-up email reminder to patient.',
            ]);

            return $delivery;
        });

        if (! $delivery) {
            return response()->json(['message' => 'Follow-up record not found.', 'error' => 'FOLLOWUP_NOT_FOUND'], 404);
        }

        return response()->json([
            'success' => true,
            'message' => $delivery->status === 'failed_terminal'
                ? 'Follow-up reminder logged, but patient has no valid email address.'
                : 'Follow-up reminder email dispatched.',
            'delivery_status' => $delivery->delivery_outcome ?? $delivery->status,
            'delivery_id' => $delivery->id,
        ]);
    }

    /**
     * Retry / Send-Again an existing NotificationDelivery record.
     */
    public function retryEmailDelivery(Request $request, string $deliveryId, AppointmentTokenService $tokenService): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage', 'billing.process_payment', 'clinical_records.write']);
        $isLockedDoctor = $actorRole === 'doctor' && ! (bool) DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->where('verification_status', 'verified')
            ->value('can_supervise');

        $delivery = NotificationDelivery::where('tenant_id', $tenantId)->find((int) $deliveryId);
        if (! $delivery) {
            return response()->json(['message' => 'Delivery record not found.', 'error' => 'DELIVERY_NOT_FOUND'], 404);
        }

        if ($delivery->branch_id !== null && (int) $delivery->branch_id !== $branchId) {
            return response()->json(['message' => 'Delivery record belongs to a different branch.', 'error' => 'BRANCH_MISMATCH'], 404);
        }

        $retriedDelivery = null;

        if ($delivery->resource_type === 'appointment' && $delivery->resource_id) {
            $appt = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->find((int) $delivery->resource_id);
            if (! $appt) {
                return response()->json(['message' => 'Appointment not found in active branch.', 'error' => 'APPOINTMENT_NOT_FOUND'], 404);
            }
            if ($isLockedDoctor && (int) $appt->dentist_user_id !== (int) $user->id) {
                return response()->json(['message' => 'You are not authorized to retry notifications for another practitioner\'s appointment.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
            if ($appt->status === 'pending_confirmation') {
                $tokenData = $tokenService->createConfirmationToken($appt, $user->id);
                $retriedDelivery = $this->emailService->createAppointmentConfirmationDelivery(
                    $appt,
                    (int) $tokenData['token_id'],
                    $user->id
                );
                SendAppointmentConfirmationEmailJob::dispatch(
                    (int) $appt->id,
                    (int) $tokenData['token_id'],
                    (string) $tokenData['raw_token'],
                    $tenantId,
                    (int) $retriedDelivery->id
                );
            } else {
                $retriedDelivery = $this->emailService->dispatchAppointmentEmail(
                    $appt,
                    $delivery->event_type ?? 'appointment.reminder',
                    $user->id,
                    null,
                    [],
                    'retry:'.$delivery->id.':'.\Illuminate\Support\Str::uuid()
                );
            }
        } elseif ($delivery->resource_type === 'clinical_follow_up' && $delivery->resource_id) {
            $cf = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->find((int) $delivery->resource_id);
            if (! $cf) {
                return response()->json(['message' => 'Follow-up record not found in active branch.', 'error' => 'FOLLOWUP_NOT_FOUND'], 404);
            }
            if ($isLockedDoctor && (int) $cf->responsible_user_id !== (int) $user->id) {
                return response()->json(['message' => 'You are not authorized to retry notifications for another practitioner\'s follow-up.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
            $retriedDelivery = $this->emailService->dispatchFollowUpReminderEmail($cf, $user->id);
        } elseif ($delivery->resource_type === 'patient' && $delivery->resource_id) {
            $patient = Patient::where('tenant_id', $tenantId)->find((int) $delivery->resource_id);
            if (! $patient || ! $this->isPatientAccessibleInBranch($patient, $tenantId, $branchId, $branchCtx)) {
                return response()->json(['message' => 'Patient not found in active branch.', 'error' => 'PATIENT_NOT_FOUND'], 404);
            }
            if ($isLockedDoctor && ! $this->isPatientAssignedToDoctor($patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to retry notifications for this patient.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
            if ($delivery->event_type === 'billing.payment_reminder') {
                $ledgerBalances = $this->resolveTenantLedgerBalances($tenantId, $branchId, [(int) $patient->id]);
                $ledgerDue = (float) ($ledgerBalances[(int) $patient->id] ?? 0.0);
                $packageDue = (float) PatientPackage::where('tenant_id', $tenantId)
                    ->where(function ($q) use ($branchId) {
                        $q->where('branch_id', $branchId)->orWhereNull('branch_id');
                    })
                    ->where('patient_id', $patient->id)
                    ->where('status', 'ACTIVE')
                    ->sum('remaining_balance');
                $totalDue = round($ledgerDue + $packageDue, 2);
                if ($totalDue <= 0) {
                    return response()->json(['message' => 'Patient no longer has an outstanding balance.', 'error' => 'NO_OUTSTANDING_BALANCE'], 422);
                }
                $retriedDelivery = $this->emailService->dispatchPaymentReminderEmail($patient, $totalDue, $ledgerDue, $packageDue, $user->id, $branchId);
            } elseif ($delivery->event_type === 'appointment.availability_invitation') {
                $tokenData = $this->availabilityService->createInvitation($patient, $user->id, $tenantId, $branchId);
                $retriedDelivery = $this->emailService->dispatchAvailabilityInvitationEmail($patient, $tokenData['url'], $user->id, $branchId);
            }
        } elseif ($isLockedDoctor) {
            return response()->json(['message' => 'You are not authorized to retry this notification delivery.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
        }

        return response()->json([
            'success' => true,
            'message' => 'Notification email queued for re-delivery.',
            'delivery_id' => $retriedDelivery?->id ?? $delivery->id,
            'delivery_status' => $retriedDelivery ? ($retriedDelivery->delivery_outcome ?? $retriedDelivery->status) : 'pending',
        ]);
    }

    /**
     * Bulk resend pending appointment confirmation emails with duplicate/cooldown suppression
     * (Parity with legacy `admin_bulk_resend_pending_confirmations.php`, `LEGACY-FUP-02`).
     */
    public function bulkResendPendingConfirmations(Request $request, AppointmentTokenService $tokenService): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Subscription is in read-only mode. Bulk confirmation resend is disabled.',
            ], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage']);

        if (! $request->boolean('confirm_bulk')) {
            return response()->json([
                'success' => false,
                'error' => 'CONFIRM_BULK_REQUIRED',
                'message' => 'Bulk confirmation flag missing.',
            ], 422);
        }

        $request->validate([
            'appointment_ids' => ['nullable', 'array'],
        ]);

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = Carbon::now($timezone)->toDateString();

        $searchQuery = trim((string) ($request->input('search', $request->input('q', ''))));
        $dentistFilter = (int) ($request->input('dentist_id', $request->input('doctor_id', 0)));
        // SEC-S6-05: Lock doctor role to their own user ID so doctors cannot resend another doctor's confirmations
        if ($actorRole === 'doctor') {
            $dentistFilter = (int) $user->id;
        }

        $appointmentIds = collect($request->input('appointment_ids', []))
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        // API-01: When appointment_ids was explicitly passed and filters to empty (e.g. [] or synthetic IDs <= 0),
        // short-circuit immediately instead of falling through to up to 25 unselected branch appointments.
        if ($request->has('appointment_ids') && empty($appointmentIds)) {
            return response()->json([
                'success' => true,
                'processed' => 0,
                'sent' => 0,
                'skipped' => 0,
                'failed' => 0,
                'message' => 'No eligible pending appointments selected.',
                'batch' => [
                    'processed' => 0,
                    'sent' => 0,
                    'skipped' => 0,
                    'failed' => 0,
                    'remaining_eligible' => 0,
                ],
                'results' => [],
            ]);
        }

        $query = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'pending_confirmation')
            ->where('appointment_day', '>=', $today)
            ->with(['patient', 'dentist'])
            ->orderBy('appointment_day')
            ->orderBy('scheduled_start_at');

        if (! empty($appointmentIds)) {
            $query->whereIn('id', $appointmentIds);
        }

        if ($dentistFilter > 0) {
            $query->where('dentist_user_id', $dentistFilter);
        }

        if ($searchQuery !== '') {
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($searchQuery));
            $like = "%{$escaped}%";
            $query->where(function ($sq) use ($like) {
                $sq->whereRaw("LOWER(COALESCE(notes, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereHas('patient', function ($pq) use ($like) {
                        $pq->withoutGlobalScopes()
                            ->where(function ($pq2) use ($like) {
                                $pq2->whereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(chart_number) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(CONCAT(last_name, ', ', first_name)) LIKE ? ESCAPE '!'", [$like]);
                            });
                    })
                    ->orWhereHas('dentist', function ($dq) use ($like) {
                        $dq->where(function ($dq2) use ($like) {
                            $dq2->whereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(CONCAT(first_name, ' ', last_name)) LIKE ? ESCAPE '!'", [$like]);
                        });
                    });
            });
        }

        $totalEligible = (clone $query)->count();
        $candidates = $query->limit(25)->get();
        $remainingEligible = max(0, $totalEligible - $candidates->count());

        // API-03 / PERF-02: Preload latest confirmation token timestamps in a single query
        $candidateIds = $candidates->pluck('id')->all();
        $latestTokenTimestamps = empty($candidateIds)
            ? collect()
            : AppointmentToken::whereIn('appointment_id', $candidateIds)
                ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
                ->groupBy('appointment_id')
                ->selectRaw('appointment_id, MAX(created_at) as latest_created_at')
                ->pluck('latest_created_at', 'appointment_id');

        $results = [];
        $sent = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($candidates as $appt) {
            $resolvedEmail = $this->emailService->resolvePatientEmail($appt->patient);
            if (! $resolvedEmail) {
                $skipped++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'skipped',
                    'reason' => 'missing_patient_email',
                ];

                continue;
            }

            $latestTokenAt = $latestTokenTimestamps->get($appt->id);
            if ($latestTokenAt && Carbon::parse($latestTokenAt)->diffInSeconds(now()) < 60) {
                $skipped++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'skipped',
                    'reason' => 'resend_cooldown_active',
                ];

                continue;
            }

            try {
                $tokenData = $tokenService->createConfirmationToken($appt, $user->id);
                $confDelivery = $this->emailService->createAppointmentConfirmationDelivery(
                    $appt,
                    (int) $tokenData['token_id'],
                    $user->id
                );
                SendAppointmentConfirmationEmailJob::dispatch(
                    (int) $appt->id,
                    (int) $tokenData['token_id'],
                    (string) $tokenData['raw_token'],
                    $tenantId,
                    (int) $confDelivery->id
                );
                $sent++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'sent',
                    'reason' => 'queued',
                ];
            } catch (\Throwable) {
                $failed++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'failed',
                    'reason' => 'dispatch_exception',
                ];
            }
        }

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.bulk_resend_confirmations',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: $branchId,
            context: [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => "Bulk confirmation resend completed: {$sent} sent, {$skipped} skipped, {$failed} failed.",
            'batch' => [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ],
            'results' => $results,
        ]);
    }

    /**
     * Dispatch an availability invitation link to an inactive or missed patient (GAP-01, GAP-06).
     */
    public function sendAvailabilityInvite(Request $request): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'message' => 'Subscription is in read-only mode.',
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
            ], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage']);

        $validated = $request->validate([
            'patient_id' => ['required', 'integer'],
        ]);

        $patient = Patient::where('tenant_id', $tenantId)->find((int) $validated['patient_id']);
        if (! $patient) {
            return response()->json(['message' => 'Patient not found in active clinic.', 'error' => 'PATIENT_NOT_FOUND'], 404);
        }

        if (! $this->isPatientAccessibleInBranch($patient, $tenantId, $branchId, $branchCtx)) {
            return response()->json(['message' => 'Cross-branch patient availability invitation is forbidden.', 'error' => 'CROSS_BRANCH_PATIENT_FORBIDDEN'], 403);
        }

        // SEC-S6-05 / SEC-S7-P1-07: Doctor practitioner scoping
        if ($actorRole === 'doctor') {
            $isSupervising = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            if (! $isSupervising && ! $this->isPatientAssignedToDoctor($patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to invite patients outside your care.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
        }

        $tokenData = $this->availabilityService->createInvitation($patient, $user->id, $tenantId, $branchId);
        $invitation = $tokenData['invitation'];

        $delivery = $this->emailService->dispatchAvailabilityInvitationEmail($patient, $tokenData['url'], $user->id, $branchId);

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.availability_invited',
            tenantId: $tenantId,
            resourceType: 'patient_availability_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'patient_id' => $patient->id,
                'branch_id' => $branchId,
                'delivery_id' => $delivery->id,
                'expires_at' => $tokenData['expires_at'],
            ]
        );

        return response()->json([
            'success' => true,
            'message' => $delivery->status === 'failed_terminal'
                ? 'Availability invite logged, but patient has no valid email address.'
                : 'Availability invitation dispatched to patient.',
            'invitation_id' => (int) $invitation->id,
            'url' => $tokenData['url'],
            'delivery_id' => (int) $delivery->id,
            'delivery_status' => $delivery->delivery_outcome ?? $delivery->status,
        ]);
    }

    /**
     * Retrieve availability preferences submitted by a patient (GAP-03).
     */
    public function getAvailabilityRequest(Request $request, string $patientId): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        $patient = Patient::where('tenant_id', $tenantId)->find((int) $patientId);
        if (! $patient) {
            return response()->json(['message' => 'Patient not found in active clinic.', 'error' => 'PATIENT_NOT_FOUND'], 404);
        }

        if (! $this->isPatientAccessibleInBranch($patient, $tenantId, $branchId, $branchCtx)) {
            return response()->json(['message' => 'Cross-branch patient access is forbidden.', 'error' => 'CROSS_BRANCH_PATIENT_FORBIDDEN'], 403);
        }

        if ($actorRole === 'doctor') {
            $isSupervising = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            if (! $isSupervising && ! $this->isPatientAssignedToDoctor($patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to inspect availability for this patient.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
        }

        $invitations = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('patient_id', (int) $patientId)
            ->with(['decisionBy:id,first_name,last_name'])
            ->orderByDesc('id')
            ->limit(15)
            ->get();

        $invitation = $invitations->first();

        if (! $invitation) {
            return response()->json([
                'success' => false,
                'message' => 'No availability request found for this patient.',
                'invitation' => null,
            ], 404);
        }

        $history = $invitations->map(function (PatientAvailabilityInvitation $item): array {
            return [
                'id' => (int) $item->id,
                'version' => (int) ($item->version ?? 1),
                'status' => $item->status,
                'decision_status' => $item->decision_status,
                'decision_reason' => $item->decision_reason,
                'appointment_id' => $item->appointment_id ? (int) $item->appointment_id : null,
                'today_morning' => (bool) $item->today_morning,
                'today_afternoon' => (bool) $item->today_afternoon,
                'today_evening' => (bool) $item->today_evening,
                'preferred_dates' => $item->preferred_dates ?? [],
                'patient_notes' => $item->patient_notes,
                'submitted_at' => ClinicTimezone::formatInstant($item->submitted_at, 'M j, Y g:i A'),
                'decided_at' => ClinicTimezone::formatInstant($item->decided_at, 'M j, Y g:i A'),
                'decided_by_name' => $item->decisionBy
                    ? trim("{$item->decisionBy->first_name} {$item->decisionBy->last_name}")
                    : null,
            ];
        })->values()->all();

        return response()->json([
            'success' => true,
            'invitation' => [
                'id' => (int) $invitation->id,
                'version' => (int) ($invitation->version ?? 1),
                'patient_id' => (int) $invitation->patient_id,
                'status' => $invitation->status,
                'decision_status' => $invitation->decision_status,
                'decision_reason' => $invitation->decision_reason,
                'appointment_id' => $invitation->appointment_id ? (int) $invitation->appointment_id : null,
                'today_morning' => (bool) $invitation->today_morning,
                'today_afternoon' => (bool) $invitation->today_afternoon,
                'today_evening' => (bool) $invitation->today_evening,
                'preferred_dates' => $invitation->preferred_dates ?? [],
                'patient_notes' => $invitation->patient_notes,
                'submitted_at' => ClinicTimezone::formatInstant($invitation->submitted_at, 'M j, Y g:i A'),
                'expires_at' => ClinicTimezone::formatInstant($invitation->expires_at, 'M j, Y g:i A'),
                'reviewed_at' => ClinicTimezone::formatInstant($invitation->reviewed_at, 'M j, Y g:i A'),
                'decided_at' => ClinicTimezone::formatInstant($invitation->decided_at, 'M j, Y g:i A'),
                'is_expired' => $invitation->isExpired(),
                'history' => $history,
            ],
        ]);
    }

    /**
     * Cancel an active availability invitation (Parity with legacy cancel_availability action).
     */
    public function cancelAvailabilityRequest(Request $request, string $invitationId): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage']);

        $invitation = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $invitationId);

        if (! $invitation) {
            return response()->json(['message' => 'Availability invitation not found in active branch.', 'error' => 'INVITATION_NOT_FOUND'], 404);
        }

        if ($actorRole === 'doctor') {
            $isSupervising = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            $patient = $invitation->patient;
            if (! $isSupervising && $patient && ! $this->isPatientAssignedToDoctor($patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to cancel this availability request.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
        }

        $this->availabilityService->cancelInvitation($invitation);

        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
            ->dispatchAvailabilityEvent($invitation->fresh(), 'availability.cancelled', (int) $user->id);

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.availability_cancelled',
            tenantId: $tenantId,
            resourceType: 'patient_availability_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'invitation_id' => $invitation->id,
                'patient_id' => $invitation->patient_id,
                'branch_id' => $branchId,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Availability invitation cancelled.',
        ]);
    }

    /**
     * Decision Path 1: Confirm availability by revalidating slot/branch/doctor atomically,
     * creating a Confirmed appointment, linking it to the invitation, and dispatching confirmation email.
     */
    public function confirmAvailabilityRequest(Request $request, string $invitationId): JsonResponse
    {
        $resolved = $this->resolveAuthorizedAvailabilityInvitation(
            $request,
            (int) $invitationId,
            ['appointments.create', 'appointments.manage_status']
        );
        if ($resolved instanceof JsonResponse) {
            return $resolved;
        }

        ['tenantCtx' => $tenantCtx, 'branchCtx' => $branchCtx, 'tenantId' => $tenantId, 'branchId' => $branchId, 'user' => $user] = $resolved;

        $validated = $request->validate([
            'dentist_user_id' => ['required', 'integer'],
            'appointment_day' => ['required', 'date_format:Y-m-d'],
            'scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'selected_slot' => ['nullable', 'string', 'max:10'],
            'selected_slots' => ['nullable', 'array', 'min:1', 'max:12'],
            'selected_slots.*' => ['string', 'max:10'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:480'],
            'purpose' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $rawSlots = is_array($validated['selected_slots'] ?? null) ? array_values(array_filter($validated['selected_slots'])) : [];
        $primarySlot = ! empty($validated['selected_slot']) ? (string) $validated['selected_slot'] : ($rawSlots[0] ?? null);
        $schedulingType = $validated['scheduling_type'] ?? (($primarySlot !== null || $rawSlots !== []) ? 'fixed_one_hour' : 'open_time');
        if ($schedulingType === 'fixed_one_hour' && $primarySlot === null && $rawSlots === []) {
            return response()->json([
                'message' => 'A time slot is required for fixed-hour bookings.',
                'error' => 'SELECTED_SLOT_REQUIRED',
            ], 422);
        }

        $result = DB::transaction(function () use ($tenantId, $branchId, $invitationId, $validated, $schedulingType, $primarySlot, $rawSlots, $user, $tenantCtx, $branchCtx) {
            $locked = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->find((int) $invitationId);

            if (! $locked) {
                return response()->json(['message' => 'Availability invitation not found in active branch.', 'error' => 'INVITATION_NOT_FOUND'], 404);
            }

            if ($locked->appointment_id !== null || $locked->decision_status === PatientAvailabilityInvitation::DECISION_CONFIRMED) {
                return response()->json(['message' => 'An appointment has already been confirmed for this availability request.', 'error' => 'AVAILABILITY_ALREADY_CONFIRMED'], 409);
            }

            if (in_array($locked->status, [PatientAvailabilityInvitation::STATUS_DECLINED, PatientAvailabilityInvitation::STATUS_SUPERSEDED, PatientAvailabilityInvitation::STATUS_CANCELLED, PatientAvailabilityInvitation::STATUS_EXPIRED], true)) {
                return response()->json(['message' => 'This availability invitation is no longer active for scheduling.', 'error' => 'AVAILABILITY_NOT_ACTIONABLE'], 409);
            }

            if ($locked->submitted_at === null) {
                return response()->json(['message' => 'Patient has not submitted availability preferences yet.', 'error' => 'AVAILABILITY_NOT_SUBMITTED'], 422);
            }

            $payload = [
                'patient_id' => (int) $locked->patient_id,
                'branch_id' => $branchId,
                'dentist_user_id' => (int) $validated['dentist_user_id'],
                'appointment_day' => $validated['appointment_day'],
                'scheduling_type' => $schedulingType,
                'selected_slot' => $primarySlot,
                'selected_slots' => $rawSlots !== [] ? $rawSlots : null,
                'duration_minutes' => $validated['duration_minutes'] ?? null,
                'purpose' => $validated['purpose'] ?? 'Scheduled from Patient Availability Review',
                'notes' => $validated['notes'] ?? $locked->patient_notes,
                'status' => 'confirmed',
            ];

            $appointment = $schedulingType === 'open_time'
                ? app(CreateOpenTimeAppointmentAction::class)->execute($payload, $user, $tenantCtx, $branchCtx)
                : app(CreateAppointmentAction::class)->execute($payload, $user, $tenantCtx, $branchCtx);

            $locked->markConfirmedWithAppointment((int) $appointment->id, (int) $user->id, $validated['notes'] ?? null);

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                ->dispatchAvailabilityEvent($locked->fresh(), 'availability.confirmed', (int) $user->id);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'followup.availability_confirmed',
                tenantId: $tenantId,
                resourceType: 'patient_availability_invitation',
                resourceId: (int) $locked->id,
                context: [
                    'invitation_id' => $locked->id,
                    'appointment_id' => $appointment->id,
                    'patient_id' => $locked->patient_id,
                    'branch_id' => $branchId,
                ]
            );

            return [
                'appointment' => $appointment->fresh(),
                'invitation' => $locked->fresh(),
            ];
        });

        if ($result instanceof JsonResponse) {
            return $result;
        }

        return response()->json([
            'success' => true,
            'message' => 'Availability confirmed and appointment scheduled.',
            'appointment' => [
                'id' => (int) $result['appointment']->id,
                'status' => $result['appointment']->status,
                'appointment_day' => $result['appointment']->appointment_day?->format('Y-m-d'),
                'scheduled_start_at' => $result['appointment']->scheduled_start_at?->toIso8601String(),
                'scheduled_end_at' => $result['appointment']->scheduled_end_at?->toIso8601String(),
                'duration_minutes' => $result['appointment']->duration_minutes ? (int) $result['appointment']->duration_minutes : null,
            ],
            'invitation' => [
                'id' => (int) $result['invitation']->id,
                'status' => $result['invitation']->status,
                'decision_status' => $result['invitation']->decision_status,
                'appointment_id' => (int) $result['invitation']->appointment_id,
            ],
        ]);
    }

    /**
     * Decision Path 2: Decline a patient's availability submission without creating any appointment.
     */
    public function declineAvailabilityRequest(Request $request, string $invitationId): JsonResponse
    {
        $resolved = $this->resolveAuthorizedAvailabilityInvitation(
            $request,
            (int) $invitationId,
            ['appointments.manage_status', 'reminders.manage']
        );
        if ($resolved instanceof JsonResponse) {
            return $resolved;
        }

        ['tenantId' => $tenantId, 'branchId' => $branchId, 'user' => $user, 'invitation' => $invitation] = $resolved;

        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);
        $reason = trim((string) ($validated['reason'] ?? $validated['notes'] ?? ''));

        $declined = $this->availabilityService->declineInvitation(
            $invitation,
            (int) $user->id,
            $reason !== '' ? $reason : null
        );

        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
            ->dispatchAvailabilityEvent($declined, 'availability.declined', (int) $user->id);

        $delivery = $this->emailService->dispatchAvailabilityDeclinedEmail(
            $declined,
            $reason !== '' ? $reason : null,
            (int) $user->id
        );

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.availability_declined',
            tenantId: $tenantId,
            resourceType: 'patient_availability_invitation',
            resourceId: (int) $declined->id,
            context: [
                'invitation_id' => $declined->id,
                'patient_id' => $declined->patient_id,
                'branch_id' => $branchId,
                'delivery_id' => $delivery->id,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'Availability request declined and patient notified.',
            'invitation' => [
                'id' => (int) $declined->id,
                'status' => $declined->status,
                'decision_status' => $declined->decision_status,
            ],
            'delivery_id' => (int) $delivery->id,
        ]);
    }

    /**
     * Decision Path 3: Preserve prior submission history, issue a new secure link,
     * and notify the patient to submit alternative times.
     */
    public function requestNewAvailability(Request $request, string $invitationId): JsonResponse
    {
        $resolved = $this->resolveAuthorizedAvailabilityInvitation(
            $request,
            (int) $invitationId,
            ['appointments.manage_status', 'reminders.manage']
        );
        if ($resolved instanceof JsonResponse) {
            return $resolved;
        }

        ['tenantId' => $tenantId, 'branchId' => $branchId, 'user' => $user, 'invitation' => $invitation] = $resolved;

        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);
        $reason = trim((string) ($validated['reason'] ?? $validated['notes'] ?? ''));

        $issued = $this->availabilityService->requestNewAvailability(
            $invitation,
            (int) $user->id,
            $reason !== '' ? $reason : null
        );
        $newInvitation = $issued['invitation'];

        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
            ->dispatchAvailabilityEvent($issued['previous'], 'availability.superseded', (int) $user->id);

        $delivery = $this->emailService->dispatchNewAvailabilityRequestedEmail(
            $newInvitation,
            $issued['url'],
            $reason !== '' ? $reason : null,
            (int) $user->id
        );

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.availability_new_requested',
            tenantId: $tenantId,
            resourceType: 'patient_availability_invitation',
            resourceId: (int) $newInvitation->id,
            context: [
                'previous_invitation_id' => $invitation->id,
                'new_invitation_id' => $newInvitation->id,
                'version' => $newInvitation->version,
                'patient_id' => $newInvitation->patient_id,
                'branch_id' => $branchId,
                'delivery_id' => $delivery->id,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => 'New availability link dispatched to patient.',
            'invitation_id' => (int) $newInvitation->id,
            'previous_invitation_id' => (int) $invitation->id,
            'version' => (int) $newInvitation->version,
            'url' => $issued['url'],
            'delivery_id' => (int) $delivery->id,
        ]);
    }

    /**
     * Shared guard for availability decision endpoints (subscription, capability, branch, and practitioner scoping).
     *
     * @param  list<string>  $requiredCapabilities
     * @return JsonResponse|array{tenantCtx: TenantContext, branchCtx: BranchContext, tenantId: int, branchId: int, user: User, invitation: PatientAvailabilityInvitation}
     */
    private function resolveAuthorizedAvailabilityInvitation(
        Request $request,
        int $invitationId,
        array $requiredCapabilities
    ): JsonResponse|array {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, $requiredCapabilities);

        $invitation = PatientAvailabilityInvitation::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->with('patient')
            ->find($invitationId);

        if (! $invitation) {
            return response()->json(['message' => 'Availability invitation not found in active branch.', 'error' => 'INVITATION_NOT_FOUND'], 404);
        }

        if ($actorRole === 'doctor') {
            $isSupervising = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            if (! $isSupervising && $invitation->patient && ! $this->isPatientAssignedToDoctor($invitation->patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to act on this patient availability request.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
        }

        return [
            'tenantCtx' => $tenantCtx,
            'branchCtx' => $branchCtx,
            'tenantId' => $tenantId,
            'branchId' => $branchId,
            'user' => $user,
            'invitation' => $invitation,
        ];
    }

    /**
     * Dispatch an outstanding balance payment reminder email (GAP-05).
     */
    public function sendPaymentReminder(Request $request): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json(['message' => 'Subscription is in read-only mode.', 'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY'], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['billing.write', 'billing.process_payment']);

        $validated = $request->validate([
            'patient_id' => ['required', 'integer'],
        ]);

        $patientId = (int) $validated['patient_id'];
        $patient = Patient::where('tenant_id', $tenantId)->find($patientId);
        if (! $patient) {
            return response()->json(['message' => 'Patient not found in active clinic.', 'error' => 'PATIENT_NOT_FOUND'], 404);
        }

        if (! $this->isPatientAccessibleInBranch($patient, $tenantId, $branchId, $branchCtx)) {
            return response()->json(['message' => 'Cross-branch patient payment reminder is forbidden.', 'error' => 'CROSS_BRANCH_PATIENT_FORBIDDEN'], 403);
        }

        if ($actorRole === 'doctor') {
            $isSupervising = (bool) DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->value('can_supervise');

            if (! $isSupervising && ! $this->isPatientAssignedToDoctor($patient, (int) $user->id, $tenantId, $branchId)) {
                return response()->json(['message' => 'You are not authorized to send payment reminders to this patient.', 'error' => 'FORBIDDEN_HORIZONTAL_ACCESS'], 403);
            }
        }

        // Compute balances for this patient in this branch
        $ledgerBalances = $this->resolveTenantLedgerBalances($tenantId, $branchId, [$patientId]);
        $ledgerBalance = (float) ($ledgerBalances[$patientId] ?? 0.0);

        $packageBalance = (float) PatientPackage::where('tenant_id', $tenantId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->where('patient_id', $patientId)
            ->where('status', 'ACTIVE')
            ->sum('remaining_balance');

        $totalBalance = round($ledgerBalance + $packageBalance, 2);
        if ($totalBalance <= 0) {
            return response()->json([
                'message' => 'Patient has no outstanding balance.',
                'error' => 'NO_OUTSTANDING_BALANCE',
            ], 422);
        }

        $delivery = $this->emailService->dispatchPaymentReminderEmail(
            $patient,
            $totalBalance,
            $ledgerBalance,
            $packageBalance,
            $user->id,
            $branchId
        );

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.payment_reminder_sent',
            tenantId: $tenantId,
            resourceType: 'patient',
            resourceId: $patientId,
            context: [
                'patient_id' => $patientId,
                'branch_id' => $branchId,
                'total_balance' => $totalBalance,
                'delivery_id' => $delivery->id,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => $delivery->status === 'failed_terminal'
                ? 'Payment reminder logged, but patient has no valid email address.'
                : 'Payment reminder email dispatched.',
            'delivery_id' => $delivery->id,
            'delivery_status' => $delivery->delivery_outcome ?? $delivery->status,
        ]);
    }

    /**
     * Bulk send appointment reminders for confirmed appointments (GAP-07).
     */
    public function bulkSendAppointmentReminders(Request $request): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Subscription is in read-only mode. Bulk appointment reminders are disabled.',
            ], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage']);

        if (! $request->boolean('confirm_bulk')) {
            return response()->json([
                'success' => false,
                'error' => 'CONFIRM_BULK_REQUIRED',
                'message' => 'Bulk confirmation flag missing.',
            ], 422);
        }

        $request->validate([
            'appointment_ids' => ['nullable', 'array'],
        ]);

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = Carbon::now($timezone)->toDateString();

        $appointmentIds = collect($request->input('appointment_ids', []))
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        if ($request->has('appointment_ids') && empty($appointmentIds)) {
            return response()->json([
                'success' => true,
                'processed' => 0,
                'sent' => 0,
                'skipped' => 0,
                'failed' => 0,
                'message' => 'No eligible confirmed appointments selected.',
                'batch' => [
                    'processed' => 0,
                    'sent' => 0,
                    'skipped' => 0,
                    'failed' => 0,
                    'remaining_eligible' => 0,
                ],
                'results' => [],
            ]);
        }

        $dentistFilter = (int) $request->input('dentist_id', 0);
        if ($actorRole === 'doctor') {
            $dentistFilter = (int) $user->id;
        }

        $query = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'confirmed')
            ->where('appointment_day', '>=', $today)
            ->with(['patient', 'dentist'])
            ->orderBy('appointment_day')
            ->orderBy('scheduled_start_at');

        if (! empty($appointmentIds)) {
            $query->whereIn('id', $appointmentIds);
        }

        if ($dentistFilter > 0) {
            $query->where('dentist_user_id', $dentistFilter);
        }

        $totalEligible = (clone $query)->count();
        $candidates = $query->limit(25)->get();
        $remainingEligible = max(0, $totalEligible - $candidates->count());

        $candidateIds = $candidates->pluck('id')->all();
        $latestDeliveries = empty($candidateIds)
            ? collect()
            : NotificationDelivery::where('tenant_id', $tenantId)
                ->where('resource_type', 'appointment')
                ->whereIn('resource_id', $candidateIds)
                ->where('event_type', 'appointment.reminder')
                ->groupBy('resource_id')
                ->selectRaw('resource_id, MAX(created_at) as latest_sent_at')
                ->pluck('latest_sent_at', 'resource_id');

        $results = [];
        $sent = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($candidates as $appt) {
            $resolvedEmail = $this->emailService->resolvePatientEmail($appt->patient);
            if (! $resolvedEmail) {
                $skipped++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'skipped',
                    'reason' => 'missing_patient_email',
                ];

                continue;
            }

            $latestSentAt = $latestDeliveries->get($appt->id);
            if ($latestSentAt && Carbon::parse($latestSentAt)->diffInSeconds(now()) < 60) {
                $skipped++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'skipped',
                    'reason' => 'reminder_cooldown_active',
                ];

                continue;
            }

            try {
                $this->emailService->dispatchAppointmentEmail($appt, 'appointment.reminder', $user->id);
                $sent++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'sent',
                    'reason' => 'queued',
                ];
            } catch (\Throwable) {
                $failed++;
                $results[] = [
                    'appointment_id' => (int) $appt->id,
                    'result' => 'failed',
                    'reason' => 'dispatch_exception',
                ];
            }
        }

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.bulk_send_reminders',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: $branchId,
            context: [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => "Bulk appointment reminders completed: {$sent} sent, {$skipped} skipped, {$failed} failed.",
            'batch' => [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ],
            'results' => $results,
        ]);
    }

    /**
     * Bulk send availability invitation emails for inactive patients (GAP-07).
     */
    public function bulkSendAvailabilityInvites(Request $request): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Subscription is in read-only mode. Bulk availability invites are disabled.',
            ], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['appointments.manage_status', 'reminders.manage']);

        if (! $request->boolean('confirm_bulk')) {
            return response()->json([
                'success' => false,
                'error' => 'CONFIRM_BULK_REQUIRED',
                'message' => 'Bulk confirmation flag missing.',
            ], 422);
        }

        $request->validate([
            'patient_ids' => ['nullable', 'array'],
            'appointment_ids' => ['nullable', 'array'],
        ]);

        $rawPatientIds = collect($request->input('patient_ids', []))
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id);

        $apptIds = collect($request->input('appointment_ids', []));
        $synthPatientIds = $apptIds
            ->filter(fn ($id) => is_numeric($id) && (int) $id < 0)
            ->map(fn ($id) => abs((int) $id));

        $positiveApptIds = $apptIds
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id)
            ->values();

        $resolvedFromAppts = $positiveApptIds->isNotEmpty()
            ? Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereIn('id', $positiveApptIds)
                ->pluck('patient_id')
            : collect();

        $inputPatientIds = $rawPatientIds
            ->merge($synthPatientIds)
            ->merge($resolvedFromAppts)
            ->unique()
            ->values()
            ->all();

        if (($request->has('patient_ids') || $request->has('appointment_ids')) && empty($inputPatientIds)) {
            return response()->json([
                'success' => true,
                'processed' => 0,
                'sent' => 0,
                'skipped' => 0,
                'failed' => 0,
                'message' => 'No eligible inactive patients selected.',
                'batch' => [
                    'processed' => 0,
                    'sent' => 0,
                    'skipped' => 0,
                    'failed' => 0,
                    'remaining_eligible' => 0,
                ],
                'results' => [],
            ]);
        }

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = Carbon::now($timezone)->toDateString();

        $patientsQuery = Patient::where('patients.tenant_id', $tenantId)
            ->where(function ($bq) use ($tenantId, $branchId) {
                $bq->whereExists(function ($sub) use ($tenantId, $branchId) {
                    $sub->selectRaw('1')
                        ->from('patient_branch_assignments as pba')
                        ->whereColumn('pba.patient_id', 'patients.id')
                        ->where('pba.tenant_id', $tenantId)
                        ->where('pba.branch_id', $branchId);
                })->orWhereNotExists(function ($sub) use ($tenantId) {
                    $sub->selectRaw('1')
                        ->from('patient_branch_assignments as pba_any')
                        ->whereColumn('pba_any.patient_id', 'patients.id')
                        ->where('pba_any.tenant_id', $tenantId);
                });
            })
            ->whereDoesntHave('appointments', function ($q) use ($today) {
                $q->whereIn('status', ['pending_confirmation', 'confirmed'])
                    ->where('appointment_day', '>=', $today);
            });

        if (! empty($inputPatientIds)) {
            $patientsQuery->whereIn('id', $inputPatientIds);
        }

        $isLockedDoctor = $actorRole === 'doctor' && ! (bool) DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->where('verification_status', 'verified')
            ->value('can_supervise');

        if ($isLockedDoctor) {
            $patientsQuery->where(function ($q) use ($user, $tenantId) {
                $q->whereHas('activeDoctorAssignment', fn ($aq) => $aq->where('doctor_id', (int) $user->id))
                    ->orWhereExists(function ($sub) use ($user, $tenantId) {
                        $sub->selectRaw('1')
                            ->from('appointments')
                            ->whereColumn('appointments.patient_id', 'patients.id')
                            ->where('appointments.tenant_id', $tenantId)
                            ->where('appointments.dentist_user_id', (int) $user->id);
                    });
            });
        }

        $totalEligible = (clone $patientsQuery)->count();
        $candidates = $patientsQuery->limit(25)->get();
        $remainingEligible = max(0, $totalEligible - $candidates->count());

        $candidatePatientIds = $candidates->pluck('id')->all();
        $latestInvites = empty($candidatePatientIds)
            ? collect()
            : PatientAvailabilityInvitation::where('tenant_id', $tenantId)
                ->whereIn('patient_id', $candidatePatientIds)
                ->where('status', PatientAvailabilityInvitation::STATUS_PENDING)
                ->groupBy('patient_id')
                ->selectRaw('patient_id, MAX(created_at) as latest_invite_at')
                ->pluck('latest_invite_at', 'patient_id');

        $results = [];
        $sent = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($candidates as $patient) {
            $resolvedEmail = $this->emailService->resolvePatientEmail($patient);
            if (! $resolvedEmail) {
                $skipped++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'skipped',
                    'reason' => 'missing_patient_email',
                ];

                continue;
            }

            $latestInviteAt = $latestInvites->get($patient->id);
            if ($latestInviteAt && Carbon::parse($latestInviteAt)->diffInSeconds(now()) < 60) {
                $skipped++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'skipped',
                    'reason' => 'invite_cooldown_active',
                ];

                continue;
            }

            try {
                $tokenData = $this->availabilityService->createInvitation($patient, $user->id, $tenantId, $branchId);
                $this->emailService->dispatchAvailabilityInvitationEmail($patient, $tokenData['url'], $user->id, $branchId);
                $sent++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'sent',
                    'reason' => 'queued',
                ];
            } catch (\Throwable) {
                $failed++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'failed',
                    'reason' => 'dispatch_exception',
                ];
            }
        }

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.bulk_send_invites',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: $branchId,
            context: [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => "Bulk availability invites completed: {$sent} sent, {$skipped} skipped, {$failed} failed.",
            'batch' => [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ],
            'results' => $results,
        ]);
    }

    /**
     * Bulk send payment reminder emails for patients with outstanding balances (GAP-07).
     */
    public function bulkSendPaymentReminders(Request $request): JsonResponse
    {
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        if (! $branchCtx) {
            abort(403, 'BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();
        $user = $request->user();

        if ($this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->isReadOnlyMode()) {
            return response()->json([
                'success' => false,
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'Subscription is in read-only mode. Bulk payment reminders are disabled.',
            ], 403);
        }

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx, ['billing.write', 'billing.process_payment']);

        if (! $request->boolean('confirm_bulk')) {
            return response()->json([
                'success' => false,
                'error' => 'CONFIRM_BULK_REQUIRED',
                'message' => 'Bulk confirmation flag missing.',
            ], 422);
        }

        $request->validate([
            'patient_ids' => ['nullable', 'array'],
            'appointment_ids' => ['nullable', 'array'],
        ]);

        $rawPatientIds = collect($request->input('patient_ids', []))
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id);

        $apptIds = collect($request->input('appointment_ids', []));
        $synthPatientIds = $apptIds
            ->filter(fn ($id) => is_numeric($id) && (int) $id < 0)
            ->map(fn ($id) => abs((int) $id));

        $positiveApptIds = $apptIds
            ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
            ->map(fn ($id) => (int) $id)
            ->values();

        $resolvedFromAppts = $positiveApptIds->isNotEmpty()
            ? Appointment::where('tenant_id', $tenantId)
                ->whereIn('id', $positiveApptIds)
                ->pluck('patient_id')
            : collect();

        $inputPatientIds = $rawPatientIds
            ->merge($synthPatientIds)
            ->merge($resolvedFromAppts)
            ->unique()
            ->values()
            ->all();

        if (($request->has('patient_ids') || $request->has('appointment_ids')) && empty($inputPatientIds)) {
            return response()->json([
                'success' => true,
                'processed' => 0,
                'sent' => 0,
                'skipped' => 0,
                'failed' => 0,
                'message' => 'No eligible patients with balance selected.',
                'batch' => [
                    'processed' => 0,
                    'sent' => 0,
                    'skipped' => 0,
                    'failed' => 0,
                    'remaining_eligible' => 0,
                ],
                'results' => [],
            ]);
        }

        $isLockedDoctor = $actorRole === 'doctor' && ! (bool) DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->where('verification_status', 'verified')
            ->value('can_supervise');

        $ledgerBalances = $this->resolveTenantLedgerBalances($tenantId, $branchId);

        $packageBalances = PatientPackage::where('patient_packages.tenant_id', $tenantId)
            ->where(function ($q) use ($branchId) {
                $q->where('patient_packages.branch_id', $branchId)->orWhereNull('patient_packages.branch_id');
            })
            ->where('patient_packages.status', 'ACTIVE')
            ->where('patient_packages.remaining_balance', '>', 0)
            ->groupBy('patient_packages.patient_id')
            ->selectRaw('patient_packages.patient_id, SUM(patient_packages.remaining_balance) as total_pkg_due')
            ->pluck('total_pkg_due', 'patient_id');

        $allDebtorPatientIds = collect(array_keys($ledgerBalances))
            ->merge($packageBalances->keys())
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values();

        if (! empty($inputPatientIds)) {
            $allDebtorPatientIds = $allDebtorPatientIds->intersect($inputPatientIds)->values();
        }

        $patientsQuery = Patient::where('patients.tenant_id', $tenantId)
            ->whereIn('patients.id', $allDebtorPatientIds)
            ->where(function ($bq) use ($tenantId, $branchId) {
                $bq->whereExists(function ($sub) use ($tenantId, $branchId) {
                    $sub->selectRaw('1')
                        ->from('patient_branch_assignments as pba')
                        ->whereColumn('pba.patient_id', 'patients.id')
                        ->where('pba.tenant_id', $tenantId)
                        ->where('pba.branch_id', $branchId);
                })->orWhereNotExists(function ($sub) use ($tenantId) {
                    $sub->selectRaw('1')
                        ->from('patient_branch_assignments as pba_any')
                        ->whereColumn('pba_any.patient_id', 'patients.id')
                        ->where('pba_any.tenant_id', $tenantId);
                });
            });

        if ($isLockedDoctor) {
            $patientsQuery->where(function ($q) use ($user, $tenantId) {
                $q->whereHas('activeDoctorAssignment', fn ($aq) => $aq->where('doctor_id', (int) $user->id))
                    ->orWhereExists(function ($sub) use ($user, $tenantId) {
                        $sub->selectRaw('1')
                            ->from('invoices')
                            ->whereColumn('invoices.patient_id', 'patients.id')
                            ->where('invoices.tenant_id', $tenantId)
                            ->where('invoices.doctor_id', (int) $user->id);
                    });
            });
        }

        $totalEligible = (clone $patientsQuery)->count();
        $candidates = $patientsQuery->limit(25)->get();
        $remainingEligible = max(0, $totalEligible - $candidates->count());

        $candidatePatientIds = $candidates->pluck('id')->all();
        $deliveriesToday = empty($candidatePatientIds)
            ? collect()
            : NotificationDelivery::where('tenant_id', $tenantId)
                ->where('resource_type', 'patient')
                ->whereIn('resource_id', $candidatePatientIds)
                ->where('event_type', 'billing.payment_reminder')
                ->whereDate('created_at', now()->toDateString())
                ->pluck('resource_id')
                ->all();

        $results = [];
        $sent = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($candidates as $patient) {
            $resolvedEmail = $this->emailService->resolvePatientEmail($patient);
            if (! $resolvedEmail) {
                $skipped++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'skipped',
                    'reason' => 'missing_patient_email',
                ];

                continue;
            }

            if (in_array((int) $patient->id, $deliveriesToday, true)) {
                $skipped++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'skipped',
                    'reason' => 'daily_limit_reached',
                ];

                continue;
            }

            $ledgerDue = (float) ($ledgerBalances[$patient->id] ?? 0.0);
            $pkgDue = (float) ($packageBalances[$patient->id] ?? 0.0);
            $totalBalance = round($ledgerDue + $pkgDue, 2);

            if ($totalBalance <= 0) {
                $skipped++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'skipped',
                    'reason' => 'no_balance',
                ];

                continue;
            }

            try {
                $this->emailService->dispatchPaymentReminderEmail(
                    $patient,
                    $totalBalance,
                    $ledgerDue,
                    $pkgDue,
                    $user->id,
                    $branchId
                );
                $sent++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'sent',
                    'reason' => 'queued',
                ];
            } catch (\Throwable) {
                $failed++;
                $results[] = [
                    'patient_id' => (int) $patient->id,
                    'result' => 'failed',
                    'reason' => 'dispatch_exception',
                ];
            }
        }

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'followup.bulk_send_payment_reminders',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: $branchId,
            context: [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ]
        );

        return response()->json([
            'success' => true,
            'message' => "Bulk payment reminders completed: {$sent} sent, {$skipped} skipped, {$failed} failed.",
            'batch' => [
                'processed' => $candidates->count(),
                'sent' => $sent,
                'skipped' => $skipped,
                'failed' => $failed,
                'remaining_eligible' => $remainingEligible,
            ],
            'results' => $results,
        ]);
    }

    private function isPatientAssignedToDoctor(Patient $patient, int $doctorId, int $tenantId, int $branchId): bool
    {
        return PatientDoctorAssignment::where('patient_id', $patient->id)
            ->where('doctor_id', $doctorId)
            ->where('is_active', true)
            ->exists()
            || Appointment::where('patient_id', $patient->id)
                ->where('dentist_user_id', $doctorId)
                ->where('tenant_id', $tenantId)
                ->exists()
            || PatientVisit::where('patient_id', $patient->id)
                ->where('tenant_id', $tenantId)
                ->where(function ($q) use ($doctorId) {
                    $q->where('treating_doctor_id', $doctorId)
                        ->orWhere('doctor_id', $doctorId);
                })
                ->exists()
            || QueueTicket::where('patient_id', $patient->id)
                ->where('dentist_user_id', $doctorId)
                ->where('tenant_id', $tenantId)
                ->exists()
            || ClinicalFollowUp::where('patient_id', $patient->id)
                ->where('responsible_user_id', $doctorId)
                ->where('tenant_id', $tenantId)
                ->exists();
    }

    private function isValidYmdDate(string $value): bool
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            return false;
        }

        $parsed = Carbon::createFromFormat('Y-m-d', $value);

        return $parsed !== false && $parsed->format('Y-m-d') === $value;
    }

    private function isPatientAccessibleInBranch(
        Patient $patient,
        int $tenantId,
        int $branchId,
        ?BranchContext $branchCtx
    ): bool {
        if ($branchCtx?->isOrgAdminBypass() ?? false) {
            return true;
        }

        $assignedBranchIds = $patient->branchAssignments()
            ->withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->pluck('branch_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        return empty($assignedBranchIds) || in_array($branchId, $assignedBranchIds, true);
    }

    private function isValidBranchAssignee(int $userId, int $tenantId, int $branchId): bool
    {
        $tenantMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('status', 'active')
            ->first();

        if (! $tenantMembership) {
            return false;
        }

        if (in_array($tenantMembership->role, ['org_owner', 'admin'], true)) {
            return true;
        }

        $hasAnyBranchMemberships = BranchMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('status', 'active')
            ->exists();

        if (! $hasAnyBranchMemberships) {
            return true;
        }

        return BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $userId)
            ->where('status', 'active')
            ->exists();
    }

    /**
     * Resolve and authorize the actor's active tenant/branch membership role (`DEF-S6-01`).
     */
    private function resolveAuthorizedRole(
        ?User $user,
        int $tenantId,
        int $branchId,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx,
        array $anyRequiredCapabilities = ['appointments.view', 'reminders.view', 'clinical_records.read']
    ): string {
        if (! $user) {
            abort(403, 'UNAUTHENTICATED');
        }

        $membership = $user->getActiveTenantMembership($tenantId);
        $tenantRole = $membership?->role ?: $tenantCtx->getRole();

        if (! $tenantRole) {
            abort(403, 'TENANT_MEMBERSHIP_REQUIRED');
        }

        $branchMembership = BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->first();

        $isOrgAdmin = in_array($tenantRole, ['org_owner', 'admin'], true) || ($branchCtx?->isOrgAdminBypass() ?? false);

        if (! $branchMembership && ! $isOrgAdmin) {
            abort(403, 'ACTOR_BRANCH_MISMATCH');
        }

        $effectiveRole = $branchMembership?->role ?: $tenantRole;
        if (! in_array($effectiveRole, ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff'], true)
            && ! in_array($tenantRole, ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff'], true)) {
            abort(403, 'UNAUTHORIZED_ROLE');
        }

        if (! empty($anyRequiredCapabilities)) {
            $resolver = app(CapabilityResolver::class);
            $hasAnyCapability = false;
            foreach ($anyRequiredCapabilities as $cap) {
                if ($resolver->can($user, (string) $cap, $tenantCtx, $branchCtx)) {
                    $hasAnyCapability = true;
                    break;
                }
            }
            if (! $hasAnyCapability) {
                abort(403, 'UNAUTHORIZED_CAPABILITY: Required follow-up or communication capability is missing or revoked.');
            }
        }

        return in_array($tenantRole, ['org_owner', 'admin'], true) ? $tenantRole : $effectiveRole;
    }

    /**
     * Compute deduplicated clinical and invoice ledger liability for patients in tenant/branch.
     * Standalone invoices + max(ledger_row_balance, invoice_balance) per visit.
     *
     * @param  array<int>|null  $patientIds
     * @return array<int, float>
     */
    private function resolveTenantLedgerBalances(int $tenantId, int $branchId, ?array $patientIds = null): array
    {
        $applyBranchOrNullPatientScope = static function ($query, string $table) use ($tenantId, $branchId): void {
            $query->where("{$table}.branch_id", $branchId)
                ->orWhere(function ($nullQ) use ($tenantId, $branchId, $table) {
                    $nullQ->whereNull("{$table}.branch_id")
                        ->where(function ($assignQ) use ($tenantId, $branchId, $table) {
                            $assignQ->whereExists(function ($sub) use ($tenantId, $branchId, $table) {
                                $sub->selectRaw('1')
                                    ->from('patient_branch_assignments as pba')
                                    ->whereColumn('pba.patient_id', "{$table}.patient_id")
                                    ->where('pba.tenant_id', $tenantId)
                                    ->where('pba.branch_id', $branchId);
                            })->orWhereNotExists(function ($sub) use ($tenantId, $table) {
                                $sub->selectRaw('1')
                                    ->from('patient_branch_assignments as pba_any')
                                    ->whereColumn('pba_any.patient_id', "{$table}.patient_id")
                                    ->where('pba_any.tenant_id', $tenantId);
                            });
                        });
                });
        };

        $ledgerQ = VisitTreatmentLedger::where('visit_treatment_ledgers.tenant_id', $tenantId)
            ->where(fn ($q) => $applyBranchOrNullPatientScope($q, 'visit_treatment_ledgers'))
            ->where('visit_treatment_ledgers.is_deleted', false)
            ->where(fn ($q) => $q->whereNull('visit_treatment_ledgers.status')
                ->orWhereNotIn(\Illuminate\Support\Facades\DB::raw('LOWER(TRIM(visit_treatment_ledgers.status))'), VisitTreatmentLedger::NON_COLLECTIBLE_STATUSES));
        if ($patientIds !== null) {
            $ledgerQ->whereIn('visit_treatment_ledgers.patient_id', $patientIds);
        }
        $ledgerRows = $ledgerQ->get([
            'visit_treatment_ledgers.patient_id',
            'visit_treatment_ledgers.visit_id',
            'visit_treatment_ledgers.fee',
            'visit_treatment_ledgers.discount_amount',
            'visit_treatment_ledgers.paid_amount',
        ]);

        $invoiceQ = Invoice::where('invoices.tenant_id', $tenantId)
            ->where(fn ($q) => $applyBranchOrNullPatientScope($q, 'invoices'))
            ->where('invoices.invoice_status', 'finalized')
            ->where('invoices.balance_due', '>', 0);
        if ($patientIds !== null) {
            $invoiceQ->whereIn('invoices.patient_id', $patientIds);
        }
        $invoiceRows = $invoiceQ->get([
            'invoices.patient_id',
            'invoices.visit_id',
            'invoices.balance_due',
        ]);

        $ledgerByPatientVisit = [];
        foreach ($ledgerRows as $lr) {
            $pid = (int) $lr->patient_id;
            $vid = (int) ($lr->visit_id ?? 0);
            $bal = max(0.0, (float) $lr->fee - (float) $lr->discount_amount - (float) $lr->paid_amount);
            $ledgerByPatientVisit[$pid][$vid] = ($ledgerByPatientVisit[$pid][$vid] ?? 0.0) + $bal;
        }

        $invoiceByPatientVisit = [];
        $standaloneInvoiceByPatient = [];
        foreach ($invoiceRows as $inv) {
            $pid = (int) $inv->patient_id;
            $bal = (float) $inv->balance_due;
            if ($inv->visit_id) {
                $vid = (int) $inv->visit_id;
                $invoiceByPatientVisit[$pid][$vid] = ($invoiceByPatientVisit[$pid][$vid] ?? 0.0) + $bal;
            } else {
                $standaloneInvoiceByPatient[$pid] = ($standaloneInvoiceByPatient[$pid] ?? 0.0) + $bal;
            }
        }

        $allPids = array_unique(array_merge(
            array_keys($ledgerByPatientVisit),
            array_keys($invoiceByPatientVisit),
            array_keys($standaloneInvoiceByPatient)
        ));

        $balances = [];
        foreach ($allPids as $pid) {
            $allVids = array_unique(array_merge(
                array_keys($ledgerByPatientVisit[$pid] ?? []),
                array_keys($invoiceByPatientVisit[$pid] ?? [])
            ));
            $total = (float) ($standaloneInvoiceByPatient[$pid] ?? 0.0);
            foreach ($allVids as $vId) {
                $lVal = (float) ($ledgerByPatientVisit[$pid][$vId] ?? 0.0);
                $iVal = (float) ($invoiceByPatientVisit[$pid][$vId] ?? 0.0);
                $total += max($lVal, $iVal);
            }
            if ($total > 0) {
                $balances[$pid] = round($total, 2);
            }
        }

        return $balances;
    }
}
