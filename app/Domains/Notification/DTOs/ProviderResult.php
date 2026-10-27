<?php

namespace App\Domains\Notification\DTOs;

final class ProviderResult
{
    private function __construct(
        public readonly string $status,
        public readonly ?string $providerMessageId = null,
        public readonly ?string $errorMessage = null,
        public readonly ?string $partialMessageId = null
    ) {}

    public static function success(string $providerMessageId): self
    {
        return new self(
            status: 'success',
            providerMessageId: $providerMessageId
        );
    }

    public static function retryableFailure(string $reason): self
    {
        return new self(
            status: 'retryable_failure',
            errorMessage: $reason
        );
    }

    public static function terminalFailure(string $reason): self
    {
        return new self(
            status: 'terminal_failure',
            errorMessage: $reason
        );
    }

    public static function uncertainDelivery(string $reason, ?string $partialMessageId = null): self
    {
        return new self(
            status: 'uncertain_delivery',
            providerMessageId: $partialMessageId,
            errorMessage: $reason,
            partialMessageId: $partialMessageId
        );
    }

    public function isSuccess(): bool
    {
        return $this->status === 'success';
    }

    public function isRetryableFailure(): bool
    {
        return $this->status === 'retryable_failure';
    }

    public function isTerminalFailure(): bool
    {
        return $this->status === 'terminal_failure';
    }

    public function isUncertainDelivery(): bool
    {
        return $this->status === 'uncertain_delivery';
    }
}
