<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web\Platform;

use App\Domains\Platform\Services\PlatformAccountManagementService;
use App\Http\Controllers\Controller;
use App\Models\User;
use Exception;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PlatformAccountsController extends Controller
{
    public function __construct(
        private readonly PlatformAccountManagementService $accountService
    ) {}

    /**
     * Display Account Management workspace.
     */
    public function index(Request $request): Response
    {
        $role = $request->query('role', 'all');
        $search = $request->query('search', '');

        $data = $this->accountService->getAccountsDirectory($role, $search);

        return Inertia::render('Platform/Accounts', [
            'accounts' => $data,
            'currentFilter' => $role,
            'searchQuery' => $search,
        ]);
    }

    /**
     * Update account status (e.g. active / suspended).
     */
    public function updateStatus(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'status' => 'required|string|in:active,suspended',
        ]);

        try {
            $user = $this->accountService->updateUserStatus($userId, $validated['status'], $request->user());

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => true,
                    'message' => "User {$user->name} status changed to {$validated['status']}.",
                    'user' => $user,
                ]);
            }

            return redirect()->back()->with('success', "User {$user->name} status updated.");
        } catch (Exception $e) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['status' => $e->getMessage()]);
        }
    }

    /**
     * Invite a workforce user to a clinic from the platform control center.
     */
    public function invite(Request $request): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'tenant_id' => 'required|integer|exists:tenants,id',
            'branch_id' => 'required|integer|exists:branches,id',
            'email' => 'required|email|max:120',
            'role' => 'required|string|in:admin,branch_admin,doctor,staff',
            'staff_category' => 'nullable|string|in:clinic_owner,clinic_manager,dentist,receptionist,dental_assistant,administrative_staff',
        ]);

        $invitation = $this->accountService->inviteWorkforceUser($validated, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Workforce invitation sent to {$invitation->email}.",
                'invitation' => $invitation,
            ], 201);
        }

        return redirect()->back()->with('success', "Workforce invitation created for {$invitation->email}.");
    }

    /**
     * Invite a new Super Admin (Platform Operator) through Central Identity Authority delegation.
     */
    public function inviteSuperAdmin(Request $request): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'email' => 'required|email|max:120',
            'first_name' => 'required|string|max:60',
            'last_name' => 'required|string|max:60',
            'reason' => 'nullable|string|max:500',
        ]);

        try {
            $result = $this->accountService->inviteSuperAdmin($validated, $request->user());

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => true,
                    'message' => "Central Super Admin invitation issued for {$result['email']}.",
                    'data' => $result,
                ], 201);
            }

            return redirect()->back()->with('success', "Central Super Admin invitation issued for {$result['email']}.");
        } catch (Exception $e) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['email' => $e->getMessage()]);
        }
    }

    /**
     * Direct Super Admin override of user password.
     */
    public function resetPasswordDirect(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'password' => 'required|string|min:8',
            'require_password_change' => 'nullable|boolean',
            'revoke_sessions' => 'nullable|boolean',
        ]);

        try {
            $result = $this->accountService->directResetPassword(
                $userId,
                $validated['password'],
                (bool) ($validated['require_password_change'] ?? false),
                (bool) ($validated['revoke_sessions'] ?? true),
                $request->user()
            );

            if ($request->wantsJson()) {
                return response()->json($result);
            }

            return redirect()->back()->with('success', $result['message']);
        } catch (Exception $e) {
            $code = null;
            if (preg_match('/^([A-Z0-9_]+):/', $e->getMessage(), $matches)) {
                $code = $matches[1];
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'code' => $code,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['password' => $e->getMessage()]);
        }
    }

    /**
     * Send or force resend password reset email to user.
     */
    public function sendResetLink(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $force = (bool) $request->input('force', false);

        try {
            $result = $this->accountService->sendPasswordResetEmail($userId, $force, $request->user());

            if ($request->wantsJson()) {
                return response()->json($result);
            }

            return redirect()->back()->with('success', $result['message']);
        } catch (Exception $e) {
            $code = null;
            if (preg_match('/^([A-Z0-9_]+):/', $e->getMessage(), $matches)) {
                $code = $matches[1];
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'code' => $code,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['reset_email' => $e->getMessage()]);
        }
    }

    /**
     * Terminate all active sessions and API tokens for a user.
     */
    public function revokeSessions(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        try {
            $result = $this->accountService->revokeUserSessions($userId, $request->user());

            if ($request->wantsJson()) {
                return response()->json($result);
            }

            return redirect()->back()->with('success', $result['message']);
        } catch (Exception $e) {
            $code = null;
            if (preg_match('/^([A-Z0-9_]+):/', $e->getMessage(), $matches)) {
                $code = $matches[1];
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'code' => $code,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['sessions' => $e->getMessage()]);
        }
    }

    /**
     * Update user workforce role and permissions.
     */
    public function updateRole(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'tenant_id' => 'nullable|integer',
            'role' => 'required|string|in:admin,branch_admin,doctor,staff,patient',
            'staff_category' => 'nullable|string',
            'primary_branch_id' => 'nullable|integer',
        ]);

        try {
            $result = $this->accountService->updateWorkforceRole($userId, $validated, $request->user());

            if ($request->wantsJson()) {
                return response()->json($result);
            }

            return redirect()->back()->with('success', $result['message']);
        } catch (Exception $e) {
            $code = null;
            if (preg_match('/^([A-Z0-9_]+):/', $e->getMessage(), $matches)) {
                $code = $matches[1];
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'code' => $code,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['role' => $e->getMessage()]);
        }
    }

    /**
     * Reset 2FA / MFA enrollment requirements for a user.
     */
    public function resetMfa(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        try {
            $result = $this->accountService->resetUserMfa($userId, $request->user());

            if ($request->wantsJson()) {
                return response()->json($result);
            }

            return redirect()->back()->with('success', $result['message']);
        } catch (Exception $e) {
            $code = null;
            if (preg_match('/^([A-Z0-9_]+):/', $e->getMessage(), $matches)) {
                $code = $matches[1];
            }

            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'code' => $code,
                    'error' => $e->getMessage(),
                ], 422);
            }

            return redirect()->back()->withErrors(['mfa' => $e->getMessage()]);
        }
    }

    /**
     * Get detailed access profile and audit history for a user.
     */
    public function getUserDetails(int $userId): JsonResponse
    {
        try {
            $details = $this->accountService->getUserAccessDetails($userId);

            return response()->json([
                'success' => true,
                'user' => $details,
            ]);
        } catch (Exception $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
            ], 404);
        }
    }
}
