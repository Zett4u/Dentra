<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalFollowupLog;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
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
        private readonly SecurityAuditService $auditService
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
        $activeTab = (string) $request->input('tab', 'pending_confirmation');
        $clinicalFilter = (string) $request->input('clinical_filter', 'all');
        $dentistFilter = (int) $request->input('dentist_id', 0);
        $searchQuery = trim((string) $request->input('search', ''));
        $emailStatusFilter = (string) $request->input('email_status', 'all');

        // Doctor role auto-scoping unless viewing clinic-wide permitted items
        if ($actorRole === 'doctor' && ! $request->has('dentist_id')) {
            $dentistFilter = (int) $user->id;
        }

        // Can view full unmasked patient contact details (phone/email)
        $canViewFullContact = in_array($actorRole, ['admin', 'org_owner', 'branch_admin', 'staff', 'doctor'], true);

        // 1. Verified Dentists for filters and assignment
        $dentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('branch_memberships', 'branch_memberships.user_id', '=', 'users.id')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('branch_memberships.branch_id', $branchId)
            ->where('branch_memberships.status', 'active')
            ->select(['users.id', 'users.first_name', 'users.last_name', 'dentist_profiles.specialization'])
            ->get()
            ->map(fn ($d) => [
                'id' => (int) $d->id,
                'name' => User::formatDoctorName($d),
                'specialization' => $d->specialization ?? 'General Dentistry',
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

        // Preload latest email delivery per appointment
        $apptIds = $allBranchAppointments->pluck('id')->all();
        $latestDeliveriesByAppt = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('resource_type', 'appointment')
            ->whereIn('resource_id', $apptIds)
            ->orderByDesc('id')
            ->get()
            ->groupBy('resource_id')
            ->map(fn ($group) => $group->first());

        // Preload patient outstanding balances (from Invoices + PatientPackages)
        $patientIds = $allBranchAppointments->pluck('patient_id')->unique()->values()->all();
        $invoiceBalances = Invoice::where('tenant_id', $tenantId)
            ->where('invoice_status', 'finalized')
            ->where('balance_due', '>', 0)
            ->groupBy('patient_id')
            ->selectRaw('patient_id, SUM(balance_due) as total_due')
            ->pluck('total_due', 'patient_id');

        $packageBalances = PatientPackage::where('tenant_id', $tenantId)
            ->where('status', 'ACTIVE')
            ->where('remaining_balance', '>', 0)
            ->groupBy('patient_id')
            ->selectRaw('patient_id, SUM(remaining_balance) as total_pkg_due')
            ->pluck('total_pkg_due', 'patient_id');

        $appointmentRows = $allBranchAppointments->map(function (Appointment $appt) use (
            $latestDeliveriesByAppt,
            $invoiceBalances,
            $packageBalances,
            $canViewFullContact,
            $today
        ) {
            $patient = $appt->patient;
            $dentist = $appt->dentist;
            $delivery = $latestDeliveriesByAppt->get($appt->id);

            $invDue = (float) ($invoiceBalances[$appt->patient_id] ?? 0.0);
            $pkgDue = (float) ($packageBalances[$appt->patient_id] ?? 0.0);
            $outstandingBalance = round($invDue + $pkgDue, 2);

            $apptDay = $appt->appointment_day?->format('Y-m-d') ?? substr((string) $appt->scheduled_start_at, 0, 10);
            $isMissedOrInactive = in_array($appt->status, ['no_show', 'cancelled', 'needs_reschedule'], true)
                || ($appt->status === 'pending_confirmation' && $apptDay < $today);

            $emailDeliveryState = $delivery
                ? ($delivery->delivery_outcome ?? $delivery->status)
                : 'not_sent';

            return [
                'id' => (int) $appt->id,
                'patient_id' => (int) $appt->patient_id,
                'patient_name' => $patient ? trim("{$patient->last_name}, {$patient->first_name}") : 'Unknown Patient',
                'patient_chart_number' => $patient?->chart_number ?? '—',
                'patient_email' => $canViewFullContact ? ($patient?->email ?? null) : TransactionalEmailService::maskEmail($patient?->email),
                'patient_phone' => $canViewFullContact ? ($patient?->phone ?? null) : null,
                'dentist_user_id' => (int) $appt->dentist_user_id,
                'dentist_name' => User::formatDoctorName($dentist),
                'scheduling_type' => $appt->scheduling_type,
                'appointment_day' => $apptDay,
                'time_label' => $appt->scheduling_type === 'open_time'
                    ? 'Open-Time'
                    : ($appt->scheduled_start_at ? Carbon::parse($appt->scheduled_start_at)->format('h:i A') : 'TBD'),
                'status' => $appt->status,
                'revision' => (int) $appt->revision,
                'notes' => $appt->notes,
                'outstanding_balance' => $outstandingBalance,
                'is_missed_or_inactive' => $isMissedOrInactive,
                'ready_to_schedule' => in_array($appt->status, ['needs_reschedule', 'no_show'], true),
                'email_status' => $emailDeliveryState,
                'last_email_at' => $delivery?->updated_at?->format('M j, Y g:i A'),
                'last_email_error' => $delivery?->last_error,
            ];
        });

        // Also include patients with outstanding balances or ready-to-schedule who may not have a recent appointment row
        $tabCounts = [
            'all' => $appointmentRows->count(),
            'pending_confirmation' => $appointmentRows->where('status', 'pending_confirmation')->count(),
            'confirmed' => $appointmentRows->where('status', 'confirmed')->count(),
            'inactive' => $appointmentRows->where('is_missed_or_inactive', true)->count(),
            'with_balance' => $appointmentRows->where('outstanding_balance', '>', 0)->count(),
            'ready_to_schedule' => $appointmentRows->where('ready_to_schedule', true)->count(),
        ];

        $filteredAppointmentRows = $appointmentRows->filter(function (array $row) use ($activeTab, $searchQuery, $emailStatusFilter) {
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
            if ($searchQuery !== '') {
                $haystack = strtolower($row['patient_name'].' '.$row['patient_chart_number'].' '.$row['dentist_name'].' '.($row['notes'] ?? ''));
                if (! str_contains($haystack, strtolower($searchQuery))) {
                    return false;
                }
            }

            return true;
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
            ->map(function (ClinicalFollowUp $cf) use ($today, $canViewFullContact) {
                $patient = $cf->patient;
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
                    'patient_email' => $canViewFullContact ? ($patient?->email ?? null) : TransactionalEmailService::maskEmail($patient?->email),
                    'patient_phone' => $canViewFullContact ? ($patient?->phone ?? null) : null,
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
                    'last_reminded_at' => $cf->last_reminded_at?->format('M j, Y g:i A'),
                    'last_contacted_at' => $cf->last_contacted_at?->format('M j, Y g:i A'),
                    'logs' => $cf->logs->take(10)->map(fn ($l) => [
                        'id' => (int) $l->id,
                        'action' => $l->action,
                        'from_status' => $l->from_status,
                        'to_status' => $l->to_status,
                        'notes' => $l->notes,
                        'actor_name' => $l->actor ? trim("{$l->actor->first_name} {$l->actor->last_name}") : 'System',
                        'created_at' => $l->created_at?->format('M j, Y g:i A'),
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
        })->values()->all();

        // 5. Accessible patients for creating a new follow-up / recall directly
        $patientsQuery = Patient::where('tenant_id', $tenantId);
        if ($actorRole === 'doctor') {
            $assignedPatientIds = PatientDoctorAssignment::where('tenant_id', $tenantId)
                ->where('doctor_id', $user->id)
                ->where('is_active', true)
                ->pluck('patient_id')
                ->all();
            $branchApptPatientIds = $allBranchAppointments->where('dentist_user_id', $user->id)->pluck('patient_id')->all();
            $branchTicketPatientIds = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('dentist_user_id', $user->id)
                ->pluck('patient_id')
                ->all();
            $branchVisitPatientIds = PatientVisit::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where(function ($q) use ($user) {
                    $q->where('treating_doctor_id', $user->id)
                        ->orWhere('doctor_id', $user->id);
                })
                ->pluck('patient_id')
                ->all();
            $allowedPatientIds = array_values(array_unique(array_merge(
                $assignedPatientIds,
                $branchApptPatientIds,
                $branchTicketPatientIds,
                $branchVisitPatientIds
            )));
            $patientsQuery->whereIn('id', $allowedPatientIds ?: [0]);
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
        $otherBranchApptIds = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', '!=', $branchId)
            ->pluck('id')
            ->all();
        $otherBranchFollowUpIds = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->where('branch_id', '!=', $branchId)
            ->pluck('id')
            ->all();

        $emailDeliveriesQuery = NotificationDelivery::where('tenant_id', $tenantId)
            ->where('channel', 'email')
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            });

        if (! empty($otherBranchApptIds)) {
            $emailDeliveriesQuery->whereNot(function ($q) use ($otherBranchApptIds) {
                $q->where('resource_type', 'appointment')->whereIn('resource_id', $otherBranchApptIds);
            });
        }
        if (! empty($otherBranchFollowUpIds)) {
            $emailDeliveriesQuery->whereNot(function ($q) use ($otherBranchFollowUpIds) {
                $q->where('resource_type', 'clinical_follow_up')->whereIn('resource_id', $otherBranchFollowUpIds);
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
                'delivery_outcome' => $nd->delivery_outcome ?? ($nd->status === 'sent' ? 'delivered' : $nd->status),
                'provider_message_id' => $nd->provider_message_id,
                'attempt_count' => (int) $nd->attempt_count,
                'last_error' => $nd->last_error,
                'updated_at' => $nd->updated_at?->format('M j, Y g:i A'),
            ])
            ->values()
            ->all();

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
            'tabCounts' => $tabCounts,
            'clinicalCounts' => $clinicalCounts,
            'appointmentFollowUps' => $filteredAppointmentRows,
            'clinicalFollowUps' => $filteredClinicalFollowUps,
            'emailDeliveries' => $emailDeliveries,
            'dentists' => $dentists,
            'workforceUsers' => $workforceUsers,
            'patients' => $patients,
            'isReadOnly' => $isReadOnly,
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

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        if (! $request->has('recommended_due_date') && $request->has('due_date')) {
            $request->merge(['recommended_due_date' => $request->input('due_date')]);
        }
        if (! $request->has('responsible_user_id') && $request->has('dentist_id')) {
            $request->merge(['responsible_user_id' => $request->input('dentist_id')]);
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

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        $validated = $request->validate([
            'status' => ['required', 'string', 'in:scheduled,contacted,awaiting_response,confirmed,completed,declined,cancelled'],
            'outcome_notes' => ['nullable', 'string', 'max:1000'],
            'cancellation_reason' => ['nullable', 'string', 'max:255'],
            'responsible_user_id' => ['nullable', 'integer'],
            'recommended_due_date' => ['nullable', 'date'],
            'linked_appointment_id' => ['nullable', 'integer'],
        ]);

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
            if (! empty($validated['linked_appointment_id'])) {
                $appt = Appointment::where('tenant_id', $tenantId)->find((int) $validated['linked_appointment_id']);
                if ($appt) {
                    $followUp->linked_appointment_id = $appt->id;
                }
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

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        $followUp = ClinicalFollowUp::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->with(['patient', 'responsibleUser', 'tenant', 'branch'])
            ->find((int) $id);

        if (! $followUp) {
            return response()->json(['message' => 'Follow-up record not found.', 'error' => 'FOLLOWUP_NOT_FOUND'], 404);
        }

        $delivery = DB::transaction(function () use ($followUp, $user, $tenantId, $branchId) {
            $followUp->reminder_count = (int) $followUp->reminder_count + 1;
            $followUp->last_reminded_at = now();
            if ($followUp->status === ClinicalFollowUp::STATUS_SCHEDULED) {
                $followUp->status = ClinicalFollowUp::STATUS_AWAITING_RESPONSE;
            }
            $followUp->save();

            ClinicalFollowupLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'clinical_follow_up_id' => $followUp->id,
                'actor_user_id' => $user->id,
                'action' => 'reminded',
                'from_status' => 'scheduled',
                'to_status' => $followUp->status,
                'notes' => 'Dispatched follow-up email reminder to patient.',
            ]);

            return $this->emailService->dispatchFollowUpReminderEmail($followUp, $user->id);
        });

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

        $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        $delivery = NotificationDelivery::where('tenant_id', $tenantId)->find((int) $deliveryId);
        if (! $delivery) {
            return response()->json(['message' => 'Delivery record not found.', 'error' => 'DELIVERY_NOT_FOUND'], 404);
        }

        if ($delivery->branch_id !== null && (int) $delivery->branch_id !== $branchId) {
            return response()->json(['message' => 'Delivery record belongs to a different branch.', 'error' => 'BRANCH_MISMATCH'], 404);
        }

        if ($delivery->resource_type === 'appointment' && $delivery->resource_id) {
            $appt = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->find((int) $delivery->resource_id);
            if (! $appt) {
                return response()->json(['message' => 'Appointment not found in active branch.', 'error' => 'APPOINTMENT_NOT_FOUND'], 404);
            }
            if ($appt->status === 'pending_confirmation') {
                $tokenData = $tokenService->createConfirmationToken($appt, $user->id);
                SendAppointmentConfirmationEmailJob::dispatch(
                    (int) $appt->id,
                    (int) $tokenData['token_id'],
                    (string) $tokenData['raw_token'],
                    $tenantId
                );
            } else {
                $this->emailService->dispatchAppointmentEmail($appt, $delivery->event_type ?? 'appointment.reminder', $user->id);
            }
        } elseif ($delivery->resource_type === 'clinical_follow_up' && $delivery->resource_id) {
            $cf = ClinicalFollowUp::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->find((int) $delivery->resource_id);
            if (! $cf) {
                return response()->json(['message' => 'Follow-up record not found in active branch.', 'error' => 'FOLLOWUP_NOT_FOUND'], 404);
            }
            $this->emailService->dispatchFollowUpReminderEmail($cf, $user->id);
        }

        return response()->json([
            'success' => true,
            'message' => 'Notification email queued for re-delivery.',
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

        $actorRole = $this->resolveAuthorizedRole($user, $tenantId, $branchId, $tenantCtx, $branchCtx);

        if (! $request->boolean('confirm_bulk')) {
            return response()->json([
                'success' => false,
                'error' => 'CONFIRM_BULK_REQUIRED',
                'message' => 'Bulk confirmation flag missing.',
            ], 422);
        }

        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
        $today = Carbon::now($timezone)->toDateString();

        $searchQuery = trim((string) ($request->input('search', $request->input('q', ''))));
        $dentistFilter = (int) ($request->input('dentist_id', $request->input('doctor_id', 0)));
        if ($actorRole === 'doctor' && $dentistFilter === 0) {
            $dentistFilter = (int) $user->id;
        }

        $query = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'pending_confirmation')
            ->whereDate('appointment_day', '>=', $today)
            ->with(['patient', 'dentist'])
            ->orderBy('appointment_day')
            ->orderBy('scheduled_start_at');

        if ($dentistFilter > 0) {
            $query->where('dentist_user_id', $dentistFilter);
        }

        $candidates = $query->limit(25)->get();

        if ($searchQuery !== '') {
            $needle = strtolower($searchQuery);
            $candidates = $candidates->filter(function (Appointment $appt) use ($needle) {
                $patientName = $appt->patient ? "{$appt->patient->last_name}, {$appt->patient->first_name}" : '';
                $dentistName = $appt->dentist ? User::formatDoctorName($appt->dentist, '') : '';
                $haystack = strtolower($patientName . ' ' . ($appt->patient?->chart_number ?? '') . ' ' . $dentistName . ' ' . ($appt->notes ?? ''));

                return str_contains($haystack, $needle);
            })->values();
        }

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

            $latestToken = AppointmentToken::where('appointment_id', $appt->id)
                ->where('token_type', AppointmentTokenService::TOKEN_TYPE_CONFIRM)
                ->latest('created_at')
                ->first();

            if ($latestToken && $latestToken->created_at->diffInSeconds(now()) < 60) {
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
                SendAppointmentConfirmationEmailJob::dispatch(
                    (int) $appt->id,
                    (int) $tokenData['token_id'],
                    (string) $tokenData['raw_token'],
                    $tenantId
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
                'remaining_eligible' => 0,
            ],
            'results' => $results,
        ]);
    }

    /**
     * Resolve and authorize the actor's active tenant/branch membership role (`DEF-S6-01`).
     */
    private function resolveAuthorizedRole(
        ?User $user,
        int $tenantId,
        int $branchId,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx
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

        return in_array($tenantRole, ['org_owner', 'admin'], true) ? $tenantRole : $effectiveRole;
    }
}

