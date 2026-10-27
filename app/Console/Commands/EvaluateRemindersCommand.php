<?php

namespace App\Console\Commands;

use App\Domains\Reminder\Contracts\ReminderEngineInterface;
use Illuminate\Console\Command;

class EvaluateRemindersCommand extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'clinic:evaluate-reminders';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Evaluate due patient reminder instances and schedule delivery attempts';

    public function handle(ReminderEngineInterface $reminderEngine): int
    {
        $this->info('Evaluating due appointment reminders...');

        $dispatched = $reminderEngine->evaluateDueReminders();

        $this->info("Completed reminder evaluation. Dispatched: {$dispatched} reminder instance(s).");

        return self::SUCCESS;
    }
}
