<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformDashboardService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformDashboardController extends Controller
{
    public function __construct(
        private readonly PlatformDashboardService $dashboardService
    ) {}

    /**
     * Render the DENTRA Platform Super Admin Control Center Overview.
     */
    public function index(Request $request): Response
    {
        $metrics = $this->dashboardService->getOverviewMetrics();

        return Inertia::render('Platform/Overview', [
            'metrics' => $metrics,
            'appEnvironment' => config('app.env', 'staging'),
            'appVersion' => config('app.version', '2.0.0'),
        ]);
    }
}
