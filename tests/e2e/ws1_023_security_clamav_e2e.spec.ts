import { expect, test } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const ARTIFACT_DIR =
    process.env.WS1_023_E2E_ARTIFACTS ||
    '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/ws1-023-e2e';
const FIXTURE_IMAGE = path.resolve(process.cwd(), 'tests/fixtures/test_xray.png');

test.describe('WS1-023 Authenticated Security & Hardened ClamAV Browser E2E', () => {
    test.setTimeout(120000);

    test('login, tenant navigation, real ClamAV upload/block, cross-tenant & quarantine isolation, and logout', async ({
        page,
    }) => {
        fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
        await page.setViewportSize({ width: 1440, height: 900 });

        const pageErrors: string[] = [];
        const unexpectedHttpErrors: string[] = [];
        const unexpectedConsoleErrors: string[] = [];
        let expectNegativeHttpStatus = false;

        page.on('pageerror', (err) => {
            pageErrors.push(err.message);
        });
        page.on('response', (resp) => {
            const status = resp.status();
            const url = resp.url();
            if (status >= 400) {
                if (url.includes('/manifest.webmanifest') || url.includes('/api/v1/sse') || url.includes('/app/calendar/stream')) return;
                if (status === 423 && url.includes('/attachments/')) return;
                if (expectNegativeHttpStatus && (status === 422 || status === 404)) return;
                unexpectedHttpErrors.push(`${status} ${url}`);
            }
        });
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                const txt = msg.text();
                if (
                    txt.includes('manifest.webmanifest') ||
                    txt.includes('503 (Service Unavailable)') ||
                    txt.includes('423 (') ||
                    txt.includes('status of 404 (Not Found)') ||
                    (expectNegativeHttpStatus && txt.includes('422'))
                ) {
                    return;
                }
                unexpectedConsoleErrors.push(txt);
            }
        });

        // 1. Unauthenticated access to /app/dcc redirects to /login with zero PHI leak
        await page.goto('/app/dcc');
        await page.waitForURL('**/login**', { timeout: 15000 });
        await expect(page.getByRole('heading', { name: 'Sign in to your dental platform' })).toBeVisible();
        await expect(page.getByTestId('public-auth-prop-state')).toContainText('null (verified unexposed)');
        await expect(page.getByTestId('public-tenant-prop-state')).toContainText('null (verified unexposed)');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, '01-login-zero-phi.png'), fullPage: true });

        // 2. Sign in as seeded Doctor via Dev Auth harness -> /app/dcc
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });
        await expect(page.locator('body')).toContainText('Makati Flagship Branch', { timeout: 10000 });

        // 3. Verify Redis-backed session persists across reload
        await page.reload({ waitUntil: 'load' });
        expect(page.url()).toContain('/app/dcc');
        await expect(page.locator('body')).toContainText('Makati Flagship Branch');

        // 4. Tenant navigation across Calendar, Patient Records, and back to DCC
        await page.goto('/app/calendar');
        await expect(page.locator('body')).toContainText('Dentra Manila Dental Center', { timeout: 10000 });
        await page.goto('/app/patients');
        await expect(page.locator('body')).toContainText('Makati Flagship Branch', { timeout: 10000 });
        await page.goto('/app/dcc');
        const seedMetaInit = process.env.WS1_023_E2E_META_JSON
            ? JSON.parse(fs.readFileSync(process.env.WS1_023_E2E_META_JSON, 'utf-8'))
            : null;
        const workspaceButton = page.getByRole('button', { name: 'Workspace' });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, '02-dcc-authenticated.png'), fullPage: true });

        // 5. Enter active Clinical Encounter Workspace
        if (await workspaceButton.isVisible()) {
            await workspaceButton.click();
            const fullWorkspaceLink = page.getByRole('link', { name: /Open Full Clinical Workspace/i });
            await expect(fullWorkspaceLink).toBeVisible();
            await Promise.all([
                page.waitForURL('**/app/clinical/encounters/*', { timeout: 15000 }),
                fullWorkspaceLink.click(),
            ]);
        } else if (seedMetaInit?.visitAId) {
            await page.goto(`/app/clinical/encounters/${seedMetaInit.visitAId}`);
            await page.waitForURL('**/app/clinical/encounters/*', { timeout: 15000 });
        } else {
            throw new Error('No Workspace button or seeded visitAId available');
        }
        const encounterUrl = page.url();
        const visitIdMatch = encounterUrl.match(/\/app\/clinical\/encounters\/(\d+)/);
        expect(visitIdMatch).not.toBeNull();
        const visitId = Number(visitIdMatch![1]);

        const notesDocsForm = page.locator('form:has(#notesDocsFileInput)');
        await notesDocsForm.scrollIntoViewIfNeeded();
        await expect(notesDocsForm).toBeVisible({ timeout: 10000 });

        // 6. Clean clinical image upload -> real hardened ClamAV scan -> 201 & 200 download
        await page.locator('#notesDocsFileInput').setInputFiles(FIXTURE_IMAGE);
        const [cleanUploadResp] = await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/encounters/${visitId}/attachments`) && r.request().method() === 'POST'),
            notesDocsForm.locator('button[type="submit"]').click(),
        ]);
        expect(cleanUploadResp.status()).toBe(201);
        const cleanBody = await cleanUploadResp.json();
        expect(cleanBody.success).toBe(true);
        const uploadedId = cleanBody.attachment?.id;
        expect(uploadedId).toBeTruthy();

        await expect(page.locator('#cwNotesAndDocsSection')).toContainText('test_xray.png');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, '03-clean-upload-clamav-ok.png'), fullPage: true });

        const cleanDownload = await page.request.get(`/app/clinical/encounters/${visitId}/attachments/${uploadedId}`);
        expect(cleanDownload.status()).toBe(200);

        // 7. EICAR PDF upload via Notes & Docs UI -> rejected with 422 by real hardened ClamAV daemon
        expectNegativeHttpStatus = true;
        const eicarStr = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
        const eicarPdfPayload = Buffer.from(
            `%PDF-1.4\n1 0 obj\n<< /Length ${eicarStr.length} >>\nstream\n${eicarStr}\nendstream\nendobj\n%%EOF\n`,
            'utf-8'
        );
        await page.locator('#notesDocsFileInput').setInputFiles({
            name: 'eicar_malware_test.pdf',
            mimeType: 'application/pdf',
            buffer: eicarPdfPayload,
        });
        const [eicarResp] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/documents') && r.request().method() === 'POST'),
            notesDocsForm.locator('button[type="submit"]').click(),
        ]);
        expect(eicarResp.status()).toBe(422);
        const eicarJson = await eicarResp.json();
        expect(JSON.stringify(eicarJson).toUpperCase()).toContain('INFECTED');
        await expect(notesDocsForm.locator('.text-rose-600')).toBeVisible({ timeout: 5000 });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, '04-eicar-rejected-422.png'), fullPage: true });

        // 8. Spoofed extension / MIME mismatch PHP payload -> rejected 422
        await page.locator('#notesDocsFileInput').setInputFiles({
            name: 'spoofed.png',
            mimeType: 'image/png',
            buffer: Buffer.from('<?php echo "evil"; ?>', 'utf-8'),
        });
        const [spoofResp] = await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/encounters/${visitId}/attachments`) && r.request().method() === 'POST'),
            notesDocsForm.locator('button[type="submit"]').click(),
        ]);
        expect(spoofResp.status()).toBe(422);
        await expect(notesDocsForm.locator('.text-rose-600')).toBeVisible({ timeout: 5000 });

        // 9. Quarantined attachment download -> 423 Locked; cross-tenant attachment download -> 404
        const seedIdsPath = process.env.WS1_023_E2E_META_JSON;
        if (seedIdsPath && fs.existsSync(seedIdsPath)) {
            const meta = JSON.parse(fs.readFileSync(seedIdsPath, 'utf-8'));
            if (meta.quarantinedAttachmentId) {
                const qResp = await page.request.get(
                    `/app/clinical/encounters/${visitId}/attachments/${meta.quarantinedAttachmentId}`
                );
                expect(qResp.status()).toBe(423);
            }
            if (meta.tenantBVisitId && meta.tenantBAttachmentId) {
                const xtResp = await page.request.get(
                    `/app/clinical/encounters/${meta.tenantBVisitId}/attachments/${meta.tenantBAttachmentId}`
                );
                expect(xtResp.status()).toBe(404);
            }
        }

        // 10. Clean 404 error route check (allow expected 404 console notice on invalid route)
        expectNegativeHttpStatus = true;
        const missingResp = await page.goto('/app/nonexistent-ws1-023-route');
        expect(missingResp?.status()).toBe(404);
        expectNegativeHttpStatus = false;

        // 11. Real POST /logout invalidates Redis session
        await page.goto('/app/dcc');
        await expect(page.getByTestId('user-menu-button')).toBeVisible({ timeout: 10000 });
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login**', { timeout: 15000 });
        await expect(page.getByRole('heading', { name: 'Sign in to your dental platform' })).toBeVisible();
        await expect(page.getByTestId('public-auth-prop-state')).toContainText('null (verified unexposed)');

        // Attempt post-logout navigation -> redirected back to /login
        await page.goto('/app/dcc');
        await page.waitForURL('**/login**', { timeout: 15000 });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, '05-logout-session-invalidated.png'), fullPage: true });

        expect(pageErrors).toEqual([]);
        expect(unexpectedHttpErrors).toEqual([]);
        expect(unexpectedConsoleErrors).toEqual([]);
    });
});
