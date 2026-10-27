<?php

namespace App\Http\Controllers\Api;

use App\Domains\Notification\Services\ProviderWebhookProcessor;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProviderWebhookController extends Controller
{
    public function __construct(
        private readonly ProviderWebhookProcessor $processor
    ) {}

    public function handle(string $channel, string $driver, Request $request): JsonResponse
    {
        $payload = $request->all();

        $providerAccountId = (string) ($payload['provider_account_id'] ?? $request->header('X-Provider-Account-Id', 'default_account'));
        $providerMessageId = (string) ($payload['provider_message_id'] ?? $payload['message_id'] ?? $payload['id'] ?? '');
        $eventType = (string) ($payload['event_type'] ?? $payload['event'] ?? 'delivered');
        $recipientRef = $payload['recipient'] ?? $payload['recipient_reference'] ?? $payload['phone'] ?? $payload['email'] ?? null;

        if (empty($providerMessageId)) {
            return response()->json(['error' => 'Missing provider_message_id'], 400);
        }

        $result = $this->processor->ingest(
            $channel,
            $driver,
            $providerAccountId,
            $providerMessageId,
            $eventType,
            $payload,
            $recipientRef
        );

        return response()->json($result, 200);
    }
}
