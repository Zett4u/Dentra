<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class SesDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        if ($config->mode === 'byo' && empty($credentials['key'])) {
            return ProviderResult::terminalFailure('SES BYO configuration missing AWS access key.');
        }

        return ProviderResult::success('ses_'.Str::uuid());
    }
}
