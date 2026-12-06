<?php

namespace App\Console\Commands;

use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
use Illuminate\Console\Command;

class SendAutomatedAppointmentRemindersCommand extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'appointments:send-automated-reminders
                            {--date= : Custom reference date (YYYY-MM-DD) for evaluation}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Evaluate and dispatch automated appointment confirmation requests and reminders for 1 week left and 1 day left milestones.';

    public function handle(AutomatedAppointmentReminderService $service): int
    {
        $customDate = $this->option('date');
        $this->info('Evaluating automated appointment reminders (1 week and 1 day left for confirmed & pending confirmation)...');

        $count = $service->evaluateAutomatedReminders($customDate);

        $this->info("Completed automated reminder evaluation. Dispatched {$count} email(s).");

        return self::SUCCESS;
    }
}
