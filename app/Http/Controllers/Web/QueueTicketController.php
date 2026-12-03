<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Queue\Actions\AssignAlternateDentistAction;
use App\Domains\Queue\Actions\CallQueuePatientAction;
use App\Domains\Queue\Actions\CancelQueueTicketAction;
use App\Domains\Queue\Actions\CheckInQueueTicketAction;
use App\Domains\Queue\Actions\ClaimNextQueuePatientAction;
use App\Domains\Queue\Actions\MarkQueueNoShowAction;
use App\Domains\Queue\Actions\RevertQueueTicketAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\AssignQueueDentistRequest;
use App\Http\Requests\StoreQueueTicketRequest;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class QueueTicketController extends Controller
{
    /**
     * Ensure both TenantContext and BranchContext are active before executing queue mutations.
     *
     * @return array{0: int, 1: int}
     */
    private function requireTenantAndBranch(): array
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        return [(int) $tenantContext->getTenantId(), (int) $branchContext->getBranchId()];
    }

    /**
     * Enforce non-read-only subscription and active queue entitlement before any queue mutation.
     */
    private function assertQueueWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Queue operations are disabled while the subscription is in read-only mode.');
        }

        if (! $effectiveAccess->hasFeature('queue')) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Live queue operations require a Growth or higher subscription plan.');
        }
    }

    /**
     * Enforce verified dentist standing, branch membership, and active subscription for chair operations.
     */
    private function assertVerifiedChairOperator(Request $request, int $tenantId, int $branchId): void
    {
        $this->assertQueueWriteAllowed($tenantId);

        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $tenantOperationsMode = $tenantContext?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext?->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        // In All-in-One (Solo Practice) mode, standing requirements are waived for authorized clinicians/admins (never for staff/patients)
        $actor = $request->user();
        $actorRole = strtolower((string) ($tenantContext?->getRole() ?: ($actor?->getActiveTenantMembership($tenantId)?->role ?? ($actor?->role ?? ''))));
        if ($isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            return;
        }

        $actor = $request->user();
        if (! $actor || ! $actor->isVerifiedDentist($tenantId)) {
            abort(403, 'UNVERIFIED_DENTIST: Active PRC license verification is required to call, claim, revert, or manage chair consultations.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        if ($tenantTracksBranches && ! ($branchContext?->isOrgAdminBypass() ?? false)) {
            if (! $actor->getActiveBranchMembership($tenantId, $branchId)) {
                abort(403, 'BRANCH_ACCESS_DENIED: Doctor does not hold active membership in the selected branch.');
            }
        }
    }

    /**
     * Enforce doctor self-lock and validate target practitioner standing in tenant and branch.
     */
    private function resolveAuthorizedChairDentistId(Request $request, int $tenantId, int $branchId): int
    {
        $actor = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $actorRole = strtolower((string) ($tenantContext?->getRole() ?: ($actor?->role ?? '')));
        $requestedDentistId = $request->input('dentist_user_id');

        $tenantOperationsMode = $tenantContext?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext?->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        if ($actorRole === 'doctor' && ! $isSoloPractice) {
            if ($requestedDentistId !== null && $requestedDentistId !== '' && (int) $requestedDentistId !== (int) $actor->id) {
                abort(403, 'UNAUTHORIZED_DENTIST_IMPERSONATION: A doctor may only call or claim patients for their own chair.');
            }

            $dentistUserId = (int) $actor->id;
        } else {
            $dentistUserId = (int) ($requestedDentistId ?: $actor->id);
        }

        if ($dentistUserId <= 0) {
            abort(422, 'INVALID_DENTIST: Target practitioner is invalid.');
        }

        $tenantMembershipRole = strtolower((string) TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->value('role'));

        if ($tenantMembershipRole === '') {
            abort(403, 'TENANT_ACCESS_DENIED: Target practitioner does not hold active membership in this clinic.');
        }

        $allowedPractitionerRoles = $isSoloPractice
            ? ['org_owner', 'admin', 'branch_admin', 'doctor']
            : ['doctor', 'org_owner', 'admin', 'branch_admin'];

        if (! in_array($tenantMembershipRole, $allowedPractitionerRoles, true)) {
            abort(403, 'UNAUTHORIZED_PRACTITIONER: Non-practitioner staff cannot be assigned as attending chair dentist.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        if ($tenantTracksBranches) {
            $hasBranchMembership = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->exists();

            if (! $hasBranchMembership) {
                abort(403, 'BRANCH_ACCESS_DENIED: Target practitioner does not hold active membership in the selected branch.');
            }
        }

        // In All-in-One (Solo Practice) mode, ensure verified active practitioner/admin has a dentist profile so chair sessions function
        if ($isSoloPractice) {
            DentistProfile::ensureSoloPracticeProfile($tenantId, $dentistUserId, $branchId);

            return $dentistUserId;
        }

        $hasVerifiedProfile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->where('verification_status', 'verified')
            ->exists();

        if (! $hasVerifiedProfile) {
            abort(403, 'UNVERIFIED_DENTIST: Target practitioner must hold an active verified dentist profile.');
        }

        return $dentistUserId;
    }

    /**
     * Reception check-in: Admittance to clinic queue.
     */
    public function store(
        StoreQueueTicketRequest $request,
        CheckInQueueTicketAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertQueueWriteAllowed($tenantId);

        $data = array_merge($request->validated(), [
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
        ]);

        $isWalkIn = ($data['is_walk_in'] ?? false) || ($data['queue_type'] ?? '') === 'walk_in' || empty($data['appointment_id']);
        if ($isWalkIn && empty($data['appointment_id']) && empty($data['status'])) {
            $dentistUserId = ! empty($data['dentist_user_id']) ? (int) $data['dentist_user_id'] : null;
            $actorId = (int) $request->user()->id;
            // When a doctor intakes a walk-in in DCC with "Assign to Me" ($actorId === $dentistUserId),
            // it enters their active waiting queue directly.
            // When reception or another staff intakes a walk-in (whether assigned or unassigned),
            // it enters Pending Walk-ins ('pending') awaiting doctor acceptance/claim.
            if ($dentistUserId && $actorId === $dentistUserId) {
                $data['status'] = 'waiting';
            } else {
                $data['status'] = 'pending';
            }
        }

        try {
            $result = $action->execute($data, $request->user());

            return response()->json([
                'success' => true,
                'queue_id' => $result['ticket']->id,
                'ticket_id' => $result['ticket']->id,
                'queue_code' => $result['ticket']->queue_code,
                'queue_number' => $result['ticket']->queue_number,
                'check_in_time_label' => \App\Support\ClinicTimezone::formatInstant($result['ticket']->check_in_time, 'h:i A'),
                'already_queued' => $result['already_queued'],
                'message' => $result['message'],
                'ticket' => $result['ticket']->load(['patient', 'dentist', 'scheduledDentist']),
            ], $result['already_queued'] ? 200 : 201);
        } catch (ValidationException $e) {
            throw $e;
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Assign or reassign an alternate dentist to a queue ticket.
     */
    public function assign(
        string $ticketId,
        AssignQueueDentistRequest $request,
        AssignAlternateDentistAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertQueueWriteAllowed($tenantId);

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        try {
            $updatedTicket = $action->execute(
                ticket: $ticket,
                newDentistUserId: $request->input('dentist_user_id') ? (int) $request->input('dentist_user_id') : null,
                actor: $request->user(),
                reason: $request->input('reason')
            );

            return response()->json([
                'success' => true,
                'message' => 'Dentist assignment updated successfully.',
                'ticket' => $updatedTicket->load(['patient', 'dentist', 'scheduledDentist']),
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Cancel an active waiting or pending queue ticket.
     */
    public function cancel(
        string $ticketId,
        Request $request,
        CancelQueueTicketAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertQueueWriteAllowed($tenantId);

        if (! app(CapabilityResolver::class)->can($request->user(), 'queue.manage', TenantContext::current(), BranchContext::current())) {
            abort(403, 'UNAUTHORIZED_QUEUE_ACTION: queue.manage capability is required to cancel queue tickets.');
        }

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        try {
            $cancelledTicket = $action->execute(
                ticket: $ticket,
                actor: $request->user(),
                reason: $request->input('reason')
            );

            return response()->json([
                'success' => true,
                'message' => 'Queue ticket cancelled successfully.',
                'ticket' => $cancelledTicket,
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Doctor calls the next eligible waiting patient using Legacy V1 3-tier priority.
     */
    public function callNext(
        Request $request,
        ClaimNextQueuePatientAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertVerifiedChairOperator($request, $tenantId, $branchId);

        $dentistUserId = $this->resolveAuthorizedChairDentistId($request, $tenantId, $branchId);

        try {
            $result = $action->execute(
                dentistUserId: $dentistUserId,
                tenantId: $tenantId,
                branchId: $branchId,
                actor: $request->user()
            );

            if (! $result['success'] && ! empty($result['no_patient'])) {
                return response()->json([
                    'success' => false,
                    'no_patient' => true,
                    'message' => $result['message'],
                ], 200);
            }

            return response()->json([
                'success' => true,
                'message' => "Next patient called: {$result['ticket']->patient?->first_name} ({$result['ticket']->queue_code})",
                'ticket' => $result['ticket'],
                'visit_id' => $result['visit_id'],
                'patient_id' => $result['patient_id'],
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Doctor calls a waiting patient directly into consultation ('current' / Now Serving)
     * and opens the linked PatientVisit workspace.
     */
    public function callPatient(
        string $ticketId,
        Request $request,
        CallQueuePatientAction $action
    ): JsonResponse {
        return $this->runChairTicketTransition($ticketId, $request, function ($ticket, $dentistUserId, $actor) use ($action) {
            $calledTicket = $action->execute($ticket, $dentistUserId, $actor);
            $loadedTicket = $calledTicket->load(['patient', 'dentist', 'scheduledDentist']);

            return [
                'success' => true,
                'message' => "Patient is now being served (Ticket: {$loadedTicket->queue_code}).",
                'ticket' => $loadedTicket,
                'visit_id' => $loadedTicket->visit_id ? (int) $loadedTicket->visit_id : null,
                'patient_id' => (int) $loadedTicket->patient_id,
            ];
        });
    }

    private function runChairTicketTransition(string $ticketId, Request $request, callable $callback): JsonResponse
    {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertVerifiedChairOperator($request, $tenantId, $branchId);

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        $dentistUserId = $this->resolveAuthorizedChairDentistId($request, $tenantId, $branchId);

        try {
            return response()->json($callback($ticket, $dentistUserId, $request->user()));
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Doctor accepts an unassigned walk-in ticket from DCC.
     */
    public function acceptWalkIn(
        string $ticketId,
        Request $request,
        CallQueuePatientAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertVerifiedChairOperator($request, $tenantId, $branchId);

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        $dentistUserId = $this->resolveAuthorizedChairDentistId($request, $tenantId, $branchId);

        try {
            $acceptedTicket = $action->acceptWalkIn(
                ticket: $ticket,
                dentistUserId: $dentistUserId,
                actor: $request->user()
            );

            return response()->json([
                'success' => true,
                'message' => "Walk-in ticket {$acceptedTicket->queue_code} accepted into waiting queue.",
                'ticket' => $acceptedTicket->load(['patient', 'dentist', 'scheduledDentist']),
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Doctor reverts an in-consultation ticket back to the waiting queue.
     */
    public function revert(
        string $ticketId,
        Request $request,
        RevertQueueTicketAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertVerifiedChairOperator($request, $tenantId, $branchId);

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        $actor = $request->user();
        $actorRole = strtolower((string) (TenantContext::current()?->getRole() ?: ($actor?->role ?? '')));
        if ($actorRole === 'doctor' && $ticket->dentist_user_id && (int) $ticket->dentist_user_id !== (int) $actor->id) {
            abort(403, 'UNAUTHORIZED_CHAIR_ACTION: Doctors may only revert or mark no-show on their own assigned queue tickets.');
        }

        try {
            $revertedTicket = $action->execute(
                ticket: $ticket,
                actor: $request->user(),
                reason: $request->input('reason')
            );

            return response()->json([
                'success' => true,
                'message' => "Patient returned to waiting queue (Ticket {$revertedTicket->queue_code}).",
                'ticket' => $revertedTicket->load(['patient', 'dentist', 'scheduledDentist']),
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Doctor marks an in-consultation or waiting ticket as no-show.
     */
    public function noShow(
        string $ticketId,
        Request $request,
        MarkQueueNoShowAction $action
    ): JsonResponse {
        [$tenantId, $branchId] = $this->requireTenantAndBranch();
        $this->assertVerifiedChairOperator($request, $tenantId, $branchId);

        $ticket = QueueTicket::where('id', (int) $ticketId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $ticket) {
            abort(404);
        }

        if ((int) $ticket->branch_id !== $branchId) {
            abort(403, 'Cross-branch queue ticket modification is forbidden.');
        }

        $actor = $request->user();
        $actorRole = strtolower((string) (TenantContext::current()?->getRole() ?: ($actor?->role ?? '')));
        if ($actorRole === 'doctor' && $ticket->dentist_user_id && (int) $ticket->dentist_user_id !== (int) $actor->id) {
            abort(403, 'UNAUTHORIZED_CHAIR_ACTION: Doctors may only revert or mark no-show on their own assigned queue tickets.');
        }

        try {
            $cancelledTicket = $action->execute(
                ticket: $ticket,
                actor: $request->user(),
                reason: $request->input('reason')
            );

            return response()->json([
                'success' => true,
                'message' => "Ticket {$cancelledTicket->queue_code} marked as no-show.",
                'ticket' => $cancelledTicket->load(['patient', 'dentist', 'scheduledDentist']),
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        }
    }
}
