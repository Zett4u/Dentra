<?php

namespace App\Console\Commands;

use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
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

    public function handle(ReminderEngineInterface $reminderEngine, AutomatedAppointmentReminderService $autoReminderService): int
    {
        $this->info('Evaluating due appointment reminders...');

        $dispatched = $reminderEngine->evaluateDueReminders();
        $autoDispatched = $autoReminderService->evaluateAutomatedReminders();

        $this->info("Completed reminder evaluation. Dispatched: {$dispatched} reminder instance(s), {$autoDispatched} milestone automated email(s).");

        return self::SUCCESS;
    }
}
