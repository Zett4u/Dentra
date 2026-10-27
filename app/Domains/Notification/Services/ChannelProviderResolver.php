<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Contracts\ChannelProviderInterface;
use InvalidArgumentException;

class ChannelProviderResolver
{
    /** @var array<string, ChannelProviderInterface> */
    private array $providers = [];

    public function register(string $channel, ChannelProviderInterface $provider): void
    {
        $this->providers[$channel] = $provider;
    }

    public function resolve(string $channel): ChannelProviderInterface
    {
        if (isset($this->providers[$channel])) {
            return $this->providers[$channel];
        }

        throw new InvalidArgumentException("No channel provider registered for [{$channel}].");
    }

    public function has(string $channel): bool
    {
        return isset($this->providers[$channel]);
    }
}
