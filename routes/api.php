<?php

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Models\DataExport;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;

Route::middleware(['auth:sanctum', 'tenant.context'])->group(function () {

    // Dynamic Navigation Endpoint (reflects subscription status & capabilities)
    Route::get('/navigation', function (Request $request, NavigationCapabilityModel $navModel) {
        $user = $request->user();
        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::current();

        return response()->json($navModel->buildNavigation($user, $tenantCtx, $branchCtx));
    })->name('api.navigation');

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
    })->name('api.tenant');

    // Tenant Data Portability / Export (Allowed even in expired mode)
    Route::post('/exports', function (Request $request, TenantDataExport $exportService) {
        $user = $request->user();
        $tenantCtx = TenantContext::require();

        $export = $exportService->requestExport($user, $tenantCtx);
        $exportService->processExport($export);

        return response()->json([
            'message' => 'Export generated successfully.',
            'export' => $export->fresh(),
        ], 201);
    })->name('api.exports.create');

    Route::get('/exports/{export}/download', function (DataExport $export, DataExportAuthorization $auth, Request $request) {
        $user = $request->user();

        if (! $auth->canDownloadExport($user, $export)) {
            abort(403, 'Unauthorized download of export archive.');
        }

        if (! Storage::disk('local')->exists($export->archive_path)) {
            abort(404, 'Export archive file not found.');
        }

        return Storage::disk('local')->download($export->archive_path, basename($export->archive_path), [
            'Content-Type' => 'application/json',
            'X-Checksum-SHA256' => $export->checksum,
        ]);
    })->name('api.exports.download');

    // Cross-Cutting Runtime SSE Stream Endpoint (Octane)
    Route::prefix('v1')->group(function () {
        Route::get('/sse', [\App\Http\Controllers\Api\V1\SseStreamController::class, 'stream'])->name('api.v1.sse');
    });

    // Medical Document Download (Signed URL & Tenant Isolated)
    Route::get('/documents/download', function (Request $request, \App\Domains\Document\Contracts\MedicalDocumentStorageInterface $storage) {
        if (! $request->hasValidSignature()) {
            abort(403, 'Invalid or expired signature.');
        }

        if ((int) $request->query('user_id') !== $request->user()->id) {
            abort(403, 'Unauthorized: Document access is strictly bound to the requesting user.');
        }

        $tenantCtx = TenantContext::require();
        $path = base64_decode($request->query('path', ''));
        $content = $storage->getDocumentContent($tenantCtx->getTenantId(), $path);

        return response($content, 200, [
            'Content-Type' => 'application/pdf',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Disposition' => 'attachment; filename="'.basename($path).'"',
        ]);
    })->name('api.documents.download');
});

// Interactive Reminder Patient Action Endpoint (Single-Use Token Proof)
Route::prefix('v1')->group(function () {
    Route::post('/actions/{token}', [\App\Http\Controllers\Api\V1\ReminderActionController::class, 'execute'])->name('api.v1.actions.execute');
});

// Inbound Xoftware X Webhooks (Durable MySQL Idempotency + Cryptographic Verification)
Route::prefix('v1/webhooks')->middleware('webhook.security')->group(function () {
    Route::post('/xoftware', [\App\Http\Controllers\Api\V1\WebhookController::class, 'handle'])->name('api.v1.webhooks.xoftware');
});

// Inbound Channel Provider Webhooks (Delivery reconciliation & opt-outs)
Route::prefix('v1/webhooks/provider')->group(function () {
    Route::post('/{channel}/{driver}', [\App\Http\Controllers\Api\ProviderWebhookController::class, 'handle'])->name('api.v1.webhooks.provider');
});

// External Identity Provider: Server-Side Code Exchange (Section 9B)
Route::prefix('auth')->group(function () {
    Route::post('/xoftware-callback', [\App\Http\Controllers\Auth\XoftwareOAuthController::class, 'exchangeCode'])->name('auth.xoftware.callback');
});


