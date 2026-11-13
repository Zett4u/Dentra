<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformClinicDirectoryService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformClinicsController extends Controller
{
    public function __construct(
        private readonly PlatformClinicDirectoryService $clinicService
    ) {}

    /**
     * Display All Clinics Directory.
     */
    public function index(Request $request): Response
    {
        $clinics = $this->clinicService->getAllClinics();

        return Inertia::render('Platform/Clinics/Index', [
            'clinics' => $clinics,
        ]);
    }

    /**
     * Display single Clinic Detail page.
     */
    public function showClinic(int $clinicId): Response
    {
        $clinic = $this->clinicService->getClinicDetail($clinicId);

        return Inertia::render('Platform/Clinics/Show', [
            'clinic' => $clinic,
        ]);
    }

    /**
     * Display single Branch Detail page.
     */
    public function showBranch(int $clinicId, int $branchId): Response
    {
        $branchDetail = $this->clinicService->getBranchDetail($clinicId, $branchId);

        return Inertia::render('Platform/Clinics/BranchShow', [
            'branch' => $branchDetail,
        ]);
    }

    /**
     * Update clinic status (active, suspended).
     */
    public function updateClinicStatus(Request $request, int $clinicId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'status' => 'required|string|in:active,suspended',
        ]);

        $tenant = $this->clinicService->updateClinicStatus($clinicId, $validated['status'], $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Clinic {$tenant->name} status set to {$validated['status']}.",
                'clinic' => $tenant,
            ]);
        }

        return redirect()->back()->with('success', "Clinic {$tenant->name} status updated.");
    }
}
