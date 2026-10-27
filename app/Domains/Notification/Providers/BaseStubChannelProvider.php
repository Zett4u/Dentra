<?php

namespace App\Domains\Notification\Providers;

use App\Domains\Notification\Contracts\ChannelProviderInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;

class BaseStubChannelProvider implements ChannelProviderInterface
{
    /** @var array<NotificationDelivery> */
    protected array $dispatchedDeliveries = [];

    /** @var array<string> */
    protected array $dispatchedIdempotencyKeys = [];

    /** @var array<ProviderResult> */
    protected array $queuedResults = [];

    protected ?ProviderResult $defaultResult = null;

    /** @var callable|null */
    protected $callback = null;

    public function __construct(?ProviderResult $defaultResult = null)
    {
        $this->defaultResult = $defaultResult;
    }

    public function send(NotificationDelivery $delivery): ProviderResult
    {
        $this->dispatchedDeliveries[] = $delivery;
        $this->dispatchedIdempotencyKeys[] = $delivery->idempotency_key;

        if ($this->callback !== null) {
            return ($this->callback)($delivery);
        }

        if (! empty($this->queuedResults)) {
            return array_shift($this->queuedResults);
        }

        if ($this->defaultResult !== null) {
            return $this->defaultResult;
        }

        // Default: generate a unique provider_message_id on success
        return ProviderResult::success('stub-provider-msg-' . bin2hex(random_bytes(8)));
    }

    public function pushResult(ProviderResult $result): self
    {
        $this->queuedResults[] = $result;
        return $this;
    }

    public function willSucceed(?string $providerMessageId = null): self
    {
        $id = $providerMessageId ?? ('stub-provider-msg-' . bin2hex(random_bytes(8)));
        $this->defaultResult = ProviderResult::success($id);
        return $this;
    }

    public function willFailRetryable(string $reason = 'Transient provider network error'): self
    {
        $this->defaultResult = ProviderResult::retryableFailure($reason);
        return $this;
    }

    public function willFailTerminal(string $reason = 'Terminal provider rejection: invalid destination'): self
    {
        $this->defaultResult = ProviderResult::terminalFailure($reason);
        return $this;
    }

    public function setCallback(callable $callback): self
    {
        $this->callback = $callback;
        return $this;
    }

    /**
     * @return array<NotificationDelivery>
     */
    public function getDispatchedDeliveries(): array
    {
        return $this->dispatchedDeliveries;
    }

    public function getLastDelivery(): ?NotificationDelivery
    {
        $count = count($this->dispatchedDeliveries);
        return $count > 0 ? $this->dispatchedDeliveries[$count - 1] : null;
    }

    /**
     * @return array<string>
     */
    public function getDispatchedIdempotencyKeys(): array
    {
        return $this->dispatchedIdempotencyKeys;
    }

    public function reset(): void
    {
        $this->dispatchedDeliveries = [];
        $this->dispatchedIdempotencyKeys = [];
        $this->queuedResults = [];
        $this->defaultResult = null;
        $this->callback = null;
    }
}
