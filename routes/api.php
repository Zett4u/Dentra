<?php

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Api\ProviderWebhookController;
use App\Http\Controllers\Api\V1\HealthCheckController;
use App\Http\Controllers\Api\V1\ReminderActionController;
use App\Http\Controllers\Api\V1\SseStreamController;
use App\Http\Controllers\Api\V1\WebhookController;
use App\Models\DataExport;
use App\Models\Patient;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;

// Public Runtime & Satellite Readiness Probe
Route::get('/v1/health', HealthCheckController::class)->name('api.v1.health');
Route::get('/health', HealthCheckController::class)->name('api.health');

// Inbound Central M2M Challenge Verification
Route::post('/v1/integration/challenge', [\App\Http\Controllers\Api\V1\SatelliteChallengeController::class, 'handle'])->middleware('throttle:30,1')->name('api.v1.integration.challenge');
Route::post('/integration/challenge', [\App\Http\Controllers\Api\V1\SatelliteChallengeController::class, 'handle'])->middleware('throttle:30,1')->name('api.integration.challenge');

Route::middleware(['auth:sanctum', 'tenant.context', 'branch.context'])->group(function () {

    // Dynamic Navigation Endpoint (reflects subscription status & capabilities)
    Route::get('/navigation', function (Request $request, NavigationCapabilityModel $navModel) {
        $user = $request->user();
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();

        return response()->json($navModel->buildNavigation($user, $tenantCtx, $branchCtx));
    })->middleware('throttle:120,1')->name('api.navigation');

    // Tenant info
    Route::get('/tenant', function () {
        $ctx = TenantContext::require();

        return response()->json([
            'id' => $ctx->getTenantId(),
            'name' => $ctx->getTenantName(),
            'slug' => $ctx->getTenantSlug(),
            'role' => $ctx->getRole(),
            'timezone' => $ctx->getTimezone(),
            'currency' => $ctx->getCurrency(),
        ]);
    })->middleware('throttle:120,1')->name('api.tenant');

    // Tenant Data Portability / Export (Allowed even in expired mode)
    Route::post('/exports', function (Request $request, TenantDataExport $exportService) {
        $user = $request->user();
        $tenantCtx = TenantContext::require();

        $validated = $request->validate([
            'scope' => 'nullable|string|in:business,branch',
            'branch_id' => 'nullable|integer',
        ]);
        $scope = $validated['scope'] ?? 'business';
        $branchId = ! empty($validated['branch_id']) ? (int) $validated['branch_id'] : null;

        $export = $exportService->requestExport($user, $tenantCtx, $scope, $branchId);
        $exportService->processExport($export);

        return response()->json([
            'message' => 'Export generated successfully.',
            'export' => $export->fresh(),
        ], 201);
    })->middleware('throttle:10,1')->name('api.exports.create');

    Route::get('/exports/{export}/download', function (DataExport $export, DataExportAuthorization $auth, Request $request) {
        $user = $request->user();

        if (! $auth->canDownloadExport($user, $export)) {
            abort(403, 'Unauthorized download of export archive.');
        }

        if ($export->isExpired()) {
            abort(410, 'Export archive has expired.');
        }

        if (! Storage::disk('local')->exists((string) $export->archive_path)) {
            abort(404, 'Export archive file not found.');
        }

        $rawArchive = Storage::disk('local')->get((string) $export->archive_path);
        if (! hash_equals((string) $export->checksum, hash('sha256', (string) $rawArchive))) {
            abort(500, 'Export archive checksum mismatch. File integrity compromised.');
        }

        $contentType = str_ends_with((string) $export->archive_path, '.zip') ? 'application/zip' : 'application/json';

        return response($rawArchive, 200, [
            'Content-Type' => $contentType,
            'Content-Disposition' => 'attachment; filename="'.basename((string) $export->archive_path).'"',
            'X-Checksum-SHA256' => $export->checksum,
            'Cache-Control' => 'no-store, private',
            'Pragma' => 'no-cache',
        ]);
    })->middleware('throttle:30,1')->name('api.exports.download');

    // Medical Document Download (Signed URL & Tenant Isolated)
    Route::get('/documents/download', function (
        Request $request,
        MedicalDocumentStorageInterface $storage,
        CapabilityResolver $capabilityResolver
    ) {
        if (! $request->hasValidSignature()) {
            abort(403, 'Invalid or expired signature.');
        }

        if ((int) $request->query('user_id') !== $request->user()->id) {
            abort(403, 'Unauthorized: Document access is strictly bound to the requesting user.');
        }

        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();
        $user = $request->user();

        if ($branchCtx !== null && $branchCtx->isOrgAdminBypass()) {
            abort(403, 'Unauthorized: Organization admin branch bypass cannot access confidential clinical media.');
        }

        $path = base64_decode($request->query('path', ''));
        $patient = null;
        if (preg_match('#^tenants/\d+/patients/(\d+)/#', $path, $matches)) {
            $patient = Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantCtx->getTenantId())
                ->where('id', (int) $matches[1])
                ->first();
        }

        $canAccessDocument = $capabilityResolver->can($user, 'clinical_records.read', $tenantCtx, $branchCtx, $patient)
            || $capabilityResolver->can($user, 'xrays.view', $tenantCtx, $branchCtx, $patient)
            || ($patient !== null && $capabilityResolver->can($user, 'clinical_records.read_own', $tenantCtx, $branchCtx, $patient));

        if (! $canAccessDocument) {
            abort(403, 'Unauthorized: Caller lacks clinical authorization to access confidential medical documents.');
        }

        $content = $storage->getDocumentContent($tenantCtx->getTenantId(), $path);

        return response($content, 200, [
            'Content-Type' => 'application/pdf',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
            'Content-Disposition' => 'attachment; filename="'.basename($path).'"',
        ]);
    })->middleware('throttle:30,1')->name('api.documents.download');
});

// Cross-Cutting Runtime SSE Stream Endpoint (Octane / REST + SSE)
Route::prefix('v1')->middleware(['web', 'throttle:120,1'])->group(function () {
    Route::get('/sse', [SseStreamController::class, 'stream'])->name('api.v1.sse');
});

// Interactive Reminder Patient Action Endpoint (Single-Use Token Proof)
Route::prefix('v1')->group(function () {
    Route::post('/actions/{token}', [ReminderActionController::class, 'execute'])->middleware('throttle:20,1')->name('api.v1.actions.execute');
});

// Inbound Xoftware X Webhooks (Durable MySQL Idempotency + Cryptographic Verification)
Route::middleware('webhook.security')->group(function () {
    Route::post('v1/webhooks/xoftware', [WebhookController::class, 'handle'])->name('api.v1.webhooks.xoftware');
    Route::post('webhooks/xoftware', [WebhookController::class, 'handle'])->name('api.webhooks.xoftware');
});

// Inbound Channel Provider Webhooks (Delivery reconciliation & opt-outs)
Route::prefix('v1/webhooks/provider')->middleware('throttle:120,1')->group(function () {
    Route::post('/{channel}/{driver}', [ProviderWebhookController::class, 'handle'])->name('api.v1.webhooks.provider');
});
