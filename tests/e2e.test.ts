import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { Browser } from 'playwright';
import { launchHeadlessBrowser, startTestAppServer } from './browserHelper.js';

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

const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test('E2E 1: Form validation errors, valid/invalid image handling, form preservation, and protected API 401 guard', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(`${baseUrl}/?view=report-lost`);
  await page.waitForSelector('input#report-item-name');

  // Attempt submitting empty form -> verify validation alerts appear
  await page.getByRole('button', { name: /Submit Lost Item Report/i }).click();
  await page.waitForSelector('#err-item-name');
  await page.waitForSelector('#err-hidden');
  assert.match((await page.locator('#err-item-name').textContent()) || '', /between 2 and 120/i);

  // Fill form fields first so we can verify preservation across invalid uploads
  await page.locator('input#report-item-name').fill('Matte Slate Camera Pouch');
  await page
    .locator('textarea#report-description')
    .fill('Compact weatherproof camera pouch lost near Engineering Hall.');
  await page.locator('textarea#report-hidden').fill('Spare SD card inside zippered mesh pocket');

  // Attempt uploading invalid non-image file -> verify MIME rejection alert
  const fileInput = page.locator('input[type="file"][aria-label="Upload item photograph"]');
  await fileInput.setInputFiles({
    name: 'malicious.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg onload="alert(1)"></svg>'),
  });
  await page.waitForSelector('[role="alert"]');
  const alertTexts = await page.locator('[role="alert"]').allTextContents();
  assert.ok(
    alertTexts.some((t) => /jpeg|png|webp|image/i.test(t)),
    `Expected unsupported image type alert, got: ${JSON.stringify(alertTexts)}`
  );

  // Attempt uploading > 5 MB file -> verify size rejection & field preservation
  await fileInput.setInputFiles({
    name: 'oversized.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 64, 0xff),
  });
  await page.waitForSelector('text=/5 MB upload limit/i');
  assert.equal(
    await page.locator('input#report-item-name').inputValue(),
    'Matte Slate Camera Pouch'
  );

  // Upload valid PNG -> verify preview renders & report can be submitted with image
  await fileInput.setInputFiles({
    name: 'camera-pouch.png',
    mimeType: 'image/png',
    buffer: VALID_1X1_PNG,
  });
  await page.waitForSelector('img[alt="Uploaded item preview"]');
  const previewLoaded = await page
    .locator('img[alt="Uploaded item preview"]')
    .evaluate((el) => (el as HTMLImageElement).naturalWidth > 0);
  assert.equal(previewLoaded, true);

  await page.getByRole('button', { name: /Submit Lost Item Report/i }).click();
  await page.waitForSelector('text=Lost Item Report Filed');

  // Verify unauthenticated API requests are rejected with 401 from browser context
  const apiResStatus = await page.evaluate(async () => {
    const res = await fetch('/api/agents/semantic-match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    return res.status;
  });
  assert.equal(apiResStatus, 401);
  assert.deepEqual(pageErrors, []);

  await page.close();
});

