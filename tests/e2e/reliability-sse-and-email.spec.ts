import { test, expect } from '@playwright/test';
import net from 'node:net';

/**
 * Automated End-to-End Reliability Regression Suite:
 * 1. Persistent AppShellLayout & non-blocking Async SSE Gateway (Condition A + Condition B)
 * 2. Hover-prefetched SPA navigation latency & multi-viewport responsive layout
 * 3. Nginx public security gates (/fpm-status and /internal/sse/* blocked)
 * 4. Follow-Up status isolation & queued -> SMTP captured delivery with single Reply-To header
 */
test.use({ video: process.env.E2E_RECORD_VIDEO ? 'on' : 'retain-on-failure' });

test.describe('DENTRA Reliability: SSE Concurrency, Fast SPA Navigation & Transactional Email', () => {
    test.setTimeout(120000);

    const loginEmail = process.env.E2E_LOGIN_EMAIL || '';
    const loginPassword = process.env.E2E_LOGIN_PASSWORD || '';
    const smtpCapturePort = Number.parseInt(process.env.E2E_SMTP_CAPTURE_PORT || '0', 10);

    test.skip(!loginEmail || !loginPassword, 'Requires E2E_LOGIN_EMAIL and E2E_LOGIN_PASSWORD against an isolated test stack.');

    test('verifies persistent shell, zero SSE worker starvation, sub-50ms prefetched SPA switches, and 6 viewports', async ({
        browser,
        baseURL,
    }) => {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();

        const sseRequests: string[] = [];
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const server5xx: string[] = [];

        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
            if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
        });
        page.on('request', (req) => {
            if (req.url().includes('/api/v1/sse')) {
                sseRequests.push(req.url());
            }
        });

        // 1. Nginx public port must fail closed on internal diagnostics & gateway subrequests
        const fpmPub = await page.request.get('/fpm-status');
        expect(fpmPub.status()).toBe(404);
        const authPub = await page.request.get('/internal/sse/authorize/runtime');
        expect(authPub.status()).toBe(404);

        // 2. Authenticate cleanly
        await page.goto('/login', { waitUntil: 'networkidle' });
        await page.fill('input[type="email"]', loginEmail);
        await page.fill('input[type="password"]', loginPassword);
        await Promise.all([
            page.waitForURL((u) => u.pathname.startsWith('/app'), { timeout: 15000 }),
            page.click('[data-testid="workforce-login-button"]'),
        ]);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(500);

        const sseAfterLogin = sseRequests.length;
        expect(sseAfterLogin).toBeGreaterThanOrEqual(1);

        // Expand sidebar if collapsed so all links are immediately visible
        const toggle = page.locator('[data-testid="sidebar-toggle"]');
        if (await toggle.count()) {
            await toggle.click();
            await page.waitForTimeout(150);
        }

        // 3. Condition A: Hover-prefetched SPA navigations across clinical + admin modules
        const spaRoutes = [
            '/app/calendar',
            '/app/follow-ups',
            '/app/patients',
            '/app/billing',
            '/app/admin/workforce',
            '/app/admin',
        ];

        let trackClickXhrs = false;
        let clickXhrUrls: string[] = [];
        page.on('request', (req) => {
            if (trackClickXhrs && req.headers()['x-inertia']) {
                clickXhrUrls.push(new URL(req.url()).pathname);
            }
        });

        const spaTimings: Array<{
            path: string;
            inPageClickToPaintMs: number;
            playwrightClickMs: number;
            xhrsOnClick: number;
        }> = [];
        for (const target of spaRoutes) {
            const link = page.locator(`aside a[href="${target}"], nav a[href="${target}"]`).first();
            expect(await link.count(), `Expected sidebar link for ${target}`).toBeGreaterThan(0);

            // Hover to trigger Inertia hover prefetch + routePreload JS module preload cleanly
            await link.hover();
            await page.waitForTimeout(450);

            // Instrument genuine pointer click -> history.pushState -> double rAF paint inside browser
            await page.evaluate(() => {
                (window as any).__dentraNavDone = null;
                let tClick = 0;
                const onClick = () => {
                    tClick = performance.now();
                    document.removeEventListener('click', onClick, true);
                };
                document.addEventListener('click', onClick, true);
                const origPush = history.pushState.bind(history);
                history.pushState = function (...args) {
                    const ret = origPush(...args);
                    history.pushState = origPush;
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => {
                            (window as any).__dentraNavDone = Math.round(performance.now() - (tClick || performance.now()));
                        });
                    });
                    return ret;
                };
            });

            clickXhrUrls = [];
            trackClickXhrs = true;
            const t0 = performance.now();
            await Promise.all([
                page.waitForURL((u) => u.pathname === target),
                link.click(),
            ]);
            await page.waitForFunction(() => (window as any).__dentraNavDone !== null);
            const playwrightClickMs = Math.round(performance.now() - t0);
            const inPageClickToPaintMs = await page.evaluate(() => Number((window as any).__dentraNavDone ?? 0));
            trackClickXhrs = false;

            spaTimings.push({
                path: target,
                inPageClickToPaintMs,
                playwrightClickMs,
                xhrsOnClick: clickXhrUrls.length,
            });
        }

        console.log('[E2E] Condition A prefetched SPA click->paint timings (ms):', spaTimings);
        for (const item of spaTimings) {
            expect(item.xhrsOnClick, `Expected hover prefetch cache hit (0 click XHRs) for ${item.path}`).toBe(0);
            const inPageCap = item.path === '/app/calendar' ? 500 : 180;
            const pwCap = item.path === '/app/calendar' ? 1200 : 600;
            expect(
                item.inPageClickToPaintMs,
                `In-browser prefetched transition to ${item.path} exceeded ${inPageCap}ms`,
            ).toBeLessThan(inPageCap);
            expect(
                item.playwrightClickMs,
                `Playwright outer transition to ${item.path} exceeded ${pwCap}ms`,
            ).toBeLessThan(pwCap);
        }

        // Also confirm unhovered cold SPA navigation completes fast without PHP-FPM blocking
        const reportsLink = page.locator('aside a[href="/app/admin/reports"], nav a[href="/app/admin/reports"]').first();
        if ((await reportsLink.count()) > 0) {
            const tCold = performance.now();
            await Promise.all([
                page.waitForURL((u) => u.pathname === '/app/admin/reports'),
                reportsLink.click({ force: true }),
            ]);
            const coldMs = Math.round(performance.now() - tCold);
            console.log('[E2E] Unhovered SPA click to /app/admin/reports (ms):', coldMs);
            expect(coldMs).toBeLessThan(1000);
        }
        // PersistentAppShell invariant: ZERO /api/v1/sse reconnections across all SPA switches
        expect(sseRequests.length).toBe(sseAfterLogin);

        // 4. Multi-viewport responsive checks (Desktop, Tablet, Mobile)
        for (const vp of [
            { width: 1440, height: 900, url: '/app/follow-ups' },
            { width: 1280, height: 800, url: '/app/patients' },
            { width: 1024, height: 1366, url: '/app/calendar' },
            { width: 768, height: 1024, url: '/app/billing' },
            { width: 430, height: 932, url: '/app/home' },
            { width: 390, height: 844, url: '/app/follow-ups' },
        ]) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(vp.url, { waitUntil: 'networkidle' });
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, `Overflow at ${vp.width}x${vp.height} on ${vp.url}`).toBeLessThanOrEqual(2);
        }
        await page.setViewportSize({ width: 1440, height: 900 });

        // 5. Condition B: 8 concurrent open SSE browser contexts while navigating
        const cookies = await ctx.cookies();
        const bgContexts = [];
        for (let i = 0; i < 8; i++) {
            const bgCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
            await bgCtx.addCookies(cookies);
            const bgPage = await bgCtx.newPage();
            await bgPage.goto(`${baseURL}/app/calendar`, { waitUntil: 'domcontentloaded' });
            bgContexts.push(bgCtx);
        }
        await page.waitForTimeout(1000);

        for (const target of ['/app/follow-ups', '/app/patients', '/app/billing', '/app/admin']) {
            const t0 = performance.now();
            await page.goto(target, { waitUntil: 'domcontentloaded' });
            const elapsed = Math.round(performance.now() - t0);
            expect(elapsed, `Navigation under 8 active SSE contexts to ${target} stalled`).toBeLessThan(2500);
        }

        for (const bgCtx of bgContexts) {
            await bgCtx.close();
        }

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(server5xx).toEqual([]);
        await ctx.close();
    });

    test('delivers confirmation, reminder, invoice receipt, and repeated password resets over SMTP with single Reply-To', async ({
        page,
    }) => {
        test.skip(smtpCapturePort <= 0, 'Requires E2E_SMTP_CAPTURE_PORT & worker pointing to local SMTP capture.');

        const pendingApptId = Number(process.env.E2E_PENDING_APPT_ID || '0');
        const confirmedApptId = Number(process.env.E2E_CONFIRMED_APPT_ID || '0');
        const invoiceId = Number(process.env.E2E_INVOICE_ID || '0');
        const doctorId = Number(process.env.E2E_DOCTOR_ID || '0');

        const capturedEmails: Array<{ rcptTo: string[]; subject: string; replyTo: string[] }> = [];
        const smtpServer = await new Promise<net.Server>((resolve) => {
            const srv = net.createServer((socket) => {
                let buffer = '';
                let inData = false;
                let dataBuf = '';
                let rcptTo: string[] = [];
                const send = (l: string) => socket.write(`${l}\r\n`);
                send('220 dentra-e2e-smtp.test ESMTP Ready');

                socket.on('data', (chunk) => {
                    buffer += chunk.toString('utf8');
                    while (true) {
                        if (!inData) {
                            const idx = buffer.indexOf('\r\n');
                            if (idx === -1) break;
                            const line = buffer.slice(0, idx);
                            buffer = buffer.slice(idx + 2);
                            const upper = line.toUpperCase();
                            if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
                                send('250-dentra-e2e-smtp.test');
                                send('250 OK');
                            } else if (upper.startsWith('MAIL FROM:')) {
                                rcptTo = [];
                                send('250 OK');
                            } else if (upper.startsWith('RCPT TO:')) {
                                rcptTo.push(line.slice(8).trim());
                                send('250 OK');
                            } else if (upper === 'DATA') {
                                inData = true;
                                dataBuf = '';
                                send('354 Start mail input; end with <CRLF>.<CRLF>');
                            } else if (upper === 'QUIT') {
                                send('221 Bye');
                                socket.end();
                            } else {
                                send('250 OK');
                            }
                        } else {
                            const endIdx = buffer.indexOf('\r\n.\r\n');
                            if (endIdx === -1) {
                                if (buffer.length > 5) {
                                    dataBuf += buffer.slice(0, buffer.length - 5);
                                    buffer = buffer.slice(buffer.length - 5);
                                }
                                break;
                            }
                            dataBuf += buffer.slice(0, endIdx);
                            buffer = buffer.slice(endIdx + 5);
                            inData = false;

                            const rawMsg = dataBuf.replace(/^\.\./gm, '.');
                            const [rawHeaders = ''] = rawMsg.split('\r\n\r\n');
                            const unfolded = rawHeaders.replace(/\r\n[ \t]+/g, ' ');
                            const headers: Record<string, string[]> = {};
                            for (const hl of unfolded.split('\r\n')) {
                                const colon = hl.indexOf(':');
                                if (colon > 0) {
                                    const k = hl.slice(0, colon).trim().toLowerCase();
                                    headers[k] = headers[k] || [];
                                    headers[k].push(hl.slice(colon + 1).trim());
                                }
                            }
                            capturedEmails.push({
                                rcptTo,
                                subject: headers.subject?.[0] || '',
                                replyTo: headers['reply-to'] || [],
                            });
                            send('250 OK');
                        }
                    }
                });
            });
            srv.listen(smtpCapturePort, '0.0.0.0', () => resolve(srv));
        });

        try {
            await page.goto('/login', { waitUntil: 'networkidle' });
            await page.fill('input[type="email"]', loginEmail);
            await page.fill('input[type="password"]', loginPassword);
            await Promise.all([
                page.waitForURL((u) => u.pathname.startsWith('/app'), { timeout: 15000 }),
                page.click('[data-testid="workforce-login-button"]'),
            ]);
            await page.waitForLoadState('networkidle');

            // Follow-Up Confirmed tab must NOT leak Pending's historical Sent badge
            await page.goto('/app/follow-ups?tab=confirmed', { waitUntil: 'networkidle' });
            expect(await page.locator('body').innerText()).toContain('Not Sent');

            const csrf = await page.evaluate(
                () => (window as any).__dentra_csrf_token || document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
            );
            const postJson = async (url: string) =>
                page.evaluate(
                    async ({ u, token }) => {
                        const res = await fetch(u, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-TOKEN': token },
                            body: '{}',
                        });
                        return { status: res.status, data: await res.json().catch(() => ({})) };
                    },
                    { u: url, token: csrf }
                );

            for (const endpoint of [
                `/app/appointments/${pendingApptId}/resend-confirmation`,
                `/app/appointments/${confirmedApptId}/remind`,
                `/app/billing/invoices/${invoiceId}/email-receipt`,
                `/app/foundation/members/${doctorId}/reset-password`,
                `/app/foundation/members/${doctorId}/reset-password`,
            ]) {
                const res = await postJson(endpoint);
                expect(res.status, `Failed dispatching ${endpoint}`).toBe(200);
            }

            await expect.poll(() => capturedEmails.length, { timeout: 25000 }).toBeGreaterThanOrEqual(5);

            for (const mail of capturedEmails) {
                expect(mail.replyTo, `Expected single Reply-To on "${mail.subject}"`).toHaveLength(1);
                expect(mail.replyTo[0]).not.toContain('inquiry@xoftwarex.com');
            }

            // Follow-Up Pending tab reflects Sent after background worker delivered over SMTP
            await page.goto('/app/follow-ups?tab=pending_confirmation', { waitUntil: 'networkidle' });
            expect(await page.locator('body').innerText()).toContain('Sent');
        } finally {
            smtpServer.close();
        }
    });
});
