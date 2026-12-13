<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('clinic:evaluate-reminders')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

Schedule::command('appointments:send-automated-reminders')
    ->hourly()
    ->withoutOverlapping();

Schedule::command('calendar:prune-changes')
    ->hourly()
    ->withoutOverlapping();

Schedule::command('exports:prune-expired')
    ->daily()
    ->withoutOverlapping();

Schedule::command('appointments:mark-elapsed-no-show')
    ->hourly()
    ->withoutOverlapping();

Schedule::command('clinic:process-deliveries --once --batch=50 --lease=60')
    ->everyMinute()
    ->withoutOverlapping();

Schedule::command('clinic:reconcile-queue')
    ->hourly()
    ->withoutOverlapping();

Schedule::command('tenants:reconcile-central')
    ->daily()
    ->when(fn () => filter_var(config('services.xoftware_x.enabled', false), FILTER_VALIDATE_BOOLEAN))
    ->withoutOverlapping();

Schedule::command('realtime:relay-outbox --once --batch=100 --lease=60')
    ->everyMinute()
    ->withoutOverlapping();

Schedule::command('availability:evaluate-followups')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

Schedule::command('followups:evaluate-clinical')
    ->hourly()
    ->withoutOverlapping();
