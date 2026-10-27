<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class GlobeDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        return ProviderResult::success('globe_'.Str::uuid());
    }
}
