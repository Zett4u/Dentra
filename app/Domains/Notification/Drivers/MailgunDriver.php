<?php

namespace App\Domains\Notification\Drivers;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;
use App\Models\TenantProviderConfig;
use Illuminate\Support\Str;

class MailgunDriver implements ChannelDriverInterface
{
    public function dispatch(
        NotificationDelivery $delivery,
        TenantProviderConfig $config,
        array $credentials = []
    ): ProviderResult {
        // Enforce credential presence for BYO
        if ($config->mode === 'byo' && empty($credentials['api_key'])) {
            return ProviderResult::terminalFailure('Mailgun BYO configuration missing API key.');
        }

        // Generate provider message reference
        $providerMessageId = 'mg_'.Str::uuid();

        return ProviderResult::success($providerMessageId);
    }
}
