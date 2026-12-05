<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Self-service own-profile management.
 *
 * SECURITY: operates strictly on the authenticated user ($request->user()).
 * It never accepts a target user id, role, status or platform-operator flag,
 * so it cannot be used for privilege escalation or cross-user edits.
 */
class UserProfileController extends Controller
{
    public function edit(Request $request): Response|RedirectResponse
    {
        /** @var User|null $user */
        $user = $request->user();
        if (! $user) {
            return redirect()->route('login');
        }

        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $tenantId = $tenantContext ? (int) $tenantContext->getTenantId() : 0;

        $membership = $tenantId > 0
            ? TenantMembership::query()
                ->where('tenant_id', $tenantId)
                ->where('user_id', (int) $user->id)
                ->where('status', 'active')
                ->first()
            : null;

        $effectiveRole = (string) ($membership?->role ?: ($tenantContext?->getRole() ?: ($user->role ?? '')));

        return Inertia::render('Profile/Index', [
            'profile' => [
                'id' => (int) $user->id,
                'first_name' => (string) ($user->first_name ?? ''),
                'middle_name' => (string) ($user->middle_name ?? ''),
                'last_name' => (string) ($user->last_name ?? ''),
                'suffix' => (string) ($user->suffix ?? ''),
                'full_name' => (string) $user->name,
                'email' => (string) ($user->email ?? ''),
                'phone' => (string) ($user->phone ?? ''),
            ],
            'context' => [
                'tenant_name' => $tenantContext?->getTenant()?->name,
                'branch_name' => $branchContext?->getBranch()?->name,
                'role' => $effectiveRole !== '' ? $effectiveRole : null,
                'staff_category' => $membership?->staff_category,
                'standing' => $membership?->status ?? ($user->status ?? null),
                'is_platform_operator' => (bool) $user->isPlatformOperator(),
            ],
        ]);
    }

    public function updateProfile(Request $request): RedirectResponse
    {
        /** @var User $user */
        $user = $request->user();

        $validated = $request->validate([
            'first_name' => ['required', 'string', 'max:100'],
            'middle_name' => ['nullable', 'string', 'max:100'],
            'last_name' => ['required', 'string', 'max:100'],
            'suffix' => ['nullable', 'string', 'max:20'],
            'phone' => ['nullable', 'string', 'max:30'],
            'email' => ['required', 'email', 'max:255'],
        ]);

        $newEmail = trim((string) $validated['email']);
        $currentEmail = (string) ($user->email ?? '');

        if (strtolower($newEmail) !== strtolower($currentEmail)) {
            $existing = User::findByEmail($newEmail);
            if ($existing && (int) $existing->id !== (int) $user->id) {
                throw ValidationException::withMessages([
                    'email' => 'This email address is already in use by another account.',
                ]);
            }
            $user->email = $newEmail;
        }

        $user->first_name = trim((string) $validated['first_name']);
        $user->middle_name = $this->nullableTrim($validated['middle_name'] ?? null);
        $user->last_name = trim((string) $validated['last_name']);
        $user->suffix = $this->nullableTrim($validated['suffix'] ?? null);
        $user->phone = $this->nullableTrim($validated['phone'] ?? null);
        $user->save();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'user.profile.updated',
            tenantId: TenantContext::current()?->getTenantId() ?: null,
            resourceType: 'user',
            resourceId: (int) $user->id,
            context: ['updated_fields' => array_keys($validated)],
        );

        return back()->with('success', 'Your profile has been updated.');
    }

    public function updatePassword(Request $request): RedirectResponse
    {
        /** @var User $user */
        $user = $request->user();

        if ($user->hasCentralManagedIdentity()) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'user.password.update_rejected',
                tenantId: TenantContext::current()?->getTenantId() ?: null,
                resourceType: 'user',
                resourceId: (int) $user->id,
                context: ['reason' => 'central_managed_identity'],
                subjectUserId: (int) $user->id,
            );

            throw ValidationException::withMessages([
                'current_password' => 'This account authenticates through Xoftware X Single Sign-On. Manage your password in Xoftware X.',
            ]);
        }

        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        if (! Hash::check((string) $validated['current_password'], (string) $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => 'The current password you entered is incorrect.',
            ]);
        }

        $user->password = $validated['password']; // 'hashed' cast hashes on assignment
        $user->save();

        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;
        $user->revokeRememberedAccess($currentSessionId);
        if ($request->hasSession()) {
            $request->session()->regenerate();
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'user.password.updated',
            tenantId: TenantContext::current()?->getTenantId() ?: null,
            resourceType: 'user',
            resourceId: (int) $user->id,
            context: ['credential_changed' => true],
        );

        return back()->with('success', 'Your password has been changed.');
    }

    private function nullableTrim(mixed $value): ?string
    {
        $trimmed = trim((string) ($value ?? ''));

        return $trimmed === '' ? null : $trimmed;
    }
}
