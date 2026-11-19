<?php

namespace App\Http\Controllers\Api\V1;

use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Throwable;

class ReminderActionController extends Controller
{
    public function __construct(
        private readonly ActionTokenService $actionTokenService,
        private readonly OutboxRelayService $outboxRelayService
    ) {}

    /**
     * Resolve and execute an interactive patient reminder action.
     * Enforces single-use, cryptographic validity, and authoritative DB version binding.
     * ZERO PHI exposed.
     */
    public function execute(string $token, Request $request): JsonResponse
    {
        try {
            // SEC-S7-P0-02 / BE-DB-P1-08: Verify cryptographic token first, then load authoritative
            // Appointment.revision from DB inside a locked transaction (never trust client current_version).
            $decoded = $this->actionTokenService->verifyAndDecodeToken($token);

            $validated = DB::transaction(function () use ($token, $decoded) {
                $appointment = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $decoded['tenant_id'])
                    ->where('id', $decoded['appointment_id'])
                    ->lockForUpdate()
                    ->first();

                if (! $appointment) {
                    throw new \RuntimeException('Associated appointment could not be found.');
                }

                if ($appointment->status === 'cancelled') {
                    throw new \RuntimeException('Appointment has already been cancelled.');
                }

                $authoritativeVersion = (int) ($appointment->revision ?? 1);
                $validatedToken = $this->actionTokenService->validateToken($token, $authoritativeVersion);

                // Atomically mark token as consumed via Cache::add (prevents TOCTOU race)
                $this->actionTokenService->consumeToken($validatedToken);

                // Signal the UI via Transactional Outbox (SSE)
                // Payload strictly contains IDs and status change, NEVER PHI
                $this->outboxRelayService->record(
                    $validatedToken['tenant_id'],
                    "appointment.{$validatedToken['action']}ed",
                    [
                        'appointment_id' => $validatedToken['appointment_id'],
                        'appointment_version' => $validatedToken['appointment_version'],
                        'action' => $validatedToken['action'],
                        'responded_at' => now()->toISOString(),
                    ]
                );

                return $validatedToken;
            });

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
