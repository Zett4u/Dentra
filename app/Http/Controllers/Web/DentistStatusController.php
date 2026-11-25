<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Queue\Services\DoctorStatusService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateDentistStatusRequest;
use App\Models\Branch;
use App\Models\Tenant;
use Illuminate\Http\JsonResponse;

class DentistStatusController extends Controller
{
    /**
     * Updates doctor availability status and applies safe queue lifecycle transitions.
     */
    public function update(
        UpdateDentistStatusRequest $request,
        DoctorStatusService $service
    ): JsonResponse {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $tenantContext || ! $branchContext) {
            abort(403, 'TENANT_OR_BRANCH_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Practitioner status changes are disabled while the subscription is in read-only mode.');
        }

        $actor = $request->user();
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actor || ! $membership || ($actor->status ?? 'active') !== 'active') {
            abort(403, 'TENANT_MEMBERSHIP_REQUIRED');
        }

        $actorRole = strtolower((string) $membership->role);
        $requestedDentistId = $request->input('dentist_user_id');
        $capabilityResolver = app(CapabilityResolver::class);

        if ($actorRole === 'doctor') {
            if ($requestedDentistId !== null && $requestedDentistId !== '' && (int) $requestedDentistId !== (int) $actor->id) {
                abort(403, 'UNAUTHORIZED_DENTIST_IMPERSONATION: Doctors may only update their own chair status.');
            }
            if (! $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)) {
                abort(403, 'UNVERIFIED_DENTIST: Verified practitioner standing in this branch is required to update chair status.');
            }
            $dentistUserId = (int) $actor->id;
        } else {
            if (! $capabilityResolver->can($actor, 'queue.manage', $tenantContext, $branchContext)) {
                abort(403, 'UNAUTHORIZED_QUEUE_ACTION: queue.manage capability is required to update practitioner chair status.');
            }

            $tenantMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
            $branchMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
            $effectiveMode = ($branchMode && $branchMode !== 'inherited') ? $branchMode : $tenantMode;
            $isSoloAdminSelf = ($effectiveMode === 'solo_practice') && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

            if (! $isSoloAdminSelf && ($requestedDentistId === null || $requestedDentistId === '')) {
                abort(403, 'DENTIST_TARGET_REQUIRED: In team-based mode, please select a practitioner whose chair status is being managed.');
            }

            $dentistUserId = ($requestedDentistId !== null && $requestedDentistId !== '')
                ? (int) $requestedDentistId
                : (int) $actor->id;
        }

        $newStatus = (string) $request->input('status');
        $notes = $request->input('notes');

        try {
            $result = $service->updateStatus(
                tenantId: $tenantId,
                branchId: $branchId,
                dentistUserId: $dentistUserId,
                newStatus: $newStatus,
                actor: $request->user(),
                notes: $notes
            );

            return response()->json([
                'success' => true,
                'dentist_user_id' => $result['dentist_user_id'],
                'old_status' => $result['old_status'],
                'queue_status' => $result['new_status'],
                'message' => $result['message'],
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 422);
        } catch (\InvalidArgumentException $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 400);
        }
    }
}
