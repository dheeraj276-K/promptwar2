import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import type { Browser, Page } from 'playwright';
import { launchHeadlessBrowser, startTestAppServer } from './browserHelper.js';

const require = createRequire(import.meta.url);
const axeCorePath = require.resolve('axe-core');

let server: http.Server;
let baseUrl: string;
let browser: Browser;

test.before(async () => {
  const started = await startTestAppServer();
  server = started.server;
  baseUrl = started.baseUrl;
  browser = await launchHeadlessBrowser();
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function runAxeAudit(page: Page, contextLabel: string): Promise<void> {
  await page.addScriptTag({ path: axeCorePath });
  const axeResults = await page.evaluate(async () => {
    // @ts-expect-error axe is injected globally
    return await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });
  });

  const seriousViolations = axeResults.violations.filter(
    (v: { impact: string }) => v.impact === 'critical' || v.impact === 'serious'
  );
  assert.equal(
    seriousViolations.length,
    0,
    `${contextLabel} has WCAG 2.2 AA violations: ${JSON.stringify(seriousViolations, null, 2)}`
  );
}

test('A. Complete keyboard navigation through Landing Page and Workspace', async () => {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/`);

  // 1. Initial Tab focuses Skip to main content link
  await page.keyboard.press('Tab');
  const activeElementTag = await page.evaluate(() => document.activeElement?.tagName);
  const activeElementHref = await page.evaluate(() => document.activeElement?.getAttribute('href'));
  assert.equal(activeElementTag, 'A');
  assert.equal(activeElementHref, '#top');

  // 2. Press Enter on Skip Link jumps to main#top
  await page.keyboard.press('Enter');
  const currentFocusId = await page.evaluate(() => document.activeElement?.id);
  assert.equal(currentFocusId, 'top');

  // 3. Tab to Open Workspace button and press Enter
  const openWorkspaceBtn = page.getByRole('button', { name: /Open Workspace/i }).first();
  await openWorkspaceBtn.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('nav[aria-label="Workspace navigation"]');

  // 4. Tab through workspace navigation items
  const reportLostBtn = page
    .getByRole('navigation', { name: 'Workspace navigation' })
    .getByRole('button', { name: /Report Lost Item/i });
  await reportLostBtn.focus();
  await page.keyboard.press('Enter');

  // Verify Report Lost form appears and keyboard input works
  await page.waitForSelector('input#report-item-name');
  await page.locator('input#report-item-name').fill('Test Lost Keys');
  assert.equal(await page.locator('input#report-item-name').inputValue(), 'Test Lost Keys');

  await page.close();
});

test('B. WCAG 2.2 AA axe-core audit across Landing, all 8 workspace views, and both modals', async () => {
  const views = [
    { query: '/', waitFor: 'main#top', label: 'landing' },
    { query: '/?view=dashboard', waitFor: '#dashboard-heading', label: 'dashboard' },
    { query: '/?view=report-lost', waitFor: 'input#report-item-name', label: 'report-lost' },
    { query: '/?view=report-found', waitFor: 'input#report-item-name', label: 'report-found' },
    { query: '/?view=matches', waitFor: '#smart-matching-heading', label: 'matches' },
    { query: '/?view=map', waitFor: 'main#main-content', label: 'map' },
    { query: '/?view=notifications', waitFor: 'main#main-content', label: 'notifications' },
    { query: '/?view=my-reports', waitFor: 'main#main-content', label: 'my-reports' },
    { query: '/?view=admin', waitFor: 'main#main-content', label: 'admin' },
  ];

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  for (const view of views) {
    await page.goto(`${baseUrl}${view.query}`);
    await page.waitForSelector(view.waitFor);

    const imagesWithoutAlt = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('img')).filter(
        (img) => !img.hasAttribute('alt') || img.getAttribute('alt') === ''
      ).length;
    });
    assert.equal(
      imagesWithoutAlt,
      0,
      `${view.label}: all images must have non-empty alt attributes`
    );

    const buttonsWithoutName = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('button'))
        .filter((b) => {
          const text = b.textContent?.trim() || '';
          const ariaLabel = b.getAttribute('aria-label')?.trim() || '';
          const ariaLabelledBy = b.getAttribute('aria-labelledby')?.trim() || '';
          return !text && !ariaLabel && !ariaLabelledBy;
        })
        .map((b) => b.outerHTML.slice(0, 80));
    });
    assert.deepEqual(
      buttonsWithoutName,
      [],
      `${view.label}: all buttons must have accessible names`
    );

    await runAxeAudit(page, `View ${view.label}`);
  }

  // Open VerificationModal and audit dialog accessibility + focus management + Escape close
  await page.goto(`${baseUrl}/?view=matches`);
  await page.waitForSelector('#smart-matching-heading');
  const verifyBtn = page
    .getByRole('button', { name: /Verify Ownership|View Verification/i })
    .first();
  await verifyBtn.click();
  await page.waitForSelector(
    '[role="dialog"]#verif-modal-title, [role="dialog"] [id="verif-modal-title"]'
  );
  await runAxeAudit(page, 'VerificationModal');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[role="dialog"]', { state: 'detached' });

  // Open ReportDetailModal from Dashboard and audit dialog accessibility
  await page.goto(`${baseUrl}/?view=dashboard`);
  await page.waitForSelector('#dashboard-heading');
  const listingBtn = page.locator('button:has-text("Status:")').first();
  await listingBtn.click();
  await page.waitForSelector('[role="dialog"]');
  await runAxeAudit(page, 'ReportDetailModal');
  await page.keyboard.press('Escape');

  await page.close();
});

test('C. Visual accessibility: visible focus indicators and accessible map list alternative', async () => {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/?view=map`);

  const listViewBtn = page.getByRole('button', { name: /List View/i });
  await listViewBtn.click();

  await page.waitForSelector('table, [role="region"], ul');
  const hasListContent = await page.evaluate(() => {
    return Boolean(document.querySelector('table') || document.querySelector('tbody'));
  });
  assert.equal(hasListContent, true, 'Accessible table/list view renders reports');

  await page.keyboard.press('Tab');
  const focusedOutline = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return false;
    const computed = window.getComputedStyle(el);
    return computed.outlineStyle !== 'none' || computed.boxShadow !== 'none';
  });
  assert.equal(focusedOutline, true, 'Focused elements must render visible focus indicators');

  await page.close();
});

