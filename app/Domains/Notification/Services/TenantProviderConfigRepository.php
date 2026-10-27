<?php

namespace App\Domains\Notification\Services;

use App\Models\TenantProviderConfig;
use Illuminate\Support\Collection;

class TenantProviderConfigRepository
{
    /**
     * Resolve ordered provider chain for a tenant and communication channel.
     * Ordered by priority ASC.
     *
     * @return Collection<int, TenantProviderConfig>
     */
    public function resolveChain(int $tenantId, string $channel): Collection
    {
        $configs = TenantProviderConfig::where('tenant_id', $tenantId)
            ->where('channel', $channel)
            ->whereIn('status', ['active', 'retiring'])
            ->with(['credentials' => function ($q) {
                $q->whereIn('lifecycle', ['active', 'active_rotating', 'retiring'])
                  ->orderBy('credential_version', 'desc');
            }])
            ->orderBy('priority', 'asc')
            ->get();

        if ($configs->isNotEmpty()) {
            return $configs;
        }

        // Fall back to synthetic platform default config if no tenant-specific config exists
        return collect([$this->getPlatformDefaultConfig($tenantId, $channel)]);
    }

    /**
     * Generate synthetic platform default configuration.
     */
    public function getPlatformDefaultConfig(int $tenantId, string $channel): TenantProviderConfig
    {
        $driver = match ($channel) {
            'email' => 'platform_default',
            'sms' => 'platform_default',
            'messenger' => 'platform_default',
            'push' => 'web_push_vapid',
            default => 'platform_default',
        };

        $config = new TenantProviderConfig([
            'tenant_id' => $tenantId,
            'channel' => $channel,
            'driver' => $driver,
            'mode' => 'platform_default',
            'priority' => 1,
            'provider_account_id' => "platform_default_{$channel}",
            'sender_identity' => 'platform_default',
            'status' => 'active',
        ]);
        $config->id = 0; // synthetic

        return $config;
    }
}
