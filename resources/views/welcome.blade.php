<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>{{ config('app.name', 'DENTRA Clinical Platform') }}</title>
        <link rel="icon" type="image/x-icon" href="/favicon.ico">
        <style>
            body {
                margin: 0;
                min-height: 100vh;
                font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                background-color: #f8fafc;
                color: #122a50;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 1.5rem;
            }
            .card {
                max-width: 28rem;
                width: 100%;
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 1rem;
                padding: 2rem;
                box-shadow: 0 12px 30px rgba(18, 42, 80, 0.08);
                text-align: center;
            }
            .badge {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 3rem;
                height: 3rem;
                border-radius: 0.75rem;
                background: #122a50;
                color: #ffffff;
                font-weight: 800;
                letter-spacing: 0.05em;
                margin-bottom: 1rem;
                border-bottom: 3px solid #c5a059;
            }
            h1 {
                margin: 0 0 0.5rem;
                font-size: 1.375rem;
                font-weight: 800;
                color: #122a50;
            }
            p {
                margin: 0 0 1.5rem;
                font-size: 0.875rem;
                line-height: 1.6;
                color: #475569;
            }
            .cta {
                display: inline-block;
                background: #0d9488;
                color: #ffffff;
                text-decoration: none;
                font-weight: 700;
                font-size: 0.875rem;
                padding: 0.75rem 1.5rem;
                border-radius: 0.75rem;
            }
            .cta:hover {
                background: #0f766e;
            }
        </style>
    </head>
    <body>
        <main class="card">
            <div class="badge" aria-hidden="true">DV2</div>
            <h1>DENTRA Clinical Platform</h1>
            <p>
                Enterprise dental operations, clinical records, scheduling, and queue management.
                Proceed to the workforce authentication gateway to sign in.
            </p>
            <a class="cta" href="{{ route('login') }}">Go to Workforce Sign In</a>
        </main>
    </body>
</html>
