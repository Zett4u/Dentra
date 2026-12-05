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

    /** Must be >= the 60s failed_retryable lease set by markFailedRetryable(), or claimForDispatch() refuses the retry. */
    public function backoff(): int
    {
        return 60;
    }

    public function handle(): void
    {
        $delivery = null;
        $claimToken = null;
        if ($this->deliveryId) {
            $claim = NotificationDelivery::claimForDispatch($this->deliveryId, $this->tenantId);
            if (! $claim) {
                return;
            }
            $delivery = $claim['delivery'];
            $claimToken = $claim['claim_token'];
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
                    $delivery->markFailedTerminal('Outbound email blocked by staging recipient safelist.', $claimToken);
                    $delivery->markConfirmedFailed('Outbound email blocked by staging recipient safelist.');
                }

                return;
            }

            if ($delivery) {
                $msgId = ($sent && method_exists($sent, 'getMessageId')) ? $sent->getMessageId() : 'msg_'.Str::lower(Str::random(20));
                $delivery->markSent($claimToken, $msgId);
            }
        } catch (Throwable $e) {
            $sanitizedError = TransactionalEmailService::sanitizeErrorMessage($e->getMessage());
            if ($delivery) {
                $delivery->markFailedRetryable($sanitizedError, 60, $claimToken);
                if ((int) $delivery->attempt_count >= 3) {
                    $delivery->markFailedTerminal('Max delivery attempts exceeded: '.substr($sanitizedError, 0, 180), $claimToken);
                }
            }
            Log::warning('SendStaffPasswordResetEmailJob failed for '.TransactionalEmailService::maskEmail($this->recipientEmail).': '.$sanitizedError);
            throw $e;
        }
    }
}
