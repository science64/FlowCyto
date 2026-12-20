// Run against the Compose service with the workspace packages built and Chromium installed.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { generatePbmcStarterBundle } from '@flowcyto/cyto-data';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:2102').origin;
const browser = await chromium.launch();
try {
  const unexpected = [];
  async function openStudio() {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    context.on('request', (request) => {
      const url = new URL(request.url());
      const asset = /^\/(?:flowcyto-icon\.svg|assets\/[\w.-]+\.(?:js|css|woff2?))?$/.test(url.pathname);
      if (request.method() !== 'GET' || url.origin !== origin || url.search || !asset ||
          ['fetch', 'xhr', 'eventsource', 'ping'].includes(request.resourceType())) {
        unexpected.push(request.url());
      }
    });
    context.on('page', (page) => {
      page.on('websocket', (socket) => unexpected.push(socket.url()));
      page.on('pageerror', (err) => unexpected.push(err.message));
      page.on('console', (message) => {
        if (/content security policy/i.test(message.text())) unexpected.push(message.text().slice(-180));
      });
    });
    const page = await context.newPage();
    const response = await page.goto(origin);
    assert.match(response.headers()['content-security-policy'], /connect-src 'none'/);
    await expect(page.getByTestId('gate-count')).toHaveText('1,061');
    await expect(page.getByTestId('header-connect-ai')).toHaveCount(0);
    return page;
  }

  const [alice, bob] = await Promise.all([openStudio(), openStudio()]);
  const bytes = Object.values(generatePbmcStarterBundle().files)[0];
  await alice.getByTestId('import-migrate').click();
  await expect(alice.getByText(/500 MB total per import/)).toBeVisible();
  await expect(alice.locator('a[href^="http"]')).toHaveCount(0);

  // Simulate file sizes without allocating half a gigabyte in CI. A read throws
  // immediately so the test distinguishes rejection before reading from a parse error.
  async function checkLimit(sizes, drop, allowed) {
    const reads = await alice.getByTestId('file-input').evaluate((input, { sizes, drop }) => {
      const transfer = new DataTransfer();
      let reads = 0;
      sizes.forEach((size, i) => {
        const file = new File([], 'test-' + i + '.fcs');
        Object.defineProperty(file, 'size', { value: size });
        file.arrayBuffer = () => { reads++; throw new Error('Reached file reader'); };
        transfer.items.add(file);
      });
      if (drop) {
        input.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }));
      } else {
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return reads;
    }, { sizes, drop });
    assert.equal(reads, allowed ? sizes.length : 0);
    await expect(alice.locator('.toast-error')).toContainText(
      allowed ? 'Reached file reader' : 'Import exceeds 500 MB',
    );
    await alice.getByLabel('Dismiss notification').click();
  }
  await checkLimit([500_000_001], false, false);
  await checkLimit([250_000_000, 250_000_001], true, false);
  await checkLimit([500_000_000], false, true);

  await alice.getByTestId('file-input').setInputFiles({
    name: 'private-sample.fcs',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
  await expect(alice.getByTestId('fixture-switcher')).toHaveValue('local');
  const [graph] = await Promise.all([
    alice.waitForEvent('popup'),
    alice.getByTestId('popout-mini-0').click(),
  ]);
  await expect(graph.getByTestId('gate-count')).toHaveText('12,000');
  await graph.getByTestId('exclude-qc').check();
  await expect(alice.getByTestId('gate-count')).toHaveText('11,100');
  await expect(bob.getByTestId('fixture-switcher')).toHaveValue('pbmc');
  await expect(bob.getByTestId('gate-count')).toHaveText('1,061');
  assert.equal(await alice.evaluate(() => localStorage.getItem('flowcyto:live-state-snapshot')), null);
  await alice.getByTestId('tab-stats').click();
  await expect(alice.getByRole('heading', { name: 'Stats & Assays' })).toBeVisible();
  await expect(alice.getByTestId('send-to-sigcurve')).toHaveCount(0);
  await alice.getByTestId('export-notion').click();
  await expect(alice.getByTestId('notion-download-md')).toBeEnabled();
  await expect(alice.getByLabel('Notion ID')).toHaveCount(0);
  await expect(alice.locator('.notionCliBox')).toHaveCount(0);
  const [report] = await Promise.all([
    alice.waitForEvent('download'),
    alice.getByTestId('notion-download-md').click(),
  ]);
  assert.equal(await report.failure(), null);
  assert.deepEqual(unexpected, []);
  // An intentional same-origin fetch must be blocked by the browser policy.
  for (const target of [bob, bob.workers()[0]]) {
    assert.ok(target, 'Studio should have a dedicated worker');
    assert.equal(await target.evaluate(() => fetch('/').then(() => true, () => false)), false);
  }
  assert.equal((await fetch(origin, { method: 'POST', body: 'test' })).status, 405);
  assert.equal((await fetch(origin + '/download/')).status, 404);
  assert.equal((await fetch(origin + '/private-sample.fcs')).status, 404);
  console.log('Lab isolation, 500 MB boundary, local import/export, linked plot, CSP and storage checks passed.');
} finally {
  await browser.close();
}
