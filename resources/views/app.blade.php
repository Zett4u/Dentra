@php
    $originPwa = app(\App\Domains\Tenant\Services\PwaBrandingService::class)->resolveHeadMeta(request());
@endphp
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" class="h-full bg-slate-50">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <meta name="csrf-token" content="{{ csrf_token() }}">
        <meta name="theme-color" content="{{ $originPwa['theme_color'] }}">
        <meta name="mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-status-bar-style" content="default">
        <meta name="apple-mobile-web-app-title" content="{{ $originPwa['short_name'] }}">
        @if ($originPwa['origin_branded'] && $originPwa['apple_touch_icon'] !== '/images/pwa/apple-touch-icon.png')
            <link rel="icon" type="image/png" href="{{ $originPwa['apple_touch_icon'] }}">
        @else
            <link rel="icon" type="image/png" sizes="48x48" href="/images/pwa/favicon-48x48.png">
            <link rel="icon" type="image/png" sizes="32x32" href="/images/pwa/favicon-32x32.png">
            <link rel="icon" type="image/png" sizes="16x16" href="/images/pwa/favicon-16x16.png">
            <link rel="icon" type="image/svg+xml" href="/images/pwa/dentra-icon.svg">
            <link rel="icon" type="image/x-icon" href="/favicon.ico">
        @endif
        <link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">
        <link rel="apple-touch-icon" sizes="180x180" href="{{ $originPwa['apple_touch_icon'] }}">
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet">
        <title inertia>{{ config('app.name', 'DENTRA Clinical Platform') }}</title>
        <script src="/images/pwa/install-capture.js"></script>
        @viteReactRefresh
        @vite(['resources/css/app.css', 'resources/js/app.tsx'])
        @inertiaHead
        <style>
            #dentra-boot-splash {
                position: fixed;
                inset: 0;
                z-index: 9999;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 0.75rem;
                background: #ffffff;
                color: #122a50;
                transition: opacity 140ms ease-out;
                pointer-events: none;
            }
            #dentra-boot-splash[data-ready="true"] {
                opacity: 0;
            }
            @media (prefers-reduced-motion: reduce) {
                #dentra-boot-splash {
                    transition: none;
                }
            }
        </style>
    </head>
    <body class="h-full font-sans text-slate-900 antialiased selection:bg-[#C5A059] selection:text-slate-950">
        <div id="dentra-boot-splash" aria-hidden="true">
            <img
                src="{{ $originPwa['origin_branded'] ? $originPwa['apple_touch_icon'] : '/images/pwa/icon-192.png' }}"
                alt=""
                width="64"
                height="64"
                style="width:64px;height:64px;object-fit:contain;border-radius:14px;"
            >
            <div style="font-family:Inter,system-ui,sans-serif;font-size:15px;font-weight:700;letter-spacing:0.06em;color:{{ $originPwa['theme_color'] }};">
                {{ $originPwa['origin_branded'] ? $originPwa['short_name'] : 'DENTRA' }}
            </div>
        </div>
        @inertia
    </body>
</html>