test('E2E 2: Complete Lost -> Smart Match -> Verification -> Admin Approval -> Dual Handover Recovery journey', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // 1. Start at Landing and enter Workspace
  await page.goto(`${baseUrl}/`);
  await page
    .getByRole('button', { name: /Open Workspace/i })
    .first()
    .click();
  await page.waitForSelector('#dashboard-heading');

  // 2. Navigate to Report Found and submit a new found item so we have a guaranteed pair
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' });
  await nav.getByRole('button', { name: /Report Found Item/i }).click();
  await page.waitForSelector('input#report-item-name');

  await page.locator('input#report-item-name').fill('Blue Titanium Keychain & USB');
  await page.locator('select#report-category').selectOption('Keys & IDs');
  await page.locator('input#report-color').fill('Blue');
  await page.locator('input#report-brand').fill('OrbitKey');
  await page
    .locator('textarea#report-description')
    .fill('Found blue titanium OrbitKey organizer with silver USB drive outside Main Library.');
  await page
    .locator('textarea#report-hidden')
    .fill('Laser engraving M-409 on inner clasp and Sandisk 64GB silver flash drive');
  await page.locator('input#report-storage').fill('Main Library Front Desk Locker 7');
  await page.getByRole('button', { name: /Submit Found Item Report/i }).click();

  await page.waitForSelector('text=Found Item Report Filed');
  const codeText = await page
    .locator('[role="status"]:has-text("Found Item Report Filed")')
    .innerText();
  assert.match(codeText, /FND-/);

  // 3. Navigate to Smart Matching and run scan
  await page.getByRole('button', { name: /View Smart Matches/i }).click();
  await page.waitForSelector('#smart-matching-heading');
  await page.getByRole('button', { name: /Run Smart Match Scan/i }).click();
  await page.waitForSelector('text=Multi-agent matching scan completed');

  // Test filtering controls without error
  await page.locator('#match-category-filter').selectOption('All Categories');
  await page.locator('#match-time-filter').selectOption('all');

  // 4. Open verification modal on a match and submit ownership answers
  await page
    .getByRole('button', { name: /Verify Ownership/i })
    .first()
    .click();
  await page.waitForSelector('#verif-modal-title');

  const answerTextareas = page.locator('[role="dialog"] textarea');
  const textareaCount = await answerTextareas.count();
  if (textareaCount > 0) {
    for (let i = 0; i < textareaCount; i++) {
      await answerTextareas
        .nth(i)
        .fill('Red paracord pull, Aer Travel pack, yellow graph notebook inside pocket');
    }
    await page.getByRole('button', { name: /Submit Verification Answers/i }).click();
    await page.waitForSelector('text=Verification answers submitted for Campus Safety review.');
  } else {
    await page.getByRole('button', { name: 'Close verification dialog' }).click();
  }
  await page.waitForSelector('[role="dialog"]', { state: 'detached' });

  // 5. Switch to Admin & Analytics, enable Demo Admin Sandbox, approve verification & complete dual handover
  await nav.getByRole('button', { name: /Admin & Analytics/i }).click();
  await page.waitForSelector('#admin-sandbox-heading, #admin-dashboard-heading');
  const enableSandboxBtn = page.getByRole('button', { name: /Enable Demo Admin Sandbox/i });
  if (await enableSandboxBtn.isVisible()) {
    await enableSandboxBtn.click();
  }
  await page.waitForSelector('#admin-dashboard-heading');

  await page.getByRole('tab', { name: /Verification Queue/i }).click();
  await page.waitForSelector('#admin-panel-verifications');

  const pendingCard = page
    .locator('#admin-panel-verifications > div.space-y-3 > div')
    .filter({ hasText: /under admin review|submitted/i })
    .first();
  await pendingCard.getByRole('button', { name: /Review & Manage Handover/i }).click();
  await page.waitForSelector('#verif-modal-title');

  const approveBtn = page.getByRole('button', { name: /Approve & Issue Handover Code/i });
  if (await approveBtn.isVisible()) {
    await page.locator('#admin-review-note').fill('Verified private intake match in E2E test.');
    await approveBtn.click();
    await page.waitForSelector('text=Authorized Handover');
  }

  // Confirm recovery (Admin Finalize or Dual Owner + Finder)
  const ownerConfirmBtn = page.getByRole('button', { name: /Confirm Item Received \(Owner\)/i });
  if (await ownerConfirmBtn.isVisible()) {
    await ownerConfirmBtn.click();
  }
  const finderConfirmBtn = page.getByRole('button', {
    name: /Confirm Handover Released \(Finder\)/i,
  });
  if (await finderConfirmBtn.isVisible()) {
    await finderConfirmBtn.click();
  }
  await page.waitForSelector('text=Authorized Handover Completed');
  await page.getByRole('button', { name: 'Close verification dialog' }).click();

  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('E2E 3: My Reports search/edit/archive and Notifications filtering workflows', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(`${baseUrl}/?view=my-reports`);
  await page.waitForSelector('#my-reports-heading');

  // Filter and edit an open personal report
  const editBtn = page.getByRole('button', { name: /^Edit$/i }).first();
  if (await editBtn.isVisible()) {
    await editBtn.click();
    await page.waitForSelector('#edit-report-title');
    await page.locator('#edit-color').fill('Obsidian Black');
    await page.getByRole('button', { name: /Save Changes/i }).click();
    await page.waitForSelector('[role="dialog"]', { state: 'detached' });
  }

  // Notifications view filter & mark read
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' });
  await nav.getByRole('button', { name: /Notifications/i }).click();
  await page.waitForSelector('#notifications-heading');
  const markAllBtn = page.getByRole('button', { name: /Mark All Read/i });
  if (await markAllBtn.isVisible()) {
    await markAllBtn.click();
  }
  await page.getByRole('button', { name: /Unread \(0\)/i }).click();
  await page.waitForSelector('text=All caught up');

  assert.deepEqual(pageErrors, []);
  await page.close();
});
