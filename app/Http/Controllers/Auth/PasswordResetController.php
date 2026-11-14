<?php

declare(strict_types=1);

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\SecurityAuditEvent;
use App\Models\User;
use App\Services\Crypto\CryptoService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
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

        // Update password and invalidate previous tokens/sessions
        $user->forceFill([
            'password' => Hash::make($newPassword),
            'remember_token' => Str::random(60),
        ])->save();

        Password::broker()->deleteToken($user);

        // Revoke API tokens
        $user->tokens()->delete();

        // Audit event
        SecurityAuditEvent::create([
            'tenant_id' => $user->tenantMemberships()->first()?->tenant_id ?? 1,
            'actor_type' => 'user',
            'actor_id' => $user->id,
            'action' => 'auth.password_reset_completed',
            'resource_type' => 'user',
            'resource_id' => (string) $user->id,
            'context' => [
                'email' => $user->email,
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent(),
            ],
            'occurred_at' => now(),
        ]);

        return redirect()->route('login')->with('success', 'Your password has been reset successfully. You may now sign in with your new credentials.');
    }
}

