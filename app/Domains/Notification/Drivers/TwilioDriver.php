<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class TwilioDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        if ($config->mode === 'byo' && empty($credentials['auth_token'])) {
            return ProviderResult::terminalFailure('Twilio BYO configuration missing auth token.');
        }

        return ProviderResult::success('tw_'.Str::uuid());
    }
}
