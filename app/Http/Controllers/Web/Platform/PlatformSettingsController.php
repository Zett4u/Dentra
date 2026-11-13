<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Http\Controllers\Controller;
use App\Models\SatelliteConnectionLog;
use App\Models\SatellitePairingTrust;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformSettingsController extends Controller
{
    public function __construct(
        private readonly SatellitePairingService $pairingService
    ) {}

    /**
     * Display Platform System Settings, Cryptographic Trust & Infrastructure Config.
     */
    public function index(Request $request): Response
    {
        $tab = $request->query('tab', 'general');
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
                'is_paired' => $trust->isPaired(),
                'has_staged_pairing' => ! empty($trust->metadata['staged_pairing']),
                'staged_pairing' => $trust->metadata['staged_pairing'] ?? null,
                'last_successful_sync_at' => $trust->last_successful_sync_at?->toIso8601String(),
                'last_error_message' => $trust->last_error_message,
                'metadata' => $trust->metadata,
            ];
        }

        $logs = SatelliteConnectionLog::latest('id')
            ->limit(25)
            ->get(['id', 'event_type', 'direction', 'status', 'latency_ms', 'endpoint', 'payload_summary', 'created_at']);

        return Inertia::render('Platform/Settings', [
            'initialTab' => $tab,
            'trust' => $trustData,
            'recentLogs' => $logs,
            'defaultIssuer' => config('services.xoftware_x.issuer', 'https://www.xoftwarex.com'),
            'appEnvironment' => config('app.env', 'staging'),
            'settings' => [
                'app_name' => config('app.name', 'DENTRA V2'),
                'app_env' => config('app.env', 'staging'),
                'app_version' => config('app.version', '2.0.0'),
                'app_url' => config('app.url'),
                'timezone' => config('app.timezone', 'Asia/Manila'),
                'central_issuer' => config('services.xoftware_x.issuer', 'https://www.xoftwarex.com'),
                'pairing_status' => $trust?->pairing_status ?? 'unpaired',
                'deployment_uuid' => $trust?->deployment_uuid ?? 'unprovisioned',
                'deployment_name' => $trust?->deployment_name ?? 'DENTRA Primary Deployment',
                'satellite_public_key' => $trust?->satellite_public_key ? substr($trust->satellite_public_key, 0, 16).'...' : null,
                'central_signing_kid' => $trust?->central_signing_kid ?? null,
                'backup_schedule' => 'Daily at 02:00 Asia/Manila (MySQL snapshot + persistent app_storage)',
                'retention_policy' => '14 days rolling backup retention; tamper-evident cryptographic log verification',
            ],
        ]);
    }
}
