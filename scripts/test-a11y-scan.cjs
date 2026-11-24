const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');

async function runA11yScan() {
    console.log('♿ Starting automated WCAG 2.2 accessibility audit with @axe-core/playwright...');
    const browser = await chromium.launch({
        headless: true,
        executablePath: '/usr/bin/chromium',
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    try {
        const context = await browser.newContext({
            viewport: { width: 1280, height: 720 },
        });
        const page = await context.newPage();

        const targetUrl = 'http://127.0.0.1:8000/login';
        console.log(`Navigating to test page: ${targetUrl}`);
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(1000);

        console.log('Running axe accessibility analysis...');
        const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();

        console.log(`\n========================================`);
        console.log(`ACCESSIBILITY AUDIT SUMMARY for ${targetUrl}`);
        console.log(`========================================`);
        console.log(`Violations: ${results.violations.length}`);
        console.log(`Passes:     ${results.passes.length}`);
        console.log(`Incomplete: ${results.incomplete.length}`);
        console.log(`Inapplicable: ${results.inapplicable.length}\n`);

        if (results.violations.length > 0) {
            console.log('--- VIOLATIONS REPORT ---');
            results.violations.forEach((violation, index) => {
                console.log(`\n[${index + 1}] ID: ${violation.id} (${violation.impact?.toUpperCase() ?? 'UNKNOWN'})`);
                console.log(`Description: ${violation.description}`);
                console.log(`Help: ${violation.help} (${violation.helpUrl})`);
                console.log(`Affected nodes: ${violation.nodes.length}`);
                violation.nodes.slice(0, 3).forEach((node, nodeIdx) => {
                    console.log(`  Target ${nodeIdx + 1}: ${node.target.join(' ')}`);
                    console.log(`  Failure summary: ${node.failureSummary}`);
                });
            });
        } else {
            console.log('🎉 0 WCAG violations found on test page!');
        }

        console.log('\nTop 5 Verified Passing Rules:');
        results.passes.slice(0, 5).forEach((pass, index) => {
            console.log(`  [✓] ${pass.id}: ${pass.description} (${pass.nodes.length} nodes checked)`);
        });

        await browser.close();
        console.log('\n✅ Accessibility audit completed successfully.');
    } catch (err) {
        console.error('❌ Error during accessibility audit:', err);
        await browser.close();
        process.exit(1);
    }
}

runA11yScan();
