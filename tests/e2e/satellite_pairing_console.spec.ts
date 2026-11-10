import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 — WS1 Secure Satellite Pairing & Platform Connection Console', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('platform operator can inspect connection console, generate pairing request, run diagnostics, and observe sanitized logs', async ({
        page,
    }) => {
        // 1. Establish dev session as Platform Operator
        await page.goto('/login');
        await page.request.post('http://127.0.0.1:8000/dev/session-login', {
            form: {
                role: 'platform_operator',
                redirect_to: '/app/platform/integrations/xoftware',
            },
        });

        // 2. Navigate to Platform Operations console
        await page.goto('http://127.0.0.1:8000/app/platform/integrations/xoftware');
        await page.waitForLoadState('networkidle');

        // Verify title and header elements
        await expect(page.getByRole('heading', { name: 'Xoftware X Control Plane Integration' })).toBeVisible();
        await expect(page.getByText('Platform Operator Boundary (Zero-PHI Protection)')).toBeVisible();
        await expect(page.getByText('Connection Identity & Anchors')).toBeVisible();
        await expect(page.getByText('Enrollment & Pairing Setup')).toBeVisible();

        // 3. Capture initial unconfigured/baseline screenshot
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/ws1-satellite-pairing-console-initial.png',
            fullPage: true,
        });

        // 4. Generate a fresh Ed25519 pairing request
        const generateBtn = page.getByRole('button', { name: 'Generate Pairing Request' });
        await expect(generateBtn).toBeVisible();
        await generateBtn.click();

        // Wait for pairing code box to appear
        await expect(page.getByText('New Single-Use Pairing Request')).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('button', { name: 'Copy Code' })).toBeVisible();

        // 5. Run Live Diagnostics Suite
        const diagBtn = page.getByRole('button', { name: 'Run Diagnostics' });
        await expect(diagBtn).toBeVisible();
        await diagBtn.click();

        // Wait for diagnostic results banner
        await expect(page.getByText('Mutual Verification & Diagnostic Results')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('Satellite Ed25519 Keypair & Storage')).toBeVisible();
        await expect(page.getByText('Audit Security & Zero Secret Leakage')).toBeVisible();

        // 6. Capture comprehensive diagnostics screenshot
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/ws1-satellite-pairing-diagnostics.png',
            fullPage: true,
        });

        // 7. Verify Machine-to-Machine Connection Logs table
        await expect(page.getByText('Recent Machine-to-Machine Connection Logs')).toBeVisible();
        await expect(page.getByText('Zero secrets or PHI recorded')).toBeVisible();
    });

    test('clinical doctor role is strictly blocked from platform operations console with 403', async ({
        page,
    }) => {
        // Establish dev session as Doctor (clinical role)
        await page.request.post('http://127.0.0.1:8000/dev/session-login', {
            form: {
                role: 'doctor',
                redirect_to: '/app/foundation',
            },
        });

        // Attempt accessing platform console
        const response = await page.goto('http://127.0.0.1:8000/app/platform/integrations/xoftware');
        expect(response?.status()).toBe(403);
    });
});
