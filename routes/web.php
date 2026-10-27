<?php

use App\Http\Controllers\Auth\XoftwareOAuthController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// External Identity Provider: Server-Side Code Exchange (Section 9B)
Route::post('/auth/xoftware-callback', [XoftwareOAuthController::class, 'exchangeCode'])->name('web.auth.xoftware.callback');
