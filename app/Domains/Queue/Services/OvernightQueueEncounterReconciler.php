<?php

namespace App\Domains\Queue\Services;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\VisitTreatmentLedger;
use App\Models\WalkInIntake;
use App\Scopes\TenantScope;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Idempotent clinic-day lifecycle reconciler.
 *
 * Transitions abandoned prior-day encounters cleanly to `interrupted` without completing or
 * fabricating clinical documentation, closes expired prior-day queue tickets, releases stale
 * occupied chair sessions, and moves prior-day seated/checked-in appointments to `needs_reschedule`.
 */
class OvernightQueueEncounterReconciler
{
    /** @var list<string> */
    public const ACTIVE_TICKET_STATUSES = ['pending', 'waiting', 'called', 'seated', 'current'];

    public function __construct(
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Reconcile all active branches (optionally filtered to a tenant and/or branch).
     *
     * @return array{
     *     branches_scanned: int,
     *     interrupted_visits: int,
     *     reconciled_tickets: int,
     *     released_chairs: int,
     *     updated_appointments: int,
     *     protected_active: int,
     *     findings: list<array<string, mixed>>
     * }
     */
    public function reconcileAll(
        ?int $tenantId = null,
        ?int $branchId = null,
        bool $dryRun = false,
        bool $force = false,
        int $graceMinutes = 120
    ): array {
        $branchesQuery = Branch::withoutGlobalScopes()->where('status', 'active');
        if ($tenantId) {
            $branchesQuery->where('tenant_id', $tenantId);
        }
        if ($branchId) {
            $branchesQuery->where('id', $branchId);
        }

        $branches = $branchesQuery->get();
        $tenantTimezones = Tenant::query()
            ->whereIn('id', $branches->pluck('tenant_id')->unique()->all())
            ->pluck('timezone', 'id');

        $summary = [
            'branches_scanned' => $branches->count(),
            'interrupted_visits' => 0,
            'reconciled_tickets' => 0,
            'released_chairs' => 0,
            'updated_appointments' => 0,
            'protected_active' => 0,
            'findings' => [],
        ];

        foreach ($branches as $branch) {
            $result = $this->reconcileBranch(
                branch: $branch,
                tenantTimezone: $tenantTimezones->get($branch->tenant_id),
                dryRun: $dryRun,
                force: $force,
                graceMinutes: $graceMinutes
            );

            $summary['interrupted_visits'] += $result['interrupted_visits'];
            $summary['reconciled_tickets'] += $result['reconciled_tickets'];
            $summary['released_chairs'] += $result['released_chairs'];
            $summary['updated_appointments'] += $result['updated_appointments'];
            $summary['protected_active'] += $result['protected_active'];
            foreach ($result['findings'] as $finding) {
                $summary['findings'][] = $finding;
            }
        }

        return $summary;
    }

    /**
     * Reconcile stale prior-day queue, encounter, appointment, and chair states for one branch.
     *
     * @return array{
     *     tenant_id: int,
     *     branch_id: int,
     *     today: string,
     *     timezone: string,
     *     interrupted_visits: int,
     *     reconciled_tickets: int,
     *     released_chairs: int,
     *     updated_appointments: int,
     *     protected_active: int,
     *     findings: list<array<string, mixed>>
     * }
     */
    public function reconcileBranch(
        Branch $branch,
        ?string $tenantTimezone = null,
        bool $dryRun = false,
        bool $force = false,
        int $graceMinutes = 120
    ): array {
        $tenantId = (int) $branch->tenant_id;
        $branchId = (int) $branch->id;
        $timezone = $branch->getTimezone() ?: ($tenantTimezone ?: 'Asia/Manila');
        $today = CarbonImmutable::now($timezone)->toDateString();
        $branchStartOfTodayUtc = CarbonImmutable::parse("{$today} 00:00:00", $timezone)->utc();
        $activityCutoff = CarbonImmutable::now()->subMinutes(max(0, $graceMinutes));

        $result = [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'today' => $today,
            'timezone' => $timezone,
            'interrupted_visits' => 0,
            'reconciled_tickets' => 0,
            'released_chairs' => 0,
            'updated_appointments' => 0,
            'protected_active' => 0,
            'findings' => [],
        ];

        // 1. Reconcile unfinished prior-day open encounters without finalizing or fabricating clinical data
        $staleOpenVisits = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'open')
            ->whereNull('completed_at')
            ->where(function ($q) use ($today, $branchStartOfTodayUtc) {
                $q->where('started_at', '<', $branchStartOfTodayUtc)
                    ->orWhereHas('queueTicket', function ($qt) use ($today) {
                        $qt->withoutGlobalScopes()->where('queue_date', '<', $today);
                    });
            })
            ->orderBy('id')
            ->get();

        foreach ($staleOpenVisits as $visit) {
            $ticket = $visit->queue_ticket_id
                ? QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($visit->queue_ticket_id)
                : QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('visit_id', $visit->id)->first();

            // Never interrupt an encounter linked to an active queue ticket dated today
            if ($ticket && $ticket->queue_date && $ticket->queue_date->format('Y-m-d') >= $today) {
                $result['protected_active']++;
                continue;
            }

            $chair = DentistChairSession::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('status', 'occupied')
                ->where(function ($q) use ($visit, $ticket) {
                    $q->where('visit_id', $visit->id);
                    if ($ticket) {
                        $q->orWhere('queue_ticket_id', $ticket->id);
                    }
                })
                ->first();

            if ($this->isWithinMidnightGrace($visit, $ticket, $chair, $force, $activityCutoff)) {
                $result['protected_active']++;
                continue;
            }

            $result['findings'][] = [
                'type' => 'unfinalized_visit',
                'id' => (int) $visit->id,
                'queue_code' => $ticket?->queue_code ?? '-',
                'date' => $ticket?->queue_date?->format('Y-m-d') ?? ($visit->started_at?->setTimezone($timezone)->format('Y-m-d') ?? ''),
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'status' => $visit->status,
                'issue' => 'UNFINALIZED ENCOUNTER (RECOVERABLE -> INTERRUPTED)',
            ];

            if ($dryRun) {
                $result['interrupted_visits']++;
                if ($ticket && in_array($ticket->status, self::ACTIVE_TICKET_STATUSES, true)) {
                    $result['reconciled_tickets']++;
                }
                if ($chair) {
                    $result['released_chairs']++;
                }
                continue;
            }

            $counts = $this->transitionStaleOpenVisit(
                tenantId: $tenantId,
                branchId: $branchId,
                visitId: (int) $visit->id,
                reason: 'Clinic day ended before encounter completion'
            );

            $result['interrupted_visits'] += $counts['interrupted_visits'];
            $result['reconciled_tickets'] += $counts['reconciled_tickets'];
            $result['released_chairs'] += $counts['released_chairs'];
            $result['updated_appointments'] += $counts['updated_appointments'];
        }

        // 2. Reconcile remaining stale prior-day active queue tickets (e.g. unserved waiting or orphaned current/done visits)
        $staleTickets = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('queue_date', '<', $today)
            ->whereIn('status', self::ACTIVE_TICKET_STATUSES)
            ->orderBy('id')
            ->get();

        foreach ($staleTickets as $ticket) {
            $linkedVisit = $ticket->visit_id
                ? PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($ticket->visit_id)
                : null;
            $chair = DentistChairSession::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('status', 'occupied')
                ->where('queue_ticket_id', $ticket->id)
                ->first();

            if ($linkedVisit && $linkedVisit->status === 'open' && $this->isWithinMidnightGrace($linkedVisit, $ticket, $chair, $force, $activityCutoff)) {
                $result['protected_active']++;
                continue;
            }

            $result['findings'][] = [
                'type' => 'stale_queue_ticket',
                'id' => (int) $ticket->id,
                'queue_code' => (string) $ticket->queue_code,
                'date' => $ticket->queue_date?->format('Y-m-d') ?? '',
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'status' => (string) $ticket->status,
                'issue' => $ticket->status === 'current' ? 'STALE SEATED TICKET' : 'UNSERVED WAITING TICKET (PAST DAY)',
            ];

            if ($dryRun) {
                $result['reconciled_tickets']++;
                if ($chair) {
                    $result['released_chairs']++;
                }
                continue;
            }

            $counts = $this->closeStaleTicket(
                tenantId: $tenantId,
                branchId: $branchId,
                ticketId: (int) $ticket->id,
                reason: 'Clinic day ended (expired prior-day queue ticket)'
            );

            $result['reconciled_tickets'] += $counts['reconciled_tickets'];
            $result['released_chairs'] += $counts['released_chairs'];
            $result['updated_appointments'] += $counts['updated_appointments'];
        }

        // 3. Release any remaining stale occupied chair sessions whose ticket/visit has closed or belongs to prior days
        $occupiedChairs = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'occupied')
            ->orderBy('id')
            ->get();

