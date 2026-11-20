import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';
const FIXTURE_IMAGE = path.resolve(process.cwd(), 'tests/fixtures/test_xray.png');

test.describe('DENTRA V2 S1-09.2 & S1-09.3 Clinical Workspace & Parity Verification', () => {
    test.setTimeout(90000);

    test('doctor can use SOAP quick tags, upload attachments, preview in lightbox, and manage treatment ledger', async ({ page }) => {
        // Set standard 1080p desktop viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 1: Login as Doctor via Dev Harness and Enter DCC
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Doctor (PoC)' }).click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        // Ensure an active consultation exists by checking existing workspace or calling next patient
        const workspaceButton = page.getByRole('button', { name: 'Workspace' });
        const hasActivePatient = await workspaceButton.isVisible();

        if (!hasActivePatient) {
            await page.getByRole('button', { name: /Add Walk-In/i }).click();
            await expect(page.getByRole('heading', { name: 'Add Walk-In Patient' })).toBeVisible({ timeout: 5000 });

            const patientSelect = page.locator('select').first();
            await patientSelect.selectOption({ index: 1 });

            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/app/queue/tickets') && (resp.status() === 200 || resp.status() === 201)),
                page.getByRole('button', { name: 'Add to Queue' }).click(),
            ]);

            // Close Walk-in success modal
            const doneButton = page.getByRole('button', { name: 'Done', exact: true });
            await expect(doneButton).toBeVisible({ timeout: 5000 });
            await doneButton.click();
            await expect(doneButton).not.toBeVisible();

            // Call Next patient to operatory
            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/app/queue/call-next') && resp.status() === 200),
                page.getByRole('button', { name: /Call Next/i }).click(),
            ]);

            await expect(page.getByText('IN CONSULTATION')).toBeVisible({ timeout: 5000 });
            await expect(workspaceButton).toBeVisible();
        }

        await workspaceButton.click();

        // Open Full Clinical Workspace
        const fullWorkspaceLink = page.getByRole('link', { name: /Open Full Clinical Workspace/i });
        await expect(fullWorkspaceLink).toBeVisible();

        await Promise.all([
            page.waitForURL('**/app/clinical/encounters/*', { timeout: 15000 }),
            fullWorkspaceLink.click(),
        ]);

        // -------------------------------------------------------------
        // Step 2: Verify Master Workspace Header & Status Strip
        // -------------------------------------------------------------
        await expect(page.getByRole('button', { name: 'Clinical Workspace' })).toBeVisible({ timeout: 10000 });
        await expect(page.getByText('Active In Chair')).toBeVisible();
        await expect(page.getByText('Attending Dentist')).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-clinical-workspace-overview.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 3: Test Legacy V1 SOAP Quick Tags (Manual p. 87)
        // -------------------------------------------------------------
        const complaintBtn = page.getByRole('button', { name: /\+ Complaint/i });
        const findingsBtn = page.getByRole('button', { name: /\+ Findings/i });
        const assessmentBtn = page.getByRole('button', { name: /\+ Assessment/i });
        const planBtn = page.getByRole('button', { name: /\+ Plan/i });

        await expect(complaintBtn).toBeVisible();
        await expect(findingsBtn).toBeVisible();
        await expect(assessmentBtn).toBeVisible();
        await expect(planBtn).toBeVisible();

        // Click quick tag buttons
        await complaintBtn.click();
        await findingsBtn.click();
        await assessmentBtn.click();
        await planBtn.click();

        // Verify Save Now button
        const saveNowBtn = page.getByRole('button', { name: 'Save Now' });
        await expect(saveNowBtn).toBeVisible();
        await saveNowBtn.click();
        await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 5000 });

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-soap-quick-tags.png'),
        });

        // -------------------------------------------------------------
        // Step 4: Test Photos & Clinical Attachments (Manual pp. 80–88)
        // -------------------------------------------------------------
        await expect(page.getByText('Photos & Clinical Attachments')).toBeVisible();
        const badge = page.locator('#cwAttachmentCountBadge');
        await expect(badge).toBeVisible();
        const initialText = await badge.innerText();
        const initialCount = parseInt(initialText.split('/')[0]?.trim() || '0', 10);

        if (initialCount < 5) {
            // Fill Attachment Form
            const typeSelect = page.locator('#cwAttachmentTypeSelect');
            await typeSelect.selectOption('xray');

            const captionInput = page.locator('#cwAttachmentCaptionInput');
            await captionInput.fill('Diagnostic Panoramic X-Ray Pre-Op');

            const fileInput = page.locator('#cwAttachmentFileInput');
            await fileInput.setInputFiles(FIXTURE_IMAGE);

            // Upload attachment
            const uploadBtn = page.locator('#cwUploadAttachmentBtn');
            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/attachments') && resp.status() === 201),
                uploadBtn.click(),
            ]);

            // Verify count updated
            await expect(badge).toHaveText(`${initialCount + 1} / 5`);
        }

        // Click first thumbnail card to open Fullscreen Lightbox Modal (cwLightboxModal parity)
        const firstThumbnail = page.locator('#cwAttachmentGallery .group').first();
        await expect(firstThumbnail).toBeVisible();
        await firstThumbnail.click();

        const lightboxModal = page.locator('#cwLightboxModal');
        await expect(lightboxModal).toBeVisible();
        await expect(page.locator('#cwLightboxRotateBtn')).toBeVisible();
        await expect(page.locator('#cwLightboxDownloadBtn')).toBeVisible();

        // Click Rotate button
        await page.locator('#cwLightboxRotateBtn').click();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-attachments-gallery-and-lightbox.png'),
        });

        // Close Lightbox via ESC
        await page.keyboard.press('Escape');
        await expect(lightboxModal).not.toBeVisible();

        // -------------------------------------------------------------
        // Step 4B: Test FDI 32-Tooth Interactive Odontogram (Manual pp. 68–79, S1-10.1)
        // -------------------------------------------------------------
        const odontogramSection = page.getByTestId('odontogram-section');
        await expect(odontogramSection).toBeVisible();
        await expect(page.getByText(/Interactive (?:5-Surface )?Odontogram/)).toBeVisible();
        await expect(page.getByText(/Upper Arch \(Maxillary/i)).toBeVisible();
        await expect(page.getByText(/Lower Arch \(Mandibular/i)).toBeVisible();

        // Select Tooth 16 and Tooth 26
        const tooth16 = page.getByTestId('tooth-item-16');
        const tooth26 = page.getByTestId('tooth-item-26');
        await tooth16.click();
        await tooth26.click();

        const selectedBadge = page.getByTestId('odontogram-selected-badge');
        await expect(selectedBadge).toHaveText('Selected: 16, 26');

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-10-odontogram-adult-chart.png'),
        });

        // Open Mark Condition modal
        const markConditionBtn = page.getByTestId('odontogram-mark-condition-btn');
        await markConditionBtn.click();
        await expect(page.getByText('Record Tooth Condition')).toBeVisible();

        // Select Caries and surface M
        await page.getByRole('button', { name: /Mesial \(M\)/i }).click();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-10-odontogram-condition-modal.png'),
        });

        // Save condition
        await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/odontogram/conditions') && resp.status() === 200),
            page.getByRole('button', { name: 'Save Condition' }).click(),
        ]);
        await expect(page.getByText('Record Tooth Condition')).not.toBeVisible();

        // Test "Add Row for Selected" bridge to Treatment Ledger (Legacy V1 Parity)
        const tooth14 = page.getByTestId('tooth-item-14');
        await tooth14.click();
        await expect(selectedBadge).toHaveText('Selected: 14');

        const addRowForSelectedBtn = page.getByTestId('odontogram-add-row-btn');
        await expect(addRowForSelectedBtn).toBeEnabled();
        await addRowForSelectedBtn.click();

        // Selection should be cleared
        await expect(selectedBadge).toHaveText('Selected: None');

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-10-odontogram-add-row-bridge.png'),
        });

        // -------------------------------------------------------------
        // Step 5: Test Treatment Ledger & Digital Index Card (Manual pp. 70–77)
        // -------------------------------------------------------------
        await expect(page.getByRole('heading', { name: /Digital Index Card/i })).toBeVisible();

        const initialRowCount = await page.locator('tbody tr input[placeholder*="Procedure description"]').count();

        // Add row 1 via Quick Add (+ Oral Prophylaxis)
        const qpClean = page.getByRole('button', { name: /\+ Oral Prophylaxis/i });
        await qpClean.click();

        // Add row 2 via Quick Add (+ Composite Restoration)
        const qpFill = page.getByRole('button', { name: /\+ Composite Restoration/i });
        await qpFill.click();

        // Verify rows exist
        const procedureInputs = page.locator('tbody tr input[placeholder*="Procedure description"]');
        await expect(procedureInputs).toHaveCount(initialRowCount + 2);

        // Set tooth numbers on the added rows
        const toothInputs = page.locator('tbody tr input[placeholder*="11, 48"]');
        await toothInputs.nth(initialRowCount).fill('11');
        await toothInputs.nth(initialRowCount + 1).fill('16');

        // Adjust row 2 discount to 200 and paid to 500
        const discountInputs = page.locator('tbody tr input[type="number"][placeholder="0.00"]').nth(1);
        await discountInputs.fill('200');

        const paidInputs = page.locator('tbody tr input[type="number"][placeholder="0.00"]').nth(2);
        await paidInputs.fill('500');

        // Save treatment ledger
        const saveLedgerBtn = page.locator('#cwSaveLedgerBtn');
        await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/ledger') && resp.status() === 200),
            saveLedgerBtn.click(),
        ]);

        await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 5000 });
        await expect(page.getByText('Patient Digital Index Running Balance:')).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-treatment-ledger-live-calculation.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 6: Verify Invoices & Billing Tab
        // -------------------------------------------------------------
        const billingTabBtn = page.getByRole('button', { name: /Invoices & Billing/i });
        await billingTabBtn.click();

        await expect(page.getByText('Lifetime Billed')).toBeVisible();
        await expect(page.getByText('Lifetime Paid')).toBeVisible();
        await expect(page.getByText('Outstanding Balance', { exact: true })).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-billing-tab-summary.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 7: Complete Visit with Follow-Up Scheduling & Official Receipt (Manual pp. 89–95)
        // -------------------------------------------------------------
        const completeVisitBtn = page.locator('#cwCompleteVisitHeaderBtn');
        await expect(completeVisitBtn).toBeVisible();
        await completeVisitBtn.click();

        // Verify Complete Visit Modal opens
        const completeModal = page.locator('#cwCompleteVisitModal');
        await expect(completeModal).toBeVisible();
        await expect(page.getByText('Complete Visit & Discharge Patient')).toBeVisible();

        // Select 'Schedule Follow-Up'
        const scheduleCard = completeModal.getByText('Schedule Follow-Up');
        await scheduleCard.click();

        // Fill in follow-up notes & checkout instructions
        const followUpNotesInput = completeModal.locator('input[placeholder*="Suture removal"]');
        await followUpNotesInput.fill('Composite restoration continuation for tooth #16');

        const dischargeTextarea = completeModal.locator('textarea[placeholder*="clinical summary"]');
        await dischargeTextarea.fill('Scaling and initial assessment completed. Patient advised on proper brushing technique.');

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-complete-visit-modal.png'),
        });

        // Submit visit completion
        const finalizeBtn = completeModal.locator('#cwFinalizeCompleteVisitBtn');
        await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/complete') && resp.status() === 200),
            finalizeBtn.click(),
        ]);

        // Verify receipt modal opens with official visit receipt
        const receiptModal = page.locator('#cwReceiptModal');
        await expect(receiptModal).toBeVisible({ timeout: 5000 });
        await expect(receiptModal.getByText(/Official.*Receipt/i)).toBeVisible();
        await expect(receiptModal.getByText('Print Receipt')).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-official-visit-receipt.png'),
        });

        // Click Return to DCC
        await receiptModal.getByRole('link', { name: /Return to DCC/i }).click();
        await expect(page).toHaveURL(/.*\/app\/dcc/);

        // Verify DCC shows chair released
        await expect(page.getByRole('button', { name: /Call Next/i })).toBeVisible({ timeout: 5000 });

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-09-dcc-chair-released.png'),
        });
    });
});
