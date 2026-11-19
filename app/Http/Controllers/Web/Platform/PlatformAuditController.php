<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformMonitoringService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformAuditController extends Controller
{
    public function __construct(
        private readonly PlatformMonitoringService $monitoringService
    ) {}

    /**
     * Display Platform Audit & Governance Trail.
     */
    public function index(Request $request): Response
    {
        $auditTrail = $this->monitoringService->getPlatformAuditTrail(['limit' => 100]);

        return Inertia::render('Platform/Audit', [
            'auditTrail' => $auditTrail,
        ]);
    }
}
