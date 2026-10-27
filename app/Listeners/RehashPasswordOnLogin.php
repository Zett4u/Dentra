<?php

namespace App\Listeners;

use App\Models\User;
use Illuminate\Auth\Events\Attempting;
use Illuminate\Auth\Events\Login;
use Illuminate\Support\Facades\Hash;
use SensitiveParameter;

class RehashPasswordOnLogin
{
    /**
     * Ephemeral storage for plain credentials during an authentication cycle.
     */
    private static ?string $ephemeralPassword = null;

    /**
     * Handle the Attempting event to record the attempted password.
     */
    public function handleAttempting(Attempting $event): void
    {
        if (! empty($event->credentials['password'])) {
            self::$ephemeralPassword = (string) $event->credentials['password'];
        }
    }

    /**
     * Handle the Login event to opportunistically upgrade legacy hashes (e.g. bcrypt -> Argon2id).
     */
    public function handleLogin(Login $event): void
    {
        $user = $event->user;

        if ($user instanceof User && self::$ephemeralPassword !== null) {
            $currentHash = $user->getAuthPassword();

            if (Hash::needsRehash($currentHash)) {
                $user->forceFill([
                    $user->getAuthPasswordName() => Hash::make(self::$ephemeralPassword),
                ])->save();
            }
        }

        self::$ephemeralPassword = null;
    }
}
