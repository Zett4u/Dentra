<?php

use App\Http\Controllers\Auth\XoftwareOAuthController;
use App\Http\Controllers\Web\FrontendFoundationController;
use App\Http\Controllers\Web\PatientRegistrationController;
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

// Authenticated Clinic Frontend Shell (S1-05 Foundation & S1-06 Patient Registry UI Shell)
Route::middleware(['auth', 'tenant.context', 'branch.context'])->prefix('app')->group(function () {
    Route::get('/foundation', [FrontendFoundationController::class, 'foundation'])->name('app.foundation');
    Route::get('/patients-shell', [FrontendFoundationController::class, 'patientRegistryShell'])->name('app.patients.shell');
    Route::post('/patients', [PatientRegistrationController::class, 'store'])->name('app.patients.store');
});
