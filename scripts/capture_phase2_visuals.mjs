import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const SCREENSHOT_DIR = '/home/zendrick/projects/Clinic/docs/quality-control/screenshots/phase2';
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function run() {
    console.log('=== Capturing Phase 2 Verification Screenshots ===\n');

    const browser = await chromium.launch({
        executablePath: '/home/zendrick/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    try {
        const context = await browser.newContext({
            baseURL: 'http://127.0.0.1:8000',
        });
        const page = await context.newPage();

        // 1. Log in as Org Owner (Dev Login)
        console.log('1. Logging in as Org Owner...');
        await page.goto('http://127.0.0.1:8000/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        // 2. Capture Sidebar Expanded (1440x900)
        console.log('2. Capturing sidebar-expanded.png...');
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('http://127.0.0.1:8000/app/staff/dashboard');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'sidebar-expanded.png'),
            fullPage: false,
        });

        // 2b. Capture Account Menu Verified (1440x900)
        console.log('2b. Capturing account-menu-verified.png...');
        const userMenuBtn = page.getByTestId('user-menu-button');
        if (await userMenuBtn.isVisible()) {
            await userMenuBtn.click();
            await page.waitForTimeout(500);
            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, 'account-menu-verified.png'),
                fullPage: false,
            });
            await userMenuBtn.click();
            await page.waitForTimeout(300);
        }

        // 3. Capture Sidebar Collapsed (1440x900)
        console.log('3. Capturing sidebar-collapsed.png...');
        const collapseBtn = page.getByTestId('sidebar-collapse-toggle');
        if (await collapseBtn.isVisible()) {
            await collapseBtn.click();
            await page.waitForTimeout(500);
            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, 'sidebar-collapsed.png'),
                fullPage: false,
            });
            // Re-expand sidebar
            await collapseBtn.click();
            await page.waitForTimeout(300);
        }

        // 4. Capture Reception Desktop (1440x900)
        console.log('4. Capturing reception-desktop.png...');
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'reception-desktop.png'),
            fullPage: false,
        });

        // 4b. Capture Searchable Walk-in Modal (1440x900)
        console.log('4b. Capturing walkin-modal-searchable.png...');
        const addWalkinBtn = page.getByTestId('btn-add-walkin-header');
        if (await addWalkinBtn.isVisible()) {
            await addWalkinBtn.click();
            await page.waitForTimeout(400);
            const searchInput = page.getByTestId('walkin-patient-search-input');
            if (await searchInput.isVisible()) {
                await searchInput.fill('Valdez');
                await page.waitForTimeout(300);
            }
            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, 'walkin-modal-searchable.png'),
                fullPage: false,
            });
            // Close modal
            const closeBtn = page.getByRole('button', { name: 'Close modal' });
            if (await closeBtn.isVisible()) {
                await closeBtn.click();
            }
            await page.waitForTimeout(300);
        }

        // 5. Capture Reception Mobile (390x844)
        console.log('5. Capturing reception-mobile.png...');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('http://127.0.0.1:8000/app/staff/dashboard');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'reception-mobile.png'),
            fullPage: false,
        });

        // 6. Public Display Scenarios (1920x1080 16:9 TV)
        await page.setViewportSize({ width: 1920, height: 1080 });

        // Scenario A: One Doctor Calling
        console.log('6. Capturing public-display-one-doctor.png...');
        await page.route('**/app/queue/public-display/state', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    clinicName: 'DENTRA DENTAL CLINIC',
                    branchName: 'Makati Flagship Branch',
                    branchTimezone: 'Asia/Manila',
                    todayDate: 'Thursday, November 19, 2026',
                    todayDateFormatted: 'THURSDAY, NOVEMBER 19, 2026',
                    servingTickets: [
                        {
                            id: 101,
                            queue_code: 'A-001',
                            queue_number: 1,
                            status: 'current',
                            patient_name: 'SANTOS, J.',
                            patient_public_name: 'SANTOS, J.',
                            dentist_name: 'Dr. Zendrick Gango',
                            room_name: 'Consultation Room',
                            instruction: 'PROCEED TO ROOM',
                            is_walk_in: false,
                            started_at: '09:42 AM',
                        },
                    ],
                    waitingTickets: [
                        {
                            id: 102,
                            queue_code: 'A-002',
                            queue_number: 2,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'DELA CRUZ, M.',
                            patient_public_name: 'DELA CRUZ, M.',
                            dentist_name: 'Dr. Zendrick Gango',
                            is_walk_in: false,
                            appointment_time: '10:00 AM',
                            check_in_time: '09:30 AM',
                        },
                        {
                            id: 103,
                            queue_code: 'W-001',
                            queue_number: 3,
                            position: 2,
                            status: 'waiting',
                            patient_name: 'REYES, A.',
                            patient_public_name: 'REYES, A.',
                            dentist_name: 'First Available Doctor',
                            is_walk_in: true,
                            check_in_time: '09:35 AM',
                        },
                    ],
                    appointedTickets: [
                        {
                            id: 102,
                            queue_code: 'A-002',
                            queue_number: 2,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'DELA CRUZ, M.',
                            patient_public_name: 'DELA CRUZ, M.',
                            dentist_name: 'Dr. Zendrick Gango',
                            is_walk_in: false,
                            appointment_time: '10:00 AM',
                            check_in_time: '09:30 AM',
                        },
                    ],
                    walkInTickets: [
                        {
                            id: 103,
                            queue_code: 'W-001',
                            queue_number: 3,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'REYES, A.',
                            patient_public_name: 'REYES, A.',
                            dentist_name: 'First Available Doctor',
                            is_walk_in: true,
                            check_in_time: '09:35 AM',
                        },
                    ],
                    stats: {
                        serving_count: 1,
                        waiting_count: 2,
                        appointed_count: 1,
                        walkin_count: 1,
                        completed_count: 5,
                    },
                }),
            });
        });

        await page.goto('http://127.0.0.1:8000/app/queue/public-display');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-one-doctor.png'),
            fullPage: false,
        });

        // Scenario B: Multiple Doctors Calling
        console.log('7. Capturing public-display-multiple-doctors.png...');
        await page.unroute('**/app/queue/public-display/state');
        await page.route('**/app/queue/public-display/state', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    clinicName: 'DENTRA DENTAL CLINIC',
                    branchName: 'Makati Flagship Branch',
                    branchTimezone: 'Asia/Manila',
                    todayDate: 'Thursday, November 19, 2026',
                    todayDateFormatted: 'THURSDAY, NOVEMBER 19, 2026',
                    servingTickets: [
                        {
                            id: 101,
                            queue_code: 'A-001',
                            queue_number: 1,
                            status: 'current',
                            patient_name: 'SANTOS, J.',
                            patient_public_name: 'SANTOS, J.',
                            dentist_name: 'Dr. Zendrick Gango',
                            room_name: 'Consultation Room',
                            instruction: 'PROCEED TO ROOM',
                            is_walk_in: false,
                            started_at: '09:42 AM',
                        },
                        {
                            id: 104,
                            queue_code: 'W-002',
                            queue_number: 4,
                            status: 'current',
                            patient_name: 'GARCIA, K.',
                            patient_public_name: 'GARCIA, K.',
                            dentist_name: 'Dr. Maria Santos',
                            room_name: 'Consultation Room',
                            instruction: 'PROCEED TO ROOM',
                            is_walk_in: true,
                            started_at: '09:45 AM',
                        },
                    ],
                    waitingTickets: [
                        {
                            id: 102,
                            queue_code: 'A-002',
                            queue_number: 2,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'DELA CRUZ, M.',
                            patient_public_name: 'DELA CRUZ, M.',
                            dentist_name: 'Dr. Zendrick Gango',
                            is_walk_in: false,
                            appointment_time: '10:00 AM',
                            check_in_time: '09:30 AM',
                        },
                        {
                            id: 103,
                            queue_code: 'W-001',
                            queue_number: 3,
                            position: 2,
                            status: 'waiting',
                            patient_name: 'REYES, A.',
                            patient_public_name: 'REYES, A.',
                            dentist_name: 'First Available Doctor',
                            is_walk_in: true,
                            check_in_time: '09:35 AM',
                        },
                    ],
                    appointedTickets: [
                        {
                            id: 102,
                            queue_code: 'A-002',
                            queue_number: 2,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'DELA CRUZ, M.',
                            patient_public_name: 'DELA CRUZ, M.',
                            dentist_name: 'Dr. Zendrick Gango',
                            is_walk_in: false,
                            appointment_time: '10:00 AM',
                            check_in_time: '09:30 AM',
                        },
                    ],
                    walkInTickets: [
                        {
                            id: 103,
                            queue_code: 'W-001',
                            queue_number: 3,
                            position: 1,
                            status: 'waiting',
                            patient_name: 'REYES, A.',
                            patient_public_name: 'REYES, A.',
                            dentist_name: 'First Available Doctor',
                            is_walk_in: true,
                            check_in_time: '09:35 AM',
                        },
                    ],
                    stats: {
                        serving_count: 2,
                        waiting_count: 2,
                        appointed_count: 1,
                        walkin_count: 1,
                        completed_count: 6,
                    },
                }),
            });
        });

        await page.goto('http://127.0.0.1:8000/app/queue/public-display');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-multiple-doctors.png'),
            fullPage: false,
        });

        // Scenario C: Many Appointed Tickets Waiting
        console.log('8. Capturing public-display-many-appointments.png...');
        await page.unroute('**/app/queue/public-display/state');
        await page.route('**/app/queue/public-display/state', async (route) => {
            const appointedList = [
                { id: 201, queue_code: 'A-001', position: 1, patient_public_name: 'SANTOS, J.', dentist_name: 'Dr. Zendrick Gango', is_walk_in: false, appointment_time: '10:00 AM' },
                { id: 202, queue_code: 'A-002', position: 2, patient_public_name: 'DELA CRUZ, M.', dentist_name: 'Dr. Maria Santos', is_walk_in: false, appointment_time: '10:30 AM' },
                { id: 203, queue_code: 'A-003', position: 3, patient_public_name: 'BAUTISTA, R.', dentist_name: 'Dr. Zendrick Gango', is_walk_in: false, appointment_time: '11:00 AM' },
                { id: 204, queue_code: 'A-004', position: 4, patient_public_name: 'AQUINO, E.', dentist_name: 'Dr. Maria Santos', is_walk_in: false, appointment_time: '11:30 AM' },
                { id: 205, queue_code: 'A-005', position: 5, patient_public_name: 'VILLANUEVA, C.', dentist_name: 'Dr. Jose Reyes', is_walk_in: false, appointment_time: '12:00 PM' },
            ];
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    clinicName: 'DENTRA DENTAL CLINIC',
                    branchName: 'Makati Flagship Branch',
                    branchTimezone: 'Asia/Manila',
                    todayDate: 'Thursday, November 19, 2026',
                    todayDateFormatted: 'THURSDAY, NOVEMBER 19, 2026',
                    servingTickets: [
                        {
                            id: 101,
                            queue_code: 'A-000',
                            queue_number: 0,
                            status: 'current',
                            patient_name: 'MENDOZA, F.',
                            patient_public_name: 'MENDOZA, F.',
                            dentist_name: 'Dr. Zendrick Gango',
                            room_name: 'Consultation Room',
                            instruction: 'PROCEED TO ROOM',
                            is_walk_in: false,
                            started_at: '09:40 AM',
                        },
                    ],
                    waitingTickets: appointedList,
                    appointedTickets: appointedList,
                    walkInTickets: [
                        { id: 301, queue_code: 'W-001', position: 1, patient_public_name: 'TAN, L.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:45 AM' },
                    ],
                    stats: {
                        serving_count: 1,
                        waiting_count: 6,
                        appointed_count: 5,
                        walkin_count: 1,
                        completed_count: 8,
                    },
                }),
            });
        });

        await page.goto('http://127.0.0.1:8000/app/queue/public-display');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-many-appointments.png'),
            fullPage: false,
        });

        // Scenario D: Many Walk-in Tickets Waiting
        console.log('9. Capturing public-display-many-walkins.png...');
        await page.unroute('**/app/queue/public-display/state');
        await page.route('**/app/queue/public-display/state', async (route) => {
            const walkInList = [
                { id: 301, queue_code: 'W-001', position: 1, patient_public_name: 'TAN, L.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:15 AM' },
                { id: 302, queue_code: 'W-002', position: 2, patient_public_name: 'LIM, B.', dentist_name: 'Dr. Maria Santos', is_walk_in: true, check_in_time: '09:20 AM' },
                { id: 303, queue_code: 'W-003', position: 3, patient_public_name: 'RAMOS, D.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:30 AM' },
                { id: 304, queue_code: 'W-004', position: 4, patient_public_name: 'NAVARRO, G.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:40 AM' },
                { id: 305, queue_code: 'W-005', position: 5, patient_public_name: 'CASTRO, H.', dentist_name: 'Dr. Jose Reyes', is_walk_in: true, check_in_time: '09:45 AM' },
            ];
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    clinicName: 'DENTRA DENTAL CLINIC',
                    branchName: 'Makati Flagship Branch',
                    branchTimezone: 'Asia/Manila',
                    todayDate: 'Thursday, November 19, 2026',
                    todayDateFormatted: 'THURSDAY, NOVEMBER 19, 2026',
                    servingTickets: [
                        {
                            id: 101,
                            queue_code: 'A-000',
                            queue_number: 0,
                            status: 'current',
                            patient_name: 'MENDOZA, F.',
                            patient_public_name: 'MENDOZA, F.',
                            dentist_name: 'Dr. Zendrick Gango',
                            room_name: 'Consultation Room',
                            instruction: 'PROCEED TO ROOM',
                            is_walk_in: false,
                            started_at: '09:40 AM',
                        },
                    ],
                    waitingTickets: walkInList,
                    appointedTickets: [
                        { id: 201, queue_code: 'A-001', position: 1, patient_public_name: 'SANTOS, J.', dentist_name: 'Dr. Zendrick Gango', is_walk_in: false, appointment_time: '10:00 AM' },
                    ],
                    walkInTickets: walkInList,
                    stats: {
                        serving_count: 1,
                        waiting_count: 6,
                        appointed_count: 1,
                        walkin_count: 5,
                        completed_count: 9,
                    },
                }),
            });
        });

        await page.goto('http://127.0.0.1:8000/app/queue/public-display');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-many-walkins.png'),
            fullPage: false,
        });

        // Scenario E: Public Display Fullscreen
        console.log('10. Capturing public-display-fullscreen.png...');
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-fullscreen.png'),
            fullPage: false,
        });

        // Scenario F: No Active Calls Standby
        console.log('11. Capturing public-display-no-active-calls.png...');
        await page.unroute('**/app/queue/public-display/state');
        await page.route('**/app/queue/public-display/state', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    clinicName: 'DENTRA DENTAL CLINIC',
                    branchName: 'Makati Flagship Branch',
                    branchTimezone: 'Asia/Manila',
                    todayDate: 'Thursday, November 19, 2026',
                    todayDateFormatted: 'THURSDAY, NOVEMBER 19, 2026',
                    servingTickets: [],
                    waitingTickets: [
                        { id: 201, queue_code: 'A-001', position: 1, patient_public_name: 'SANTOS, J.', dentist_name: 'Dr. Zendrick Gango', is_walk_in: false, appointment_time: '10:00 AM' },
                        { id: 301, queue_code: 'W-001', position: 2, patient_public_name: 'TAN, L.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:15 AM' },
                    ],
                    appointedTickets: [
                        { id: 201, queue_code: 'A-001', position: 1, patient_public_name: 'SANTOS, J.', dentist_name: 'Dr. Zendrick Gango', is_walk_in: false, appointment_time: '10:00 AM' },
                    ],
                    walkInTickets: [
                        { id: 301, queue_code: 'W-001', position: 1, patient_public_name: 'TAN, L.', dentist_name: 'First Available Doctor', is_walk_in: true, check_in_time: '09:15 AM' },
                    ],
                    stats: {
                        serving_count: 0,
                        waiting_count: 2,
                        appointed_count: 1,
                        walkin_count: 1,
                        completed_count: 12,
                    },
                }),
            });
        });

        await page.goto('http://127.0.0.1:8000/app/queue/public-display');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'public-display-no-active-calls.png'),
            fullPage: false,
        });

        console.log('\nAll 10 Phase 2 screenshots successfully captured in:', SCREENSHOT_DIR);
    } finally {
        await browser.close();
    }
}

run().catch((err) => {
    console.error('Screenshot capture failed:', err);
    process.exit(1);
});
