<?php

namespace App\Domains\Patient\Exceptions;

use RuntimeException;

class InternalSecurityInvariantViolationException extends RuntimeException
{
    protected string $errorCode = 'INTERNAL_SECURITY_INVARIANT_VIOLATION';

    public function __construct(string $message = 'An internal security invariant was violated.')
    {
        parent::__construct($message, 500);
    }

    public function getErrorCode(): string
    {
        return $this->errorCode;
    }
}
