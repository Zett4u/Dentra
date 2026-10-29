<?php

namespace App\Http\Middleware;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Closure;
use Illuminate\Http\Request;
use Inertia\Middleware;
use Symfony\Component\HttpFoundation\Response;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that is loaded on the first page visit.
     *
     * @var string
     */
    protected $rootView = 'app';

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly NavigationCapabilityModel $navigationCapabilityModel,
    ) {}

    /**
     * Determine the current asset version.
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * SECURITY & PRIVACY INVARIANT (RA 10173 / S1-05 Section 2 & 5):
     * 1. Lazy closures evaluate strictly at render time after ResolveTenantContext
     *    and ResolveBranchContext have executed.
     * 2. Unauthenticated requests receive strictly null operational props.
     * 3. Patient records, encrypted payloads, blind indexes, and PHI must NEVER
     *    be added to global shared Inertia props.
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'auth' => fn () => $this->resolveAuthenticatedTenantSession($request)
                ? [
                    'user' => [
                        'id' => (int) $request->user()->id,
                        'name' => (string) $request->user()->name,
                        'email' => '',
                    ],
                ]
                : null,
            'tenant' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }
                $tenantContext = TenantContext::current();

                return [
                    'id' => $tenantContext->getTenantId(),
                    'slug' => $tenantContext->getTenantSlug(),
                    'name' => $tenantContext->getTenantName(),
                    'status' => $tenantContext->getStatus(),
                    'role' => $tenantContext->getRole(),
                    'timezone' => $tenantContext->getTimezone(),
                    'currency' => $tenantContext->getCurrency(),
                ];
            },
            'branch' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }
                $branchContext = BranchContext::current();

                return $branchContext ? [
                    'id' => $branchContext->getBranchId(),
                    'name' => $branchContext->getBranchName(),
                    'status' => $branchContext->getStatus(),
                    'role' => $branchContext->getRole(),
                    'is_org_admin_bypass' => $branchContext->isOrgAdminBypass(),
                ] : null;
            },
            'capabilities' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return [];
                }

                return $this->capabilityResolver->resolveCapabilities(
                    $request->user(),
                    TenantContext::current(),
                    BranchContext::current()
                );
            },
            'navigation' => function () use ($request) {
                if (! $this->resolveAuthenticatedTenantSession($request)) {
                    return null;
                }

                return $this->navigationCapabilityModel->buildNavigation(
                    $request->user(),
                    TenantContext::current(),
                    BranchContext::current()
                );
            },
            'flash' => fn () => [
                'success' => $request->session()->get('success'),
                'error' => $request->session()->get('error'),
                'registeredPatient' => $request->session()->get('registeredPatient'),
            ],
        ];
    }

    /**
     * Enforce strict non-cacheable headers on authenticated Inertia responses.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = parent::handle($request, $next);

        if ($request->user() !== null) {
            $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            $response->headers->set('Pragma', 'no-cache');
        }

        return $response;
    }

    private function resolveAuthenticatedTenantSession(Request $request): bool
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        return $user !== null
            && $tenantContext !== null
            && $tenantContext->getUserId() > 0
            && $tenantContext->getRole() !== 'guest';
    }
}
