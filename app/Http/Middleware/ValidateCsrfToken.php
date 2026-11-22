<?php

namespace App\Http\Middleware;

use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Cookie\CookieValuePrefix;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken as BaseValidateCsrfToken;

class ValidateCsrfToken extends BaseValidateCsrfToken
{
    /**
     * Determine if the session and input CSRF tokens match.
     *
     * In addition to default verification, if a stale or mismatched X-CSRF-TOKEN header was sent
     * from a long-lived single-page application DOM element, verify against the fresh decrypted
     * X-XSRF-TOKEN cookie header before rejecting the request.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return bool
     */
    protected function tokensMatch($request)
    {
        if (parent::tokensMatch($request)) {
            return true;
        }

        // Fallback: check if the fresh X-XSRF-TOKEN cookie header matches session token
        if ($header = $request->header('X-XSRF-TOKEN')) {
            try {
                $token = CookieValuePrefix::remove($this->encrypter->decrypt($header, static::serialized()));

                return is_string($request->session()->token()) &&
                       is_string($token) &&
                       hash_equals($request->session()->token(), $token);
            } catch (DecryptException) {
                return false;
            }
        }

        return false;
    }
}
