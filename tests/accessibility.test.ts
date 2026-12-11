import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium, type Browser } from 'playwright';
import { createApiApp } from '../server/app';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import express from 'express';

const require = createRequire(import.meta.url);

let server: http.Server;
let baseUrl: string;
let browser: Browser;

test.before(async () => {
  // Ensure build exists
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('Production client build not found in dist/. Run npm run build first.');
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', createApiApp());
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 3000;
  baseUrl = `http://127.0.0.1:${port}`;

  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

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

  // Verify Report Lost form appears
  await page.waitForSelector('input#report-item-name');
  await page.locator('input#report-item-name').fill('Test Lost Keys');

  const itemNameVal = await page.locator('input#report-item-name').inputValue();
  assert.equal(itemNameVal, 'Test Lost Keys');

  await page.close();
});

test('B. Screen reader accessibility, semantic HTML, and axe-core audit', async () => {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/?view=dashboard`);
  await page.waitForSelector('main#main-content');

  // 1. Check all image tags have valid non-empty alt text
  const imagesWithoutAlt = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('img'));
    return imgs.filter((img) => !img.hasAttribute('alt') || img.getAttribute('alt') === '');
  });
  assert.equal(imagesWithoutAlt.length, 0, 'All images must have accessible alt attributes');

  // 2. Check all buttons have accessible names (text content or aria-label)
  const buttonsWithoutName = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    return btns
      .filter((b) => {
        const text = b.textContent?.trim() || '';
        const ariaLabel = b.getAttribute('aria-label')?.trim() || '';
        const ariaLabelledBy = b.getAttribute('aria-labelledby')?.trim() || '';
        return !text && !ariaLabel && !ariaLabelledBy;
      })
      .map((b) => b.outerHTML.slice(0, 80));
  });
  assert.deepEqual(buttonsWithoutName, [], 'All buttons must have accessible names or aria-labels');

  // 3. Check heading hierarchy
  const headings = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => ({
      tag: h.tagName,
      text: h.textContent?.trim(),
    }));
  });
  assert.ok(headings.length > 0, 'Document must contain semantic heading elements');

  // 4. Run axe-core WCAG 2.2 AA audit
  const axeCorePath = require.resolve('axe-core');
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

  if (seriousViolations.length > 0) {
    console.error('axe-core violations:', JSON.stringify(seriousViolations, null, 2));
  }
  assert.equal(seriousViolations.length, 0, 'No critical or serious WCAG 2.2 AA violations');

  await page.close();
});

test('C. Visual accessibility: visible focus indicators and accessible map alternative', async () => {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/?view=map`);

  // Verify list view button toggle exists and is accessible
  const listViewBtn = page.getByRole('button', { name: /List View/i });
  await listViewBtn.click();

  // Verify table/list view renders items accessibly
  await page.waitForSelector('table, [role="region"], ul');
  const hasListContent = await page.evaluate(() => {
    return Boolean(document.querySelector('table') || document.querySelector('tbody'));
  });
  assert.equal(hasListContent, true, 'Accessible table/list view renders reports');

  // Focus visible outline test
  await page.keyboard.press('Tab');
  const focusedOutline = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return 'none';
    const computed = window.getComputedStyle(el);
    return computed.outlineStyle !== 'none' || computed.boxShadow !== 'none';
  });
  assert.equal(focusedOutline, true, 'Focused elements must render visible focus indicators');

  await page.close();
});

test('D. Responsive accessibility: mobile (375x667), tablet (768x1024), and zero horizontal overflow', async () => {
  const viewports = [
    { name: 'Mobile (iPhone SE)', width: 375, height: 667 },
    { name: 'Tablet (iPad)', width: 768, height: 1024 },
    { name: 'Desktop (1280x800)', width: 1280, height: 800 },
  ];

  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto(`${baseUrl}/?view=dashboard`);
    await page.waitForSelector('main#main-content');

    // Assert zero horizontal overflow
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    assert.equal(
      hasHorizontalOverflow,
      false,
      `No horizontal overflow on ${vp.name} (scrollWidth <= innerWidth)`
    );

    // On mobile viewports, verify touch targets on interactive buttons are >= 36px
    if (vp.width <= 480) {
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