        foreach ($occupiedChairs as $chair) {
            if (! $this->isChairSessionStale($chair, $tenantId, $today, $branchStartOfTodayUtc, $force, $activityCutoff)) {
                continue;
            }

            $result['findings'][] = [
                'type' => 'stale_chair_session',
                'id' => (int) $chair->id,
                'queue_code' => '-',
                'date' => $chair->occupied_at?->setTimezone($timezone)->format('Y-m-d') ?? '',
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'status' => 'occupied',
                'issue' => 'STALE OCCUPIED CHAIR SESSION',
            ];

            if ($dryRun) {
                $result['released_chairs']++;
                continue;
            }

            $released = DB::transaction(function () use ($chair, $tenantId, $branchId): int {
                $lockedChair = DentistChairSession::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('id', $chair->id)
                    ->lockForUpdate()
                    ->first();

                if (! $lockedChair || $lockedChair->status !== 'occupied') {
                    return 0;
                }

                $prevVisitId = $lockedChair->visit_id;
                $prevTicketId = $lockedChair->queue_ticket_id;
                $prevPatientId = $lockedChair->patient_id;

                $lockedChair->update([
                    'status' => 'available',
                    'queue_ticket_id' => null,
                    'patient_id' => null,
                    'visit_id' => null,
                    'released_at' => now(),
                ]);

                $this->auditService->logSecurityEvent(
                    actorType: 'system',
                    actorId: 0,
                    action: 'chair.stale_session_released',
                    tenantId: $tenantId,
                    resourceType: 'dentist_chair_session',
                    resourceId: (int) $lockedChair->id,
                    context: [
                        'chair_session_id' => (int) $lockedChair->id,
                        'branch_id' => $branchId,
                        'dentist_user_id' => (int) $lockedChair->dentist_user_id,
                        'previous_visit_id' => $prevVisitId,
                        'previous_ticket_id' => $prevTicketId,
                        'previous_patient_id' => $prevPatientId,
                    ]
                );

                return 1;
            });

            $result['released_chairs'] += $released;
        }

