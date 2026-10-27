<?php

namespace App\Exceptions;

use RuntimeException;

class ExternalIdentityAlreadyLinkedException extends RuntimeException
{
    public function __construct(
        string $message = 'This external identity is already linked to another account.',
        int $code = 409,
        ?\Throwable $previous = null
    ) {
        parent::__construct($message, $code, $previous);
    }
}
