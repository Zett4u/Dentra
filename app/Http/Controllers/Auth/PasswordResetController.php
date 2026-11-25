<?php

declare(strict_types=1);

namespace App\Http\Controllers\Auth;

use App\Domains\Notification\Services\TransactionalEmailService;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Inertia\Inertia;
use Inertia\Response;

class PasswordResetController extends Controller
{
    /**
     * Display the password reset form.
     */
    public function showResetForm(Request $request, string $token): Response
    {
        return Inertia::render('Auth/ResetPassword', [
            'token' => $token,
            'email' => (string) $request->query('email', ''),
        ]);
    }

    /**
     * Handle an incoming new password request.
     */
    public function resetPassword(Request $request): RedirectResponse
    {
        $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'email'],
            'password' => ['required', 'confirmed', PasswordRule::min(8)->letters()->mixedCase()->numbers()],
        ]);

        $email = strtolower(trim((string) $request->input('email')));
        $token = (string) $request->input('token');
        $newPassword = (string) $request->input('password');

        $crypto = app(CryptoService::class);
        $emailHmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');

        $user = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->first();

        if (! $user || ! Password::broker()->tokenExists($user, $token)) {
            return back()->withErrors([
                'email' => 'This password reset token is invalid or has expired. Please request a new link.',
            ]);
        }

        // LOW-02 + Central Identity Integrity: Revalidate hybrid-auth eligibility at token redemption
        // so previously issued tokens cannot reactivate suspended/inactive accounts or grant local passwords
        // to Central-managed accounts (including accounts with missing/deleted ExternalIdentity links).
        $hasEligibleWorkforceMembership = $user->tenantMemberships()
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->whereIn('role', ['admin', 'branch_admin', 'doctor', 'staff'])
            ->whereHas('tenant', fn ($q) => $q->whereNotIn('status', ['closed']))
            ->exists();

        if (
            $user->hasCentralManagedIdentity()
            || ($user->status ?? 'active') !== 'active'
            || ! $hasEligibleWorkforceMembership
        ) {
            Password::broker()->deleteToken($user);

            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'auth.password_reset.rejected',
                tenantId: null,
                resourceType: 'user',
                resourceId: (string) $user->id,
                context: [
                    'central_managed' => $user->hasCentralManagedIdentity(),
                    'role' => $user->role,
                    'user_status' => $user->status,
                    'ip' => $request->ip(),
                ]
            );

            return back()->withErrors([
                'email' => 'This password reset token is invalid or has expired. Please request a new link.',
            ]);
        }

        // Update password and invalidate previous tokens/sessions
        $user->forceFill([
            'password' => Hash::make($newPassword),
            'remember_token' => Str::random(60),
        ])->save();

        Password::broker()->deleteToken($user);

        // Revoke API tokens and invalidate active database web sessions (BE-DB-P1-04)
        $user->tokens()->delete();

        if (config('session.driver') === 'database') {
            $sessionTable = (string) config('session.table', 'sessions');
            if (Schema::hasTable($sessionTable)) {
                DB::table($sessionTable)->where('user_id', $user->id)->delete();
            }
        }

        // Audit event via SecurityAuditService (no raw email PII, no arbitrary tenant_id=1 fallback)
        $activeTenantId = $user->tenantMemberships()->where('status', 'active')->value('tenant_id');
        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'auth.password_reset_completed',
            tenantId: $activeTenantId !== null ? (int) $activeTenantId : null,
            resourceType: 'user',
            resourceId: (string) $user->id,
            context: [
                'email_masked' => TransactionalEmailService::maskEmail($user->email),
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent(),
            ]
        );

        return redirect()->route('login')->with('success', 'Your password has been reset successfully. You may now sign in with your new credentials.');
    }
}

