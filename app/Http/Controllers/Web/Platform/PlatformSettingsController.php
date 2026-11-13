<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Http\Controllers\Controller;
use App\Models\SatellitePairingTrust;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformSettingsController extends Controller
{
    /**
     * Display Platform System Settings, Cryptographic Trust & Infrastructure Config.
     */
    public function index(Request $request): Response
    {
        $trust = SatellitePairingTrust::current();

        return Inertia::render('Platform/Settings', [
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
