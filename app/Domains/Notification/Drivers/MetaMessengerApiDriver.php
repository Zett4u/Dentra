<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class MetaMessengerApiDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        if ($config->mode === 'byo' && empty($credentials['page_access_token'])) {
            return ProviderResult::terminalFailure('Meta Messenger BYO configuration missing page access token.');
        }

        return ProviderResult::success('fb_msg_'.Str::uuid());
    }
}
