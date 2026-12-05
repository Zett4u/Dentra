<?php

namespace App\Jobs;

use App\Domains\Notification\Services\TransactionalEmailService;
use App\Mail\ClinicTransactionalMail;
use App\Models\NotificationDelivery;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Support\Testing\Fakes\MailFake;
use Throwable;

class SendStaffPasswordResetEmailJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 30;

    /**
     * @param  array<string, string>  $details
     */
    public function __construct(
        public readonly string $recipientEmail,
        public readonly string $clinicName,
        public readonly string $branchName,
        public readonly string $patientFirstName,
        public readonly string $introMessage,
        public readonly array $details,
        public readonly string $actionUrl,
        public readonly string $footerNote,
        public readonly ?int $tenantId = null,
        public readonly ?int $deliveryId = null,
        public readonly ?int $branchId = null,
        public readonly ?string $replyToEmail = null
    ) {
        $this->onQueue('high');
    }

    public function handle(): void
    {
        $delivery = null;
        if ($this->deliveryId) {
            $delivery = NotificationDelivery::withoutGlobalScopes()->find($this->deliveryId);
            if ($delivery) {
                $delivery->update([
                    'status' => 'processing',
                    'processing_started_at' => now(),
                    'attempt_count' => (int) $delivery->attempt_count + 1,
                ]);
            }
        }

        try {
            $sent = Mail::to($this->recipientEmail)->send(new ClinicTransactionalMail(
                clinicName: $this->clinicName,
                branchName: $this->branchName,
                emailSubject: 'Password Reset Request — DENTRA',
                heading: 'Reset Your DENTRA Password',
                patientFirstName: $this->patientFirstName,
                introMessage: $this->introMessage,
                details: $this->details,
                actionLabel: 'Reset Password Now',
                actionUrl: $this->actionUrl,
                footerNote: $this->footerNote,
                replyToEmail: $this->replyToEmail,
                tenantId: $this->tenantId,
                branchId: $this->branchId
            ));

            if ($sent === null && ! (Mail::getFacadeRoot() instanceof MailFake)) {
                if ($delivery) {
                    $delivery->markFailedTerminal('Outbound email blocked by staging recipient safelist.');
                    $delivery->markConfirmedFailed('Outbound email blocked by staging recipient safelist.');
                }

                return;
            }

            if ($delivery) {
                $msgId = ($sent && method_exists($sent, 'getMessageId')) ? $sent->getMessageId() : 'msg_'.Str::lower(Str::random(20));
                $delivery->markSent(null, $msgId);
                $delivery->markDelivered();
            }
        } catch (Throwable $e) {
            $sanitizedError = substr(preg_replace('/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/', '[REDACTED_EMAIL]', $e->getMessage()) ?? 'Delivery error', 0, 240);
            if ($delivery) {
                $delivery->markFailedRetryable($sanitizedError);
                if ((int) $delivery->attempt_count >= 3) {
                    $delivery->markFailedTerminal('Max delivery attempts exceeded: '.substr($sanitizedError, 0, 180));
                }
            }
            Log::warning('SendStaffPasswordResetEmailJob failed for '.TransactionalEmailService::maskEmail($this->recipientEmail).': '.$sanitizedError);
            throw $e;
        }
    }
}
