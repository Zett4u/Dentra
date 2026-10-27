<?php

namespace App\Domains\Notification\Contracts;

use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;

interface ChannelDriverInterface
{
    /**
     * Dispatch delivery payload through concrete driver.
     *
     * @param array<string, mixed> $credentials
     */
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult;
}
