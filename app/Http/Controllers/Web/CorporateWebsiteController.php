<?php

namespace App\Http\Controllers\Web;

use App\Domains\Subscription\Services\XoftwarePricingClient;
use App\Domains\Tenant\Services\TenantDomainRoutingService;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;

class CorporateWebsiteController extends Controller
{
    public function __construct(
        private readonly TenantDomainRoutingService $domainService,
        private readonly XoftwarePricingClient $pricingClient
    ) {}

    /**
     * Render the Dentra Corporate & Product Homepage.
     */
    public function index(Request $request): Response|RedirectResponse
    {
        // If request arrived on a clinic subdomain, redirect/route to that clinic website
        $domainType = $request->attributes->get('dentra_domain_type')
            ?? $this->domainService->determineDomainType($request);

        if ($domainType === TenantDomainRoutingService::DOMAIN_TYPE_CLINIC) {
            $tenant = $this->domainService->resolveTenantFromRequest($request);
            if ($tenant) {
                return redirect()->to($this->domainService->buildClinicUrl($tenant));
            }
        }

        // If user is already authenticated on the central application, provide fast path to Clinical OS
        $currentUser = Auth::user();
        $authenticatedClinicHome = null;
        if ($currentUser) {
            $authenticatedClinicHome = '/app/home';
        }

        $pricingData = $this->pricingClient->getPublishedPlans();

        return Inertia::render('Corporate/Index', [
            'appLoginUrl' => $this->domainService->buildAppUrl('/login'),
            'authenticatedClinicHome' => $authenticatedClinicHome,
            'pricingPlans' => $pricingData['plans'],
            'pricingMeta' => [
                'isLive' => $pricingData['is_live'],
                'source' => $pricingData['source'],
                'syncedAt' => $pricingData['synced_at'],
            ],
            'platformModules' => $this->getPlatformModules(),
            'securityPillars' => $this->getSecurityPillars(),
            'faqs' => $this->getFaqs(),
        ]);
    }

    /**
     * Submit a request for product demonstration.
     */
    public function requestDemo(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:150'],
            'clinic_name' => ['required', 'string', 'max:150'],
            'phone' => ['nullable', 'string', 'max:30'],
            'branches_count' => ['required', 'integer', 'min:1', 'max:100'],
            'message' => ['nullable', 'string', 'max:1000'],
        ]);

        // Log structured demo inquiry for sales operations
        Log::info('Corporate Demo Requested', [
            'clinic_name' => $validated['clinic_name'],
            'contact_email' => $validated['email'],
            'branches_count' => $validated['branches_count'],
            'ip' => $request->ip(),
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Thank you for reaching out. A Dentra clinical solutions engineer will schedule your walkthrough within 24 business hours.',
        ]);
    }

    /**
     * Clinical platform capability modules.
     */
    private function getPlatformModules(): array
    {
        return [
            [
                'title' => 'Doctor Command Center (DCC)',
                'tag' => 'Chairside Clinical Flow',
                'description' => 'A distraction-free, touch-optimized workspace for attending dentists. View queue status, medical alerts, active encounters, and chair sessions without navigating away from the patient.',
                'icon' => 'stethoscope',
            ],
            [
                'title' => 'Interactive Graphical Odontogram',
                'tag' => 'Diagnostic Charting',
                'description' => 'Complete FDI World Dental Federation notation with interactive surface-level lesion mapping, existing restorations, and treatment plan sequences.',
                'icon' => 'activity',
            ],
            [
                'title' => 'Reception Queue & Walk-In Intake',
                'tag' => 'Front Desk Operations',
                'description' => 'Coordinate checked-in appointments and walk-in patients on a live FIFO queue. Seamlessly assign treatment chairs and display real-time waiting updates on TV screens.',
                'icon' => 'users',
            ],
            [
                'title' => 'Multi-Branch Fleet Management',
                'tag' => 'Practice Administration',
                'description' => 'Unified oversight across multiple practice locations. Enforce weekly doctor shifts, standardized fee schedules, and localized branch hours from one central console.',
                'icon' => 'building',
            ],
            [
                'title' => 'Financial Ledger & BIR Billing',
                'tag' => 'Revenue Operations',
                'description' => 'Generate compliant official receipts, track insurance deductibles, split payments between cash, card, and online channels, and prevent unpaid treatment departures.',
                'icon' => 'credit-card',
            ],
            [
                'title' => 'Follow-Up & Recall Engine',
                'tag' => 'Patient Retention',
                'description' => 'Automated recall schedules for routine prophylaxis, suture removals, and multi-stage orthodontic adjustments, keeping chair utilization consistently high.',
                'icon' => 'clock',
            ],
        ];
    }

    /**
     * Enterprise security and cryptographic sovereignty pillars.
     */
    private function getSecurityPillars(): array
    {
        return [
            [
                'title' => 'Tenant Data Sovereignty',
                'description' => 'Strict server-side tenant isolation ensures your patient health records, financial transactions, and clinic communications are never exposed to another organization.',
            ],
            [
                'title' => 'Zero-PHI Public Boundary',
                'description' => 'Waiting room screens and public booking links operate on anonymized tokens. Protected Health Information is never served on public-facing endpoints.',
            ],
            [
                'title' => 'Verified PRC Credentialing',
                'description' => 'Only verified dental practitioners with validated PRC license numbers can author clinical encounter records and approve diagnostic treatment plans.',
            ],
            [
                'title' => 'Immutable Audit Trail',
                'description' => 'Every chart edit, medical record view, and financial transaction creates a cryptographically signed audit log with operator ID, timestamp, and IP provenance.',
            ],
        ];
    }

    /**
     * Frequently asked questions.
     */
    private function getFaqs(): array
    {
        return [
            [
                'question' => 'How does Dentra handle multi-branch clinic operations?',
                'answer' => 'Dentra allows clinic owners to configure independent branch locations with their own physical addresses, operating hours, and front-desk queues, while sharing centralized patient directories and standardized service fees.',
            ],
            [
                'question' => 'Can each clinic have its own custom subdomain and public website?',
                'answer' => 'Yes. Every clinic on Dentra gets a dedicated subdomain (such as smile-dental.dentra.com) featuring practice branding, verified doctor bios, operating hours, and a direct online patient booking portal. Enterprise plans also support custom clinic-owned domains.',
            ],
            [
                'question' => 'Is our clinic data backed up and secure?',
                'answer' => 'Yes. All clinical notes, treatment ledgers, and patient demographics are stored with strict tenant-scoped relational boundaries, daily encrypted snapshot backups, and point-in-time disaster recovery.',
            ],
            [
                'question' => 'Can dentists access chairside charting on mobile or tablets?',
                'answer' => 'Yes. Dentra is fully responsive with dedicated tablet and touch-first mobile interfaces for chairside consultation, odontogram review, and quick prescription signing.',
            ],
        ];
    }
}
