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
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\AssignQueueDentistRequest;
use App\Http\Requests\StoreQueueTicketRequest;
use App\Models\BranchMembership;
use App\Models\QueueTicket;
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
     * Enforce non-read-only subscription before any queue mutation.
     */
    private function assertQueueWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Queue operations are disabled while the subscription is in read-only mode.');
        }
    }

    /**
     * Enforce verified dentist standing, branch membership, and active subscription for chair operations.
     */
    private function assertVerifiedChairOperator(Request $request, int $tenantId, int $branchId): void
    {
        $this->assertQueueWriteAllowed($tenantId);

        $actor = $request->user();
        if (! $actor || ! $actor->isVerifiedDentist($tenantId)) {
            abort(403, 'UNVERIFIED_DENTIST: Active PRC license verification is required to call, claim, revert, or manage chair consultations.');
        }

        $branchContext = BranchContext::current();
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

        try {
            $result = $action->execute($data, $request->user());

            return response()->json([
                'success' => true,
                'queue_id' => $result['ticket']->id,
                'ticket_id' => $result['ticket']->id,
                'queue_code' => $result['ticket']->queue_code,
                'queue_number' => $result['ticket']->queue_number,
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

        $dentistUserId = (int) ($request->input('dentist_user_id') ?: $request->user()->id);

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
     * Doctor calls a waiting patient to current consultation.
     */
    public function callPatient(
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

        $dentistUserId = (int) ($request->input('dentist_user_id') ?: $request->user()->id);

        try {
            $calledTicket = $action->execute(
                ticket: $ticket,
                dentistUserId: $dentistUserId,
                actor: $request->user()
            );

            return response()->json([
                'success' => true,
                'message' => "Patient called to consultation (Ticket: {$calledTicket->queue_code}).",
                'ticket' => $calledTicket->load(['patient', 'dentist', 'scheduledDentist']),
            ]);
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

        $dentistUserId = (int) ($request->input('dentist_user_id') ?: $request->user()->id);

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
