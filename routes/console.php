<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

\Illuminate\Support\Facades\Schedule::command('clinic:evaluate-reminders')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

\Illuminate\Support\Facades\Schedule::command('appointments:send-automated-reminders')
    ->hourly()
    ->withoutOverlapping();


\Illuminate\Support\Facades\Schedule::command('calendar:prune-changes')
    ->hourly()
    ->withoutOverlapping();

\Illuminate\Support\Facades\Schedule::command('exports:prune-expired')
    ->daily()
    ->withoutOverlapping();

\Illuminate\Support\Facades\Schedule::command('appointments:mark-elapsed-no-show')
    ->hourly()
    ->withoutOverlapping();

