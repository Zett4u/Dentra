<?php

namespace App\Exceptions;

use RuntimeException;

class AccountLinkingRequiredException extends RuntimeException
{
    public function __construct(
        string $message = 'An account with this email address already exists. Please log in with your credentials to manually link your external account.',
        int $code = 409,
        ?\Throwable $previous = null
    ) {
        parent::__construct($message, $code, $previous);
    }
}
