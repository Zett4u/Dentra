<?php

namespace App\Domains\Notification\Providers;

use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\ProviderDriverFactory;
use App\Domains\Notification\Services\TenantProviderConfigRepository;

class TenantAwareMessengerProvider extends BaseTenantAwareChannelProvider
{
    public function __construct(
        TenantProviderConfigRepository $configRepo,
        ProviderDriverFactory $driverFactory,
        CredentialEncryptionService $cryptoService
    ) {
        parent::__construct($configRepo, $driverFactory, $cryptoService, 'messenger');
    }
}
