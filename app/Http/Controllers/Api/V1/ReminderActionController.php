<?php

namespace App\Http\Controllers\Api\V1;

use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

class ReminderActionController extends Controller
{
    public function __construct(
        private readonly ActionTokenService $actionTokenService,
        private readonly OutboxRelayService $outboxRelayService
    ) {}

    /**
     * Resolve and execute an interactive patient reminder action.
     * Enforces single-use, cryptographic validity, and version binding.
     * ZERO PHI exposed.
     */
    public function execute(string $token, Request $request): JsonResponse
    {
        try {
            // Note: In Gate 3, current appointment version is fetched from the appointments table.
            // For now, allow current version to be passed via query/header or default to token's expected version for verification.
            $currentVersion = (int) $request->input('current_version', 1);

            $validated = $this->actionTokenService->validateToken($token, $currentVersion);

            // Atomically mark token as consumed
            $this->actionTokenService->consumeToken($validated);

            // Signal the UI via Transactional Outbox (SSE)
            // Payload strictly contains IDs and status change, NEVER PHI
            $this->outboxRelayService->record(
                $validated['tenant_id'],
                "appointment.{$validated['action']}ed",
                [
                    'appointment_id' => $validated['appointment_id'],
                    'appointment_version' => $validated['appointment_version'],
                    'action' => $validated['action'],
                    'responded_at' => now()->toISOString(),
                ]
            );

            return response()->json([
                'status' => 'success',
                'action' => $validated['action'],
                'message' => "Appointment action '{$validated['action']}' processed successfully.",
            ]);
        } catch (Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 422);
        }
    }
}
