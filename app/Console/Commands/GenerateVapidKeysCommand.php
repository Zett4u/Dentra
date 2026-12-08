<?php

declare(strict_types=1);

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Minishlink\WebPush\VAPID;

class GenerateVapidKeysCommand extends Command
{
    protected $signature = 'push:generate-vapid-keys';

    protected $description = 'Generate a fresh P-256 VAPID keypair for DENTRA Web Push environment configuration';

    public function handle(): int
    {
        $keys = VAPID::createVapidKeys();

        $this->line('Add these values to your deployment environment (keep VAPID_PRIVATE_KEY secret):');
        $this->newLine();
        $this->line('WEB_PUSH_ENABLED=true');
        $this->line('VAPID_SUBJECT=mailto:support@xoftwarex.com');
        $this->line('VAPID_PUBLIC_KEY='.$keys['publicKey']);
        $this->line('VAPID_PRIVATE_KEY='.$keys['privateKey']);

        return self::SUCCESS;
    }
}
