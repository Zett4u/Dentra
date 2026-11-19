<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformMonitoringService;
use App\Http\Controllers\Controller;
use App\Models\PlatformIncident;
use App\Models\SecurityAuditEvent;
use App\Models\User;
use App\Support\CsvSanitizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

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

        $auditFilters = [
            'search' => $request->query('audit_search', ''),
            'severity' => $request->query('audit_severity', 'all'),
            'actor_type' => $request->query('audit_actor', 'all'),
            'tenant_id' => $request->query('audit_tenant_id'),
            'sort_by' => $request->query('audit_sort_by', 'occurred_at'),
            'sort_dir' => $request->query('audit_sort_dir', 'desc'),
            'page' => $request->query('audit_page', 1),
            'per_page' => $request->query('audit_per_page', 20),
        ];

        $health = $this->monitoringService->getSubsystemHealth();
        $httpTelemetry = $this->monitoringService->getHttpTelemetry();
        $securityChecks = $this->monitoringService->getSecurityChecks();
        $auditTrail = $this->monitoringService->getPlatformAuditTrail($auditFilters);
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
     * Return server-paginated platform audit trail JSON.
     */
    public function auditTrail(Request $request): JsonResponse
    {
        $auditFilters = [
            'search' => $request->query('search', $request->query('audit_search', '')),
            'severity' => $request->query('severity', $request->query('audit_severity', 'all')),
            'actor_type' => $request->query('actor_type', $request->query('audit_actor', 'all')),
            'tenant_id' => $request->query('tenant_id', $request->query('audit_tenant_id')),
            'sort_by' => $request->query('sort_by', $request->query('audit_sort_by', 'occurred_at')),
            'sort_dir' => $request->query('sort_dir', $request->query('audit_sort_dir', 'desc')),
            'page' => $request->query('page', $request->query('audit_page', 1)),
            'per_page' => $request->query('per_page', $request->query('audit_per_page', 20)),
        ];

        return response()->json($this->monitoringService->getPlatformAuditTrail($auditFilters));
    }

    /**
     * Stream a server-side PHI/token-redacted CSV export of matching platform audit records.
     */
    public function exportAuditCsv(Request $request): StreamedResponse
    {
        $search = (string) $request->query('search', '');
        $severity = (string) $request->query('severity', 'all');
        $actorType = (string) $request->query('actor_type', 'all');
        $tenantId = $request->filled('tenant_id') ? (int) $request->query('tenant_id') : null;
        $sortBy = in_array($request->query('sort_by', 'occurred_at'), ['occurred_at', 'id', 'action', 'actor_type'], true)
            ? (string) $request->query('sort_by', 'occurred_at')
            : 'occurred_at';
        $sortDir = strtolower((string) $request->query('sort_dir', 'desc')) === 'asc' ? 'asc' : 'desc';

        $query = $this->monitoringService->buildFilteredAuditQuery($search, $severity, $actorType, $tenantId)
            ->orderBy($sortBy, $sortDir);
        if ($sortBy !== 'id') {
            $query->orderBy('id', $sortDir);
        }

        $filename = 'dentra-audit-trail-redacted-'.now()->format('Ymd-His').'.csv';

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            if ($out === false) {
                return;
            }

            fputcsv($out, [
                'id',
                'uuid',
                'action',
                'severity',
                'actor_type',
                'actor_id',
                'tenant_id',
                'resource_type',
                'resource_id',
                'ip_address',
                'integrity_digest',
                'occurred_at',
                'redacted_context_json',
            ]);

            foreach ($query->cursor() as $event) {
                /** @var SecurityAuditEvent $event */
                $formatted = $this->monitoringService->formatAuditEvent($event);
                fputcsv($out, [
                    CsvSanitizer::escapeCell($formatted['id']),
                    CsvSanitizer::escapeCell($formatted['uuid']),
                    CsvSanitizer::escapeCell($formatted['action']),
                    CsvSanitizer::escapeCell($formatted['severity']),
                    CsvSanitizer::escapeCell($formatted['actor_type']),
                    CsvSanitizer::escapeCell($formatted['actor_id']),
                    CsvSanitizer::escapeCell($formatted['tenant_id']),
                    CsvSanitizer::escapeCell($formatted['resource_type']),
                    CsvSanitizer::escapeCell($formatted['resource_id']),
                    CsvSanitizer::escapeCell($formatted['ip_address']),
                    CsvSanitizer::escapeCell($formatted['integrity_digest']),
                    CsvSanitizer::escapeCell($formatted['occurred_at']),
                    CsvSanitizer::escapeCell(json_encode($formatted['context'], JSON_UNESCAPED_SLASHES)),
                ]);
            }

            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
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
