<?php

namespace App\Http\Middleware;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Branch;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ResolveBranchContext
{
    /**
     * Resolve and validate BranchContext strictly from verified memberships or validated X-Branch-Id header.
     * NEVER from ?branch_id= or request body.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $tenantContext = TenantContext::current();
        $user = $request->user();

        if (! $tenantContext || ! $user) {
            return $next($request);
        }

        $tenantId = $tenantContext->getTenantId();
        $requestedBranchId = $request->header('X-Branch-Id');
        $sessionBranchId = (! $requestedBranchId && $request->hasSession())
            ? $request->session()->get('active_branch_id')
            : null;

        $selectedBranch = null;
        $isOrgAdminBypass = false;
        $userBranchRole = null;

        if ($requestedBranchId) {
            $branch = Branch::where('id', $requestedBranchId)
                ->where('tenant_id', $tenantId)
                ->first();

            if (! $branch) {
                return response()->json([
                    'error' => 'INVALID_BRANCH',
                    'message' => 'Requested branch does not exist within this clinic organization.',
                ], 403);
            }

            // Check if user has explicit branch membership
            $membership = $user->getActiveBranchMembership($tenantId, (int) $branch->id);

            if ($membership && $branch->status === 'active') {
                $selectedBranch = $branch;
                $userBranchRole = $membership->role;
            } elseif ($tenantContext->isAdmin()) {
                // Org Admin / Owner bypass allowed across branches within their verified tenant
                $selectedBranch = $branch;
                $isOrgAdminBypass = ($membership === null);
                $userBranchRole = $membership?->role ?? $tenantContext->getRole();
            } else {
                return response()->json([
                    'error' => 'BRANCH_ACCESS_DENIED',
                    'message' => 'User does not have access to the requested clinic branch.',
                ], 403);
            }
        } elseif ($sessionBranchId) {
            $branch = Branch::where('id', (int) $sessionBranchId)
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->first();

            if ($branch) {
                $membership = $user->getActiveBranchMembership($tenantId, (int) $branch->id);
                if ($membership) {
                    $selectedBranch = $branch;
                    $userBranchRole = $membership->role;
                } elseif ($tenantContext->isAdmin()) {
                    $selectedBranch = $branch;
                    $isOrgAdminBypass = true;
                    $userBranchRole = $tenantContext->getRole();
                } else {
                    $request->session()->forget('active_branch_id');
                }
            } else {
                $request->session()->forget('active_branch_id');
            }
        }

        if (! $selectedBranch && ! $requestedBranchId) {
            // Default to user's primary/first active branch membership deterministically by membership order
            $firstBranchMembership = $user->branchMemberships()
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->whereHas('branch', fn ($q) => $q->where('status', 'active'))
                ->orderBy('branch_id')
                ->orderBy('id')
                ->first();

            if ($firstBranchMembership) {
                $selectedBranch = Branch::find($firstBranchMembership->branch_id);
                $userBranchRole = $firstBranchMembership->role;
                if ($selectedBranch && $request->hasSession()) {
                    $request->session()->put('active_branch_id', $selectedBranch->id);
                }
            } elseif ($tenantContext->isAdmin()) {
                // If org admin has no specific branch assigned, default to first active tenant branch if present
                $firstTenantBranch = Branch::where('tenant_id', $tenantId)->where('status', 'active')->orderBy('id')->first();
                if ($firstTenantBranch) {
                    $selectedBranch = $firstTenantBranch;
                    $userBranchRole = $tenantContext->getRole();
                }
                $isOrgAdminBypass = true;
            }
        }

        if ($selectedBranch) {
            BranchContext::set(new BranchContext(
                branchId: (int) $selectedBranch->id,
                tenantId: $tenantId,
                branchName: $selectedBranch->name,
                status: $selectedBranch->status,
                userId: (int) $user->id,
                role: $userBranchRole ?? 'staff',
                isOrgAdminBypass: $isOrgAdminBypass,
                branch: $selectedBranch,
            ));
        }

        return $next($request);
    }

    public function terminate(Request $request, Response $response): void
    {
        BranchContext::clear();
    }
}
