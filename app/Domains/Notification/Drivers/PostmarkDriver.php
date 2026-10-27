<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class PostmarkDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        if ($config->mode === 'byo' && empty($credentials['server_token'])) {
            return ProviderResult::terminalFailure('Postmark BYO configuration missing server token.');
        }

        return ProviderResult::success('pm_'.Str::uuid());
    }
}
