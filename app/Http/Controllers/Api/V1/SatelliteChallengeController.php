<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Http\Controllers\Controller;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SatelliteChallengeController extends Controller
{
    public function __construct(
        private readonly SatellitePairingService $pairingService
    ) {}

    /**
     * Respond to an inbound cryptographic challenge from Central control plane.
     * Central verifies Satellite's reachability and private-key proof.
     */
    public function handle(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'deployment_uuid' => ['required', 'string'],
            'challenge_nonce' => ['required', 'string'],
            'central_kid' => ['required', 'string'],
            'central_signature' => ['required', 'string'],
            'timestamp' => ['required', 'integer'],
        ]);

        try {
            $response = $this->pairingService->handleInboundChallenge($validated);

            return response()->json($response, 200);
        } catch (DomainException $e) {
            return response()->json([
                'error' => 'CHALLENGE_VERIFICATION_FAILED',
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'error' => 'SERVER_ERROR',
                'message' => 'Internal server error during challenge verification.',
            ], 500);
        }
    }
}

