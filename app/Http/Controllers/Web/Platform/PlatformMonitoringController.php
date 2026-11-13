<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformMonitoringService;
use App\Http\Controllers\Controller;
use App\Models\PlatformIncident;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformMonitoringController extends Controller
{
    public function __construct(
        private readonly PlatformMonitoringService $monitoringService
    ) {}

    /**
     * Display Full DENTRA Monitoring Workspace (Health, HTTP, Security, Audit, Incidents).
     */
    public function index(Request $request): Response
    {
        $tab = $request->query('tab', 'health');

        $health = $this->monitoringService->getSubsystemHealth();
        $httpTelemetry = $this->monitoringService->getHttpTelemetry();
        $securityChecks = $this->monitoringService->getSecurityChecks();
        $auditTrail = $this->monitoringService->getPlatformAuditTrail();
        $incidents = $this->monitoringService->getIncidents();

        $operators = User::where(function ($q) {
            $q->where('is_platform_operator', true)->orWhere('role', 'system');
        })->get(['id', 'first_name', 'last_name', 'email_ciphertext']);

        return Inertia::render('Platform/Monitoring', [
            'initialTab' => $tab,
            'health' => $health,
            'httpTelemetry' => $httpTelemetry,
            'securityChecks' => $securityChecks,
            'auditTrail' => $auditTrail,
            'incidents' => $incidents,
            'platformOperators' => $operators,
            'appEnvironment' => config('app.env', 'staging'),
        ]);
    }

    /**
     * Return live HTTP telemetry data as JSON.
     */
    public function telemetry(): JsonResponse
    {
        return response()->json($this->monitoringService->getHttpTelemetry());
    }

    /**
     * Create a real platform incident.
     */
    public function storeIncident(Request $request): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'category' => 'required|string|in:api,database,auth,infrastructure,performance,security',
            'severity' => 'required|string|in:p0,p1,p2,p3',
            'status' => 'required|string|in:investigating,identified,monitoring,resolved',
            'assigned_user_id' => 'nullable|integer|exists:users,id',
            'description' => 'required|string|max:4000',
            'impact_summary' => 'nullable|string|max:2000',
            'root_cause' => 'nullable|string|max:2000',
            'mitigation_notes' => 'nullable|string|max:2000',
        ]);

        $incident = $this->monitoringService->createIncident($validated, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Incident created successfully.',
                'incident' => $incident,
            ], 201);
        }

        return redirect()->back()->with('success', 'Platform incident created.');
    }

    /**
     * Update an incident.
     */
    public function updateIncident(Request $request, int $incidentId): JsonResponse|RedirectResponse
    {
        $incident = PlatformIncident::findOrFail($incidentId);

        $validated = $request->validate([
            'status' => 'nullable|string|in:investigating,identified,monitoring,resolved',
            'severity' => 'nullable|string|in:p0,p1,p2,p3',
            'assigned_user_id' => 'nullable|integer|exists:users,id',
            'impact_summary' => 'nullable|string|max:2000',
            'root_cause' => 'nullable|string|max:2000',
            'mitigation_notes' => 'nullable|string|max:2000',
            'update_message' => 'nullable|string|max:2000',
        ]);

        $updated = $this->monitoringService->updateIncident($incident, $validated, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Incident updated successfully.',
                'incident' => $updated,
            ]);
        }

        return redirect()->back()->with('success', 'Platform incident updated.');
    }
}
