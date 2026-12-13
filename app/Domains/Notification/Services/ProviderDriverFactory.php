<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\Drivers\DisabledExternalChannelDriver;
use App\Domains\Notification\Drivers\GlobeDriver;
use App\Domains\Notification\Drivers\MailgunDriver;
use App\Domains\Notification\Drivers\MetaMessengerApiDriver;
use App\Domains\Notification\Drivers\PlatformDefaultEmailDriver;
use App\Domains\Notification\Drivers\PlatformDefaultMessengerDriver;
use App\Domains\Notification\Drivers\PlatformDefaultSmsDriver;
use App\Domains\Notification\Drivers\PostmarkDriver;
use App\Domains\Notification\Drivers\SemaphoreDriver;
use App\Domains\Notification\Drivers\SesDriver;
use App\Domains\Notification\Drivers\SmtpDriver;
use App\Domains\Notification\Drivers\TwilioDriver;
use App\Domains\Notification\Drivers\WebPushVapidDriver;
use App\Domains\Notification\Drivers\XoftwareGatewayDriver;
use InvalidArgumentException;

class ProviderDriverFactory
{
    public function __construct(
        private readonly ?XoftwareGatewayService $gatewayService = null
    ) {}

    public function make(string $driverName): ChannelDriverInterface
    {
        if ($driverName === 'web_push_vapid') {
            return new WebPushVapidDriver;
        }

        $allowStubs = (bool) config('notifications.external_drivers.allow_stubs', false);
        if (! $allowStubs && $driverName !== 'xoftware_gateway') {
            $supported = [
                'mailgun', 'postmark', 'ses', 'smtp', 'platform_default_email', 'platform_default',
                'twilio', 'globe', 'semaphore', 'platform_default_sms',
                'meta_messenger_api', 'platform_default_messenger',
            ];
            if (in_array($driverName, $supported, true)) {
                return new DisabledExternalChannelDriver($driverName);
            }
        }

        return match ($driverName) {
            'mailgun' => new MailgunDriver,
            'postmark' => new PostmarkDriver,
            'ses' => new SesDriver,
            'smtp' => new SmtpDriver,
            'platform_default_email', 'platform_default' => new PlatformDefaultEmailDriver,

            'xoftware_gateway' => new XoftwareGatewayDriver($this->gatewayService),
            'twilio' => new TwilioDriver,
            'globe' => new GlobeDriver,
            'semaphore' => new SemaphoreDriver,
            'platform_default_sms' => new PlatformDefaultSmsDriver,

            'meta_messenger_api' => new MetaMessengerApiDriver,
            'platform_default_messenger' => new PlatformDefaultMessengerDriver,

            'web_push_vapid' => new WebPushVapidDriver,

            default => throw new InvalidArgumentException("Unknown channel driver: '{$driverName}'"),
        };
    }
}
