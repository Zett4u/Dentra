<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Domains\Tenant\Services\PwaBrandingService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

class PwaManifestController extends Controller
{
    public function __construct(
        private readonly PwaBrandingService $pwaBranding
    ) {}

    public function installSettings(Request $request): InertiaResponse
    {
        $meta = $this->pwaBranding->resolveHeadMeta($request);

        return Inertia::render('App/InstallSettings', [
            'originBranding' => $meta,
        ]);
    }

    public function manifest(Request $request): JsonResponse
    {
        $payload = $this->pwaBranding->buildManifest($request);

        return response()
            ->json($payload, 200, [
                'Content-Type' => 'application/manifest+json; charset=utf-8',
                'Cache-Control' => 'no-cache, private',
                'Vary' => 'Host, Cookie',
            ], JSON_UNESCAPED_SLASHES);
    }
}
