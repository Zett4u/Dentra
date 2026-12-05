<?php

namespace App\Domains\Notification\Concerns;

use Illuminate\Mail\Mailables\Address;
use Symfony\Component\Mime\Address as SymfonyAddress;
use Symfony\Component\Mime\Email;

/**
 * Ensures every clinic transactional Mailable emits at most one intentional Reply-To
 * address, stripping any inherited Mailer::alwaysReplyTo() header before sending.
 */
trait NormalizesClinicReplyTo
{
    /**
     * Resolve a single intentional Reply-To Address list (0 or 1 item).
     *
     * @return array<int, Address>
     */
    protected function resolveSingleReplyTo(?string $preferredEmail, string $preferredName): array
    {
        $trimmed = $preferredEmail !== null ? trim($preferredEmail) : '';
        if ($trimmed !== '' && filter_var($trimmed, FILTER_VALIDATE_EMAIL)) {
            return [new Address($trimmed, $preferredName)];
        }

        $globalReplyTo = trim((string) config('mail.reply_to.address', ''));
        if ($globalReplyTo !== '' && filter_var($globalReplyTo, FILTER_VALIDATE_EMAIL)) {
            $globalName = (string) config('mail.reply_to.name', $preferredName);

            return [new Address($globalReplyTo, $globalName !== '' ? $globalName : $preferredName)];
        }

        return [];
    }

    /**
     * Register a Symfony message customizer that enforces a single Reply-To header.
     *
     * @param  array<int, Address>  $replyToAddresses
     */
    protected function applySingleReplyToHeader(array $replyToAddresses): void
    {
        $single = $replyToAddresses[0] ?? null;

        $this->withSymfonyMessage(function (Email $message) use ($single): void {
            $headers = $message->getHeaders();
            if ($headers->has('Reply-To')) {
                $headers->remove('Reply-To');
            }

            if ($single instanceof Address) {
                $message->replyTo(new SymfonyAddress($single->address, (string) ($single->name ?? '')));
            }
        });
    }
}
