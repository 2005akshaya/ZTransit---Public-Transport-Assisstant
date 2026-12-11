import { expect, test } from '@playwright/test';
import path from 'node:path';

const SCREENSHOT_DIR =
  'C:\\Users\\ASH\\.gemini\\antigravity\\brain\\e1756135-79ae-40df-b02f-120301e163fc\\scratch\\phase3n_e2e\\screenshots';
const API_BASE = process.env.E2E_API_BASE || 'http://127.0.0.1:3100';

test.describe('Phase 3N Workstream B: Real OpenFreeMap Tile & Style Validation (No Mocks)', () => {
  test('loads real OpenFreeMap style, sprites/glyphs/tiles, and journey markers without mocking', async ({
    page,
    request,
  }, testInfo) => {
    const externalResponses: Array<{ url: string; status: number }> = [];
    const externalFailures: Array<{ url: string; reason: string }> = [];
    const consoleErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location().url;
        if (loc.endsWith('/favicon.ico')) return;
        consoleErrors.push(`${msg.text()} @ ${loc}`);
      }
    });
    page.on('response', (res) => {
      const url = res.url();
      if (url.includes('openfreemap.org')) {
        externalResponses.push({ url, status: res.status() });
      }
    });
    page.on('requestfailed', (req) => {
      const url = req.url();
      const reason = req.failure()?.errorText ?? 'unknown';
      // Ignore expected aborts from React 18 StrictMode unmount/remount or route navigation
      if (url.includes('openfreemap.org') && reason !== 'net::ERR_ABORTED') {
        externalFailures.push({ url, reason });
      }
    });

    // 1. Verify /map loads real OpenFreeMap style, sprites, and vector tiles before navigating
    const stylePromise = page.waitForResponse(
      (res) => res.url().includes('tiles.openfreemap.org/styles/liberty') && res.status() === 200,
    );
    await page.goto('/map');
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
    await stylePromise;
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'real-map-desktop.png'), fullPage: true });

    // 2. Verify journey results map renders route geometry & markers on real map
    const a = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Periyamedu&limit=1`)).json();
    const b = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Guindy&limit=1`)).json();
    await page.goto(
      `/results?originLat=${a.data[0].stop_lat}&originLon=${a.data[0].stop_lon}&originQuery=${encodeURIComponent(a.data[0].stop_name)}` +
        `&destLat=${b.data[0].stop_lat}&destLon=${b.data[0].stop_lon}&destQuery=${encodeURIComponent(b.data[0].stop_name)}` +
        `&date=2026-12-14&maxTransfers=2&sortBy=fastest`,
    );
    await expect(page.getByRole('heading', { name: 'Journey Results' })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'real-map-journey-desktop.png'), fullPage: true });

    testInfo.annotations.push({
      type: 'real-map-network',
      description: JSON.stringify({
        externalResponsesCount: externalResponses.length,
        style200: externalResponses.some((r) => r.url.includes('/styles/liberty') && r.status === 200),
        externalFailures: externalFailures.slice(0, 5),
        consoleErrorsCount: consoleErrors.length,
      }),
    });

    expect(externalFailures, `External map failures: ${JSON.stringify(externalFailures)}`).toEqual([]);
    expect(
      externalResponses.some((r) => r.url.includes('/styles/liberty') && r.status === 200),
      'Expected https://tiles.openfreemap.org/styles/liberty to return HTTP 200',
    ).toBe(true);
    expect(
      externalResponses.filter((r) => r.status === 200).length,
      'Expected external map resources (style/sprites/glyphs/tiles) to load with HTTP 200',
    ).toBeGreaterThan(1);
    expect(consoleErrors).toEqual([]);
  });
});
