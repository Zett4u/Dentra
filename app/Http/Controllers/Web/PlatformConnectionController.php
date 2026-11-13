<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Http\Controllers\Controller;
use App\Models\SatelliteConnectionLog;
use App\Models\SatellitePairingTrust;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

class PlatformConnectionController extends Controller
{
    public function __construct(
        private readonly SatellitePairingService $pairingService
    ) {}

    /**
     * Display DENTRA Platform Connection Console.
     */
    public function index(Request $request): InertiaResponse
    {
        $trust = SatellitePairingTrust::current();

        $trustData = null;
        if ($trust) {
            $trustData = [
                'id' => $trust->id,
                'deployment_uuid' => $trust->deployment_uuid,
                'deployment_name' => $trust->deployment_name,
                'environment' => $trust->environment,
                'satellite_public_key' => $trust->satellite_public_key,
                'satellite_fingerprint' => $trust->satellite_public_key ? $this->pairingService->computeFingerprint($trust->satellite_public_key) : null,
                'has_private_key' => ! empty($trust->satellite_private_key_ciphertext),
                'central_issuer' => $trust->central_issuer,
                'central_public_key' => $trust->central_public_key,
                'central_signing_kid' => $trust->central_signing_kid,
                'central_fingerprint' => $trust->central_fingerprint,
                'pairing_status' => $trust->pairing_status,
                'last_successful_sync_at' => $trust->last_successful_sync_at?->toIso8601String(),
                'last_error_message' => $trust->last_error_message,
                'metadata' => $trust->metadata,
            ];
        }

        $logs = SatelliteConnectionLog::latest('id')
            ->limit(25)
            ->get(['id', 'event_type', 'direction', 'status', 'latency_ms', 'endpoint', 'payload_summary', 'created_at']);

        return Inertia::render('Platform/Integrations/XoftwareConnection', [
            'trust' => $trustData,
            'recentLogs' => $logs,
            'defaultIssuer' => config('services.xoftware_x.issuer', 'https://www.xoftwarex.com'),
            'appEnvironment' => config('app.env', 'staging'),
        ]);
    }

    /**
     * Generate fresh Ed25519 keypair and single-use Pairing Request.
     */
    public function generatePairingRequest(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'deployment_name' => ['nullable', 'string', 'max:128'],
            'environment' => ['nullable', 'string', 'max:32'],
        ]);

        try {
            $data = $this->pairingService->generatePairingRequest(
                deploymentName: $validated['deployment_name'] ?? null,
                environment: $validated['environment'] ?? null
            );

            return response()->json([
                'status' => 'success',
                'message' => 'New Ed25519 pairing request generated. Private key safely encrypted at rest.',
                'data' => $data,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Failed to generate pairing request: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Redeem Central Pairing Token or Central Handshake Response.
     */
    public function completePairing(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'central_issuer' => ['required', 'string'],
            'pairing_token' => ['nullable', 'string'],
            'pairing_response' => ['nullable'],
            'trusted_fingerprint' => ['nullable', 'string'],
            'trusted_public_key' => ['nullable', 'string'],
        ]);

        $responsePayload = null;
        if (! empty($validated['pairing_response'])) {
            if (is_array($validated['pairing_response'])) {
                $responsePayload = $validated['pairing_response'];
            } elseif (is_string($validated['pairing_response'])) {
                $decoded = json_decode($validated['pairing_response'], true);
                if (! is_array($decoded)) {
                    return response()->json([
                        'status' => 'error',
                        'message' => 'Invalid JSON provided in pairing response payload.',
                    ], 422);
                }
                $responsePayload = $decoded;
            }
        }

        try {
            $result = $this->pairingService->completePairing(
                centralIssuerUrl: $validated['central_issuer'],
                pairingToken: $validated['pairing_token'] ?? null,
                centralResponsePayload: $responsePayload,
                trustedCentralFingerprint: $validated['trusted_fingerprint'] ?? null,
                trustedCentralPublicKey: $validated['trusted_public_key'] ?? null
            );

            return response()->json([
                'status' => 'success',
                'message' => 'Cryptographic pairing successful. Mutual trust established with Central platform.',
                'data' => $result,
            ]);
        } catch (DomainException $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Unexpected error during pairing: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Cancel staged candidate pairing request without touching active pairing.
     */
    public function cancelStagedPairing(Request $request): JsonResponse
    {
        try {
            $result = $this->pairingService->cancelStagedPairing();

            return response()->json([
                'status' => 'success',
                'message' => 'Staged pairing request cancelled. Active pairing remains unchanged.',
                'data' => $result,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Failed to cancel staged pairing: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Run 9-point Mutual Connection Diagnostics.
     */
    public function testConnection(Request $request): JsonResponse
    {
        try {
            $diagnostics = $this->pairingService->runConnectionDiagnostics();

            return response()->json([
                'status' => 'success',
                'data' => $diagnostics,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Diagnostics execution failed: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Rotate Satellite Keypair with rotation grace retention.
     */
    public function rotateKeys(Request $request): JsonResponse
    {
        try {
            $result = $this->pairingService->rotateKeyPair();

            return response()->json([
                'status' => 'success',
                'message' => 'Satellite keypair rotated successfully.',
                'data' => $result,
            ]);
        } catch (DomainException $e) {
            return response()->json([
                'status' => 'error',
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Key rotation failed: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Revoke trust and disconnect from Central SaaS platform.
     */
    public function disconnect(Request $request): JsonResponse
    {
        try {
            $result = $this->pairingService->disconnect();

            return response()->json([
                'status' => 'success',
                'message' => $result['message'],
                'data' => $result,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'status' => 'error',
                'message' => 'Disconnect failed: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Retrieve recent connection logs.
     */
    public function logs(Request $request): JsonResponse
    {
        $logs = SatelliteConnectionLog::latest('id')
            ->limit(50)
            ->get();

        return response()->json([
            'status' => 'success',
            'data' => $logs,
        ]);
    }
}

