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
});