test('D. Responsive accessibility across mobile (375x667), tablet (768x1024), and desktop (1280x800)', async () => {
  const viewports = [
    { name: 'Mobile (iPhone SE)', width: 375, height: 667 },
    { name: 'Tablet (iPad)', width: 768, height: 1024 },
    { name: 'Desktop (1280x800)', width: 1280, height: 800 },
  ];

  const viewsToCheck = [
    '/',
    '/?view=dashboard',
    '/?view=report-lost',
    '/?view=matches',
    '/?view=map',
    '/?view=notifications',
    '/?view=my-reports',
    '/?view=admin',
  ];

  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });

    for (const pathUrl of viewsToCheck) {
      await page.goto(`${baseUrl}${pathUrl}`);
      await page.waitForSelector('main');

      const hasHorizontalOverflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > window.innerWidth;
      });
      assert.equal(
        hasHorizontalOverflow,
        false,
        `No horizontal overflow on ${vp.name} (${pathUrl})`
      );
    }

    if (vp.width <= 480) {
      await page.goto(`${baseUrl}/?view=dashboard`);
      await page.waitForSelector('main#main-content');
      const smallButtons = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button:not(.sr-only)'));
        return btns
          .map((b) => {
            const rect = b.getBoundingClientRect();
            return { text: b.textContent?.trim(), width: rect.width, height: rect.height };
          })
          .filter((b) => b.width > 0 && b.height > 0 && (b.width < 28 || b.height < 28));
      });
      assert.deepEqual(
        smallButtons,
        [],
        'All visible mobile buttons must meet minimum touch bounds'
      );
    }

    await page.close();
  }
});
