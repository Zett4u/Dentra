<?php

namespace App\Jobs;

use App\Domains\Reminder\Contracts\ReminderEngineInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class EvaluateRemindersJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /**
     * ID-Only / Parameterless constructor per runtime architecture contract.
     */
    public function __construct() {}

    public function handle(ReminderEngineInterface $reminderEngine): void
    {
        $reminderEngine->evaluateDueReminders();
    }
}
