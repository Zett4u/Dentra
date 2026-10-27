<?php

namespace App\Domains\Notification\Contracts;

interface TenantChannelProviderInterface extends ChannelProviderInterface
{
    // Inherits send(NotificationDelivery $delivery): ProviderResult
    // Reads TenantContext / delivery tenant_id internally to resolve credentials and provider account
}
