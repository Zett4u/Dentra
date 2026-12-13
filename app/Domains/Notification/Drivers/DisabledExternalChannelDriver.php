<?php

declare(strict_types=1);

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;

/**
 * Fail-closed Gate 5 guard preventing unimplemented external drivers from emitting
 * synthetic success IDs when NOTIFICATION_ALLOW_STUB_DRIVERS is disabled.
 */
class DisabledExternalChannelDriver implements ChannelDriverInterface
{
    public function __construct(
        private readonly string $driverName
    ) {}

    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        return ProviderResult::terminalFailure(
            "External notification driver [{$this->driverName}] is disabled until live provider integration is configured."
        );
    }
}
