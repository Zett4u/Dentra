<?php

namespace App\Services\Auth;

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use SensitiveParameter;

class PasswordRehashService
{
    /**
     * Check and rehash a user's password if the current algorithm or parameters require upgrade.
     */
    public function rehashIfRequired(User $user, #[SensitiveParameter] string $plainPassword): bool
    {
        $currentHash = $user->getAuthPassword();

        if (Hash::needsRehash($currentHash)) {
            $user->forceFill([
                $user->getAuthPasswordName() => Hash::make($plainPassword),
            ])->save();

            return true;
        }

        return false;
    }
}