        return $result;
    }

    /**
     * Inline recovery helper invoked before a doctor claims or calls a new patient today.
     * Ensures prior-day queue holds cleanly pause abandoned encounters as `interrupted`
     * instead of silently marking incomplete encounters or tickets as `done`.
     */
    public function reconcileStaleDoctorQueueHolds(
        int $tenantId,
        int $branchId,
        int $dentistUserId,
        string $branchToday
    ): void {
        $stalePriorTickets = QueueTicket::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('dentist_user_id', $dentistUserId)
            ->where('queue_date', '<', $branchToday)
            ->where('status', 'current')
            ->lockForUpdate()
            ->get();

        foreach ($stalePriorTickets as $staleTicket) {
            if ($staleTicket->visit_id) {
                $staleVisit = PatientVisit::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', $staleTicket->visit_id)
                    ->lockForUpdate()
                    ->first();

                if ($staleVisit && $staleVisit->status === 'open') {
                    $this->transitionVisitAndRelationsInsideLock(
                        visit: $staleVisit,
                        ticket: $staleTicket,
                        reason: 'Superseded by next clinic day queue activity before completion'
                    );
                    continue;
                }
            }

            $this->closeTicketAndRelationsInsideLock(
                ticket: $staleTicket,
                reason: 'Clinic day ended (expired prior-day queue ticket)'
            );
        }
    }

    /**
     * @return array{interrupted_visits: int, reconciled_tickets: int, released_chairs: int, updated_appointments: int}
     */
    private function transitionStaleOpenVisit(int $tenantId, int $branchId, int $visitId, string $reason): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $visitId, $reason): array {
            $lockedVisit = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('id', $visitId)
                ->lockForUpdate()
                ->first();

            if (! $lockedVisit || $lockedVisit->status !== 'open') {
                return [
                    'interrupted_visits' => 0,
                    'reconciled_tickets' => 0,
                    'released_chairs' => 0,
                    'updated_appointments' => 0,
                ];
            }

            $lockedTicket = $lockedVisit->queue_ticket_id
                ? QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('id', $lockedVisit->queue_ticket_id)->lockForUpdate()->first()
                : QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('visit_id', $lockedVisit->id)->lockForUpdate()->first();

            return $this->transitionVisitAndRelationsInsideLock($lockedVisit, $lockedTicket, $reason);
        });
    }

    /**
     * @return array{interrupted_visits: int, reconciled_tickets: int, released_chairs: int, updated_appointments: int}
     */
    private function transitionVisitAndRelationsInsideLock(PatientVisit $visit, ?QueueTicket $ticket, string $reason): array
    {
        $tenantId = (int) $visit->tenant_id;
        $branchId = (int) $visit->branch_id;

        $auditMarker = "[Interrupted: {$reason}]";
        $existingNotes = trim((string) ($visit->notes ?? ''));
        $updatedNotes = str_contains($existingNotes, $auditMarker)
            ? $existingNotes
            : trim($existingNotes.' '.$auditMarker);

        $visit->update([
            'status' => 'interrupted',
            'notes' => $updatedNotes,
        ]);

        $reconciledTickets = 0;
        if ($ticket && in_array($ticket->status, self::ACTIVE_TICKET_STATUSES, true)) {
            $ticket->update([
                'status' => 'cancelled',
                'cancelled_at' => now(),
                'cancellation_reason' => $reason,
                'revision' => ((int) $ticket->revision) + 1,
            ]);
            $reconciledTickets = 1;
        }

        $releasedChairs = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'occupied')
            ->where(function ($q) use ($visit, $ticket) {
                $q->where('visit_id', $visit->id);
                if ($ticket) {
                    $q->orWhere('queue_ticket_id', $ticket->id);
                }
            })
            ->update([
                'status' => 'available',
                'queue_ticket_id' => null,
                'patient_id' => null,
                'visit_id' => null,
                'released_at' => now(),
            ]);

        $updatedAppointments = $this->transitionStaleAppointmentIfSeatedOrCheckedIn(
            tenantId: $tenantId,
            branchId: $branchId,
            appointmentId: $visit->appointment_id ?: $ticket?->appointment_id,
            reasonCode: 'ENCOUNTER_INTERRUPTED_OVERNIGHT',
            reasonNote: "Encounter paused as incomplete/interrupted: {$reason}"
        );

        $this->auditService->logSecurityEvent(
            actorType: 'system',
            actorId: 0,
            action: 'encounter.overnight_interrupted',
            tenantId: $tenantId,
            resourceType: 'patient_visit',
            resourceId: (int) $visit->id,
            context: [
                'visit_id' => (int) $visit->id,
                'patient_id' => (int) $visit->patient_id,
                'branch_id' => $branchId,
                'queue_ticket_id' => $ticket?->id,
                'appointment_id' => $visit->appointment_id,
                'reason' => $reason,
            ]
        );

        return [
            'interrupted_visits' => 1,
            'reconciled_tickets' => $reconciledTickets,
            'released_chairs' => $releasedChairs,
            'updated_appointments' => $updatedAppointments,
        ];
    }

    /**
     * @return array{reconciled_tickets: int, released_chairs: int, updated_appointments: int}
     */
    private function closeStaleTicket(int $tenantId, int $branchId, int $ticketId, string $reason): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $ticketId, $reason): array {
            $lockedTicket = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('id', $ticketId)
                ->lockForUpdate()
                ->first();

            if (! $lockedTicket || ! in_array($lockedTicket->status, self::ACTIVE_TICKET_STATUSES, true)) {
                return [
                    'reconciled_tickets' => 0,
                    'released_chairs' => 0,
                    'updated_appointments' => 0,
                ];
            }

            return $this->closeTicketAndRelationsInsideLock($lockedTicket, $reason);
        });
    }

    /**
     * @return array{reconciled_tickets: int, released_chairs: int, updated_appointments: int}
     */
    private function closeTicketAndRelationsInsideLock(QueueTicket $ticket, string $reason): array
    {
        $tenantId = (int) $ticket->tenant_id;
        $branchId = (int) $ticket->branch_id;

        $linkedVisit = $ticket->visit_id
            ? PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($ticket->visit_id)
            : null;

        if ($linkedVisit && $linkedVisit->status === 'completed') {
            $ticket->update([
                'status' => 'done',
                'completed_time' => $linkedVisit->completed_at ?? now(),
                'revision' => ((int) $ticket->revision) + 1,
            ]);
        } else {
            $ticket->update([
                'status' => 'cancelled',
                'cancelled_at' => now(),
                'cancellation_reason' => $reason,
                'revision' => ((int) $ticket->revision) + 1,
            ]);

            if ($ticket->walk_in_intake_id) {
                WalkInIntake::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', $ticket->walk_in_intake_id)
                    ->whereIn('intake_status', ['pending_intake', 'queued'])
                    ->update(['intake_status' => 'cancelled']);
            }
        }

        $releasedChairs = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'occupied')
            ->where('queue_ticket_id', $ticket->id)
            ->update([
                'status' => 'available',
                'queue_ticket_id' => null,
                'patient_id' => null,
                'visit_id' => null,
                'released_at' => now(),
            ]);

        $updatedAppointments = 0;
        if (! $linkedVisit || $linkedVisit->status !== 'completed') {
            $updatedAppointments = $this->transitionStaleAppointmentIfSeatedOrCheckedIn(
                tenantId: $tenantId,
                branchId: $branchId,
                appointmentId: $ticket->appointment_id,
                reasonCode: 'QUEUE_EXPIRED_OVERNIGHT',
                reasonNote: $reason
            );
        }

        $this->auditService->logSecurityEvent(
            actorType: 'system',
            actorId: 0,
            action: 'queue.stale_ticket_reconciled',
            tenantId: $tenantId,
            resourceType: 'queue_ticket',
            resourceId: (int) $ticket->id,
            context: [
                'queue_ticket_id' => (int) $ticket->id,
                'queue_code' => (string) $ticket->queue_code,
                'branch_id' => $branchId,
                'new_status' => (string) $ticket->status,
                'visit_id' => $ticket->visit_id,
                'reason' => $reason,
            ]
        );

        return [
            'reconciled_tickets' => 1,
            'released_chairs' => $releasedChairs,
            'updated_appointments' => $updatedAppointments,
        ];
    }

    private function transitionStaleAppointmentIfSeatedOrCheckedIn(
        int $tenantId,
        int $branchId,
        ?int $appointmentId,
        string $reasonCode,
        string $reasonNote
    ): int {
        if (! $appointmentId) {
            return 0;
        }

        $appt = Appointment::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('id', $appointmentId)
            ->lockForUpdate()
            ->first();

        if (! $appt || ! in_array($appt->status, ['seated', 'checked_in'], true)) {
            return 0;
        }

        $fromStatus = (string) $appt->status;
        $newRevision = ((int) $appt->revision) + 1;
        $appt->update([
            'status' => 'needs_reschedule',
            'revision' => $newRevision,
        ]);

        $actorUserId = $appt->dentist_user_id
            ?: TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->value('user_id');

        if ($actorUserId) {
            AppointmentStatusHistory::withoutGlobalScope(TenantScope::class)->create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'appointment_id' => (int) $appt->id,
                'from_status' => $fromStatus,
                'to_status' => 'needs_reschedule',
                'actor_user_id' => (int) $actorUserId,
                'revision' => $newRevision,
                'reason_code' => $reasonCode,
                'notes' => $reasonNote,
                'created_at' => now(),
            ]);
        }

        $this->calendarChangePublisher->record(
            tenantId: $tenantId,
            branchId: $branchId,
            changeType: CalendarChangePublisher::RESCHEDULED,
            appointmentId: (int) $appt->id,
            revision: $newRevision,
            changeDate: $appt->appointment_day?->format('Y-m-d'),
            dentistUserId: $appt->dentist_user_id ? (int) $appt->dentist_user_id : null
        );

        return 1;
    }

    private function isWithinMidnightGrace(
        ?PatientVisit $visit,
        ?QueueTicket $ticket,
        ?DentistChairSession $chair,
        bool $force,
        CarbonImmutable $activityCutoff
    ): bool {
        if ($force || ! $visit) {
            return false;
        }

        $timestamps = array_filter([
            $visit->started_at,
            $visit->updated_at,
            $ticket?->started_at,
            $chair?->occupied_at,
            ClinicalNote::withoutGlobalScopes()
                ->where('tenant_id', $visit->tenant_id)
                ->where('visit_id', $visit->id)
                ->max('updated_at'),
            VisitTreatmentLedger::withoutGlobalScopes()
                ->where('tenant_id', $visit->tenant_id)
                ->where('visit_id', $visit->id)
                ->max('updated_at'),
        ]);

        foreach ($timestamps as $ts) {
            if (CarbonImmutable::parse($ts)->greaterThanOrEqualTo($activityCutoff)) {
                return true;
            }
        }

        return false;
    }

    private function isChairSessionStale(
        DentistChairSession $chair,
        int $tenantId,
        string $branchToday,
        CarbonImmutable $branchStartOfTodayUtc,
        bool $force,
        CarbonImmutable $activityCutoff
    ): bool {
        $ticket = $chair->queue_ticket_id
            ? QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($chair->queue_ticket_id)
            : null;
        $visit = $chair->visit_id
            ? PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($chair->visit_id)
            : null;

        if ($ticket && $ticket->queue_date && $ticket->queue_date->format('Y-m-d') >= $branchToday) {
            // Current clinic day: stale only if linked ticket/visit already finalized/closed
            if (! in_array($ticket->status, self::ACTIVE_TICKET_STATUSES, true)) {
                return true;
            }
            if ($visit && $visit->status !== 'open') {
                return true;
            }

            return false;
        }

        if ($visit && $visit->status === 'open') {
            if ($visit->started_at && $visit->started_at->greaterThanOrEqualTo($branchStartOfTodayUtc)) {
                return false;
            }
            if ($this->isWithinMidnightGrace($visit, $ticket, $chair, $force, $activityCutoff)) {
                return false;
            }

            return true;
        }

        if ($chair->occupied_at && $chair->occupied_at->greaterThanOrEqualTo($branchStartOfTodayUtc) && $ticket === null && $visit === null) {
            return false;
        }

        return true;
    }
}
