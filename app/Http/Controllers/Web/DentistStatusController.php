<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Queue\Services\DoctorStatusService;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateDentistStatusRequest;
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
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();

        $dentistUserId = (int) ($request->input('dentist_user_id') ?: $request->user()->id);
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
