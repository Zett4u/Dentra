<?php

use App\Http\Controllers\Auth\XoftwareOAuthController;
use App\Http\Controllers\Web\AppointmentCalendarController;
use App\Http\Controllers\Web\AppointmentLifecycleController;
use App\Http\Controllers\Web\CalendarStreamController;
use App\Http\Controllers\Web\FrontendFoundationController;
use App\Http\Controllers\Web\PatientDirectoryController;
use App\Http\Controllers\Web\PatientRegistrationController;
use App\Http\Controllers\Web\WalkInIntakeController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// External Identity Provider: Server-Side Code Exchange (Section 9B)
Route::post('/auth/xoftware-callback', [XoftwareOAuthController::class, 'exchangeCode'])->name('web.auth.xoftware.callback');

// Public Authentication Gateway Notice (Inertia v2)
Route::get('/login', [FrontendFoundationController::class, 'loginNotice'])->name('login');

// Non-Production Development Session Helper (Hard-blocked with 404 outside local/testing)
Route::post('/dev/session-login', [FrontendFoundationController::class, 'establishDevSession'])->name('dev.session.login');

// Authenticated Clinic Frontend Shell & Clinical Operations
Route::middleware(['auth', 'tenant.context', 'branch.context'])->prefix('app')->group(function () {
    Route::get('/foundation', [FrontendFoundationController::class, 'foundation'])->name('app.foundation');
    Route::get('/patients-shell', [FrontendFoundationController::class, 'patientRegistryShell'])->name('app.patients.shell');
    Route::get('/patients', [PatientDirectoryController::class, 'index'])->name('app.patients.index');
    Route::get('/patients/{patient}', [PatientDirectoryController::class, 'show'])->name('app.patients.show');
    Route::patch('/patients/{patient}', [PatientDirectoryController::class, 'update'])->name('app.patients.update');
    Route::post('/patients', [PatientRegistrationController::class, 'store'])->name('app.patients.store');

    // S1-07.1 / S1-07.1A Appointment Scheduling & Calendar
    Route::get('/calendar', [AppointmentCalendarController::class, 'index'])->name('app.calendar.index');
    Route::get('/calendar/events', [AppointmentCalendarController::class, 'events'])->name('app.calendar.events');
    Route::get('/calendar/stream', [CalendarStreamController::class, 'stream'])->name('app.calendar.stream');
    Route::get('/calendar/stream/status', [CalendarStreamController::class, 'status'])->name('app.calendar.stream.status');
    Route::get('/calendar/slots', [AppointmentCalendarController::class, 'slots'])->name('app.calendar.slots');
    Route::post('/appointments', [AppointmentCalendarController::class, 'store'])->name('app.appointments.store');
    Route::patch('/appointments/{appointment}/reschedule', [AppointmentCalendarController::class, 'reschedule'])->name('app.appointments.reschedule');

    // S1-07.3 Appointment Lifecycle Management
    Route::post('/appointments/{appointment}/confirm', [AppointmentLifecycleController::class, 'confirm'])->name('app.appointments.confirm');
    Route::post('/appointments/{appointment}/cancel', [AppointmentLifecycleController::class, 'cancel'])->name('app.appointments.cancel');
    Route::post('/appointments/{appointment}/no-show', [AppointmentLifecycleController::class, 'markNoShow'])->name('app.appointments.no-show');

    // S1-07.2 Walk-In Intake
    Route::post('/walk-ins', [WalkInIntakeController::class, 'store'])->name('app.walk-ins.store');
    Route::get('/walk-ins/today', [WalkInIntakeController::class, 'today'])->name('app.walk-ins.today');
});
