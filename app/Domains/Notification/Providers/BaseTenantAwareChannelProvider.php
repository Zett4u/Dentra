<?php

namespace App\Domains\Notification\Providers;

use App\Context\TenantContext;
use App\Domains\Notification\Contracts\TenantChannelProviderInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\ProviderDriverFactory;
use App\Domains\Notification\Services\TenantProviderConfigRepository;
use App\Models\NotificationDelivery;
use Illuminate\Support\Facades\Log;
use Throwable;

abstract class BaseTenantAwareChannelProvider implements TenantChannelProviderInterface
{
    public function __construct(
        protected readonly TenantProviderConfigRepository $configRepo,
        protected readonly ProviderDriverFactory $driverFactory,
        protected readonly CredentialEncryptionService $cryptoService,
        protected readonly string $channel
    ) {}

    public function send(NotificationDelivery $delivery): ProviderResult
    {
        $tenantId = (int) ($delivery->tenant_id ?? TenantContext::current()?->getTenantId() ?? 1);

        // Resolve priority-ordered provider configs for this tenant and channel
        $configs = $this->configRepo->resolveChain($tenantId, $this->channel);

        if ($configs->isEmpty()) {
            return ProviderResult::terminalFailure("No active provider configurations found for channel '{$this->channel}'.");
        }

        $lastTerminalError = null;

        foreach ($configs as $config) {
            // Decrypt credentials if BYO mode
            $credentials = [];
            if ($config->mode === 'byo') {
                $activeCred = $config->activeCredential();
                if ($activeCred) {
                    try {
                        $isRetry = $delivery->attempt_count > 0;
                        $credentials = $this->cryptoService->decryptCredential($activeCred, $isRetry);
                    } catch (Throwable $e) {
                        Log::warning("Failed to decrypt credentials for config {$config->id}: {$e->getMessage()}");
                        $lastTerminalError = "Credential resolution failed: {$e->getMessage()}";
                        continue; // try next provider in chain
                    }
                } else {
                    $lastTerminalError = "BYO config {$config->id} has no active credential version.";
                    continue;
                }
            }

            try {
                $driver = $this->driverFactory->make($config->driver);
                $result = $driver->dispatch($delivery, $config, $credentials);

                // Section 8C: Fallback Policy By Result Type
                if ($result->isSuccess()) {
                    return $result;
                }

                if ($result->isUncertainDelivery()) {
                    // Section 8C: Uncertain delivery must NOT trigger immediate fallback
                    Log::info("Provider dispatch uncertain on driver {$config->driver}", [
                        'delivery_id' => $delivery->id,
                        'partial_message_id' => $result->partialMessageId,
                    ]);
                    return $result;
                }

                if ($result->isRetryableFailure()) {
                    // Retry on same driver via lease backoff
                    return $result;
                }

                // If terminalFailure, fallback to next driver in chain
                $lastTerminalError = $result->errorMessage;
                Log::warning("Driver {$config->driver} returned terminalFailure, falling back to next driver in chain", [
                    'delivery_id' => $delivery->id,
                    'error' => $lastTerminalError,
                ]);
            } catch (Throwable $e) {
                Log::error("Driver {$config->driver} thrown exception: {$e->getMessage()}");
                $lastTerminalError = "Driver exception: {$e->getMessage()}";
            }
        }

        return ProviderResult::terminalFailure($lastTerminalError ?? "All configured providers failed for channel '{$this->channel}'.");
    }
}
