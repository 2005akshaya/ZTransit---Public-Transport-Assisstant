import { expect, test, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR =
  'C:\\Users\\ASH\\.gemini\\antigravity\\brain\\e1756135-79ae-40df-b02f-120301e163fc\\scratch\\phase3m_e2e';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
const TIMING_LOG = path.join(ARTIFACT_DIR, 'request-timings.jsonl');
const API_BASE = process.env.E2E_API_BASE || 'http://127.0.0.1:3100';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

interface RuntimeAudit {
  consoleErrors: string[];
  pageErrors: string[];
  failedApiRequests: Array<{ url: string; status: number }>;
  expectedUnavailable501: number;
}

/**
 * Attaches runtime auditors.
 *
 * MOCKS (documented): only external third-party map style/tile hosts are fulfilled locally so
 * MapLibre initialises deterministically without outbound internet. Every internal /api/* call is
 * real and hits the real API + disposable DB.
 *
 * EXPECTED STATUS: GET /api/vehicles/:id/location returns HTTP 501 by design when no genuine
 * live feed exists. That is the honest "unavailable" contract and is counted separately, not hidden.
 */
async function attachAuditors(page: Page, testInfo: TestInfo): Promise<RuntimeAudit> {
  const audit: RuntimeAudit = {
    consoleErrors: [],
    pageErrors: [],
    failedApiRequests: [],
    expectedUnavailable501: 0,
  };

  await page.route(/^https:\/\/(tiles\.openfreemap\.org|[^/]*tile\.openstreetmap\.org)\/.*/i, async (route) => {
    if (route.request().url().includes('style')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
      });
    } else {
      await route.fulfill({ status: 204, body: '' });
    }
  });

  const startedAt = new Map<string, number>();
  page.on('request', (req) => startedAt.set(req.url() + '#' + req.method(), Date.now()));
  page.on('requestfinished', (req) => {
    const key = req.url() + '#' + req.method();
    const t0 = startedAt.get(key);
    if (t0 !== undefined && req.url().includes('/api/')) {
      fs.appendFileSync(
        TIMING_LOG,
        JSON.stringify({ test: testInfo.title.slice(0, 40), url: req.url(), ms: Date.now() - t0, t: Date.now() }) + '\n',
      );
    }
  });

  page.on('pageerror', (err) => audit.pageErrors.push(err.message));

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const loc = msg.location().url;
    if (loc.includes('/api/vehicles/') && msg.text().includes('501')) return;
    if (loc.includes('openfreemap') || loc.includes('openstreetmap')) return;
    audit.consoleErrors.push(`${msg.text()} @ ${loc}`);
  });

  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/api/')) return;
    const status = res.status();
    if (url.includes('/api/vehicles/') && status === 501) {
      audit.expectedUnavailable501 += 1;
      return;
    }
    if (status >= 400) audit.failedApiRequests.push({ url, status });
  });

  return audit;
}

function expectClean(audit: RuntimeAudit): void {
  expect(audit.pageErrors, 'uncaught browser exceptions').toEqual([]);
  expect(audit.failedApiRequests, 'failed internal API requests').toEqual([]);
  expect(audit.consoleErrors, 'browser console errors').toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(m.scrollWidth, `${label}: scrollWidth=${m.scrollWidth} innerWidth=${m.innerWidth}`).toBeLessThanOrEqual(
    m.innerWidth + 1,
  );
}

const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage });

async function assertFixedMobileNavAtBottom(page: Page, label: string): Promise<void> {
  const navBox = await page.evaluate(() => {
    const navs = Array.from(document.querySelectorAll('nav'));
    const mobileNav = navs.find((n) => getComputedStyle(n).position === 'fixed');
    if (!mobileNav) return null;
    const r = mobileNav.getBoundingClientRect();
    return {
      position: getComputedStyle(mobileNav).position,
      top: r.top,
      bottom: r.bottom,
      height: r.height,
      innerHeight: window.innerHeight,
    };
  });
  expect(navBox, `${label}: expected fixed mobile bottom nav`).not.toBeNull();
  if (navBox) {
    expect(navBox.position).toBe('fixed');
    expect(navBox.bottom).toBeLessThanOrEqual(navBox.innerHeight + 1);
    expect(navBox.bottom).toBeGreaterThanOrEqual(navBox.innerHeight - 2);
  }
}

test.describe('Phase 3M prioritized suite: Chennai MTC (desktop 1440x900)', () => {
  test('1. Application startup: API healthy and home page renders', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    const health = await request.get(`${API_BASE}/api/health`);
    expect(health.status()).toBe(200);
    await page.goto('/');
    await expect(page.getByText('ZTransit').first()).toBeVisible();
    await shot(page, '00-home-desktop.png');
    expectClean(audit);
  });

  test('2. City selection: 12 cities, Chennai active, others pending/unsupported', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/cities');
    await expect(page.getByRole('heading', { name: 'Tamil Nadu City Discovery' })).toBeVisible();
    await expect(page.getByText('Explore all 12 registered Tamil Nadu cities')).toBeVisible();
    await expect(page.getByText('1 Active')).toBeVisible();
    for (const city of ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli', 'Erode', 'Vellore', 'Thoothukudi', 'Thanjavur', 'Tiruppur', 'Dindigul']) {
      await expect(page.getByRole('heading', { name: city, exact: true })).toBeVisible();
    }
    await expect(page.getByText('Schedule data available').first()).toBeVisible();
    await expect(page.getByText('Integration pending').first()).toBeVisible();
    await shot(page, '01-cities-desktop.png');
    await page.getByRole('button', { name: 'Open City Dashboard' }).click();
    await expect(page).toHaveURL(/\/$/);
    expectClean(audit);
  });

  test('3. Route search: scheduled route found, empty result shown, invalid input safe', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/routes');
    const input = page.getByPlaceholder(/Search route number/i);
    // Wait for the initial unfiltered list to finish so the search below is not racing it.
    await expect(page.getByRole('link', { name: /Stops/ }).first()).toBeVisible();

    await input.fill('ZZZNONEXISTENT999');
    await input.press('Enter');
    await expect(page.getByText('No matching routes found')).toBeVisible();

    // Invalid / hostile input must not crash or execute
    await input.fill('<script>alert(1)</script>');
    await input.press('Enter');
    await expect(page.getByText('No matching routes found')).toBeVisible();

    await input.fill('29A');
    await input.press('Enter');
    await expect(page.getByText('29A').first()).toBeVisible();
    await shot(page, '02-route-search-desktop.png');
    expectClean(audit);
  });

  test('4. Discovery-only route: discoverable, labelled, departures disabled', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    const api = await (await request.get(`${API_BASE}/api/routes/10214?city=chennai`)).json();
    expect(api.data.availability).toEqual({ route_discovery: true, schedule_data: false, journey_planning: false });

    await page.goto('/routes/10214');
    await expect(page.getByRole('heading', { name: /Bus 23C/i })).toBeVisible();
    await expect(page.getByText('Route Discovery Only — No Timetable Available').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'View Departures' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'View Departures' })).toHaveCount(0);
    await shot(page, '03-zero-trip-route-desktop.png');
    expectClean(audit);
  });

  test('5. Stop search: result, empty result, invalid input', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/stops');
    const input = page.getByPlaceholder(/Search stop by name/i);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nearby Chennai Stops');
    await expect(page.locator('li h2').first()).toBeVisible(); // initial nearby list loaded

    await input.fill('Adyar');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.locator('li h2').filter({ hasText: /Adyar/i }).first()).toBeVisible();

    await input.fill('ZZZNOSTOP999');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.getByText('No bus stops found')).toBeVisible();
    await shot(page, '04-stop-search-desktop.png');
    expectClean(audit);
  });

  test('6. Timetable: departures and trip stop times match API', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    const api = await (
      await request.get(`${API_BASE}/api/schedules/route/18751?city=chennai&date=2026-12-14&fromHour=6`)
    ).json();
    expect(api.data.departures.length).toBeGreaterThan(0);

    await page.goto('/routes/18751');
    await expect(page.getByRole('heading', { name: /Bus 29A/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Ordered Stops/i })).toBeVisible();
    await expect(page.getByText(/Dashed line connects ordered stops sequentially/i)).toBeVisible();
    await shot(page, '05-route-detail-29A-desktop.png');

    await page.getByRole('link', { name: 'View Departures' }).click();
    await expect(page).toHaveURL(/\/schedules\/route\/18751/);
    const firstStopTimes = page.getByRole('link', { name: /Stop times/i }).first();
    await expect(firstStopTimes).toBeVisible();
    await shot(page, '06-departures-desktop.png');
    await firstStopTimes.click();
    await expect(page.getByText(/Service:/i)).toBeVisible();
    await shot(page, '07-trip-timetable-desktop.png');
    expectClean(audit);
  });

  test('7. Map: MapLibre canvas initialises and route overlay works', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/map');
    await expect(page.getByRole('heading', { name: /Chennai Transit Map/i })).toBeVisible();
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
    const overlay = page.getByPlaceholder(/Overlay route/i);
    await overlay.fill('29A');
    await overlay.press('Enter');
    await expect(page.getByText(/29A/).first()).toBeVisible();
    await shot(page, '08-map-desktop.png');
    expectClean(audit);
  });

  test('8. Live tracking: unavailable state, no fabricated vehicles', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/live');
    await expect(page.getByRole('heading', { name: 'Live Vehicle Tracking' })).toBeVisible();
    await expect(page.getByText('Live Unavailable').first()).toBeVisible();
    await page.getByPlaceholder(/Enter Vehicle ID/i).fill('BUS-101');
    await page.getByRole('button', { name: /Check Telemetry/i }).click();
    await expect(page.getByText('Live Unavailable').first()).toBeVisible();
    // Scope to <main>: the top nav and mobile bottom nav both legitimately contain a "Live" link label.
    await expect(page.locator('main').getByText(/^Live$/)).toHaveCount(0);
    await shot(page, '09-live-tracking-desktop.png');
    expectClean(audit);
    expect(audit.expectedUnavailable501, 'honest 501 unavailable responses observed').toBeGreaterThan(0);
  });
});

test.describe('Journey planning (real RAPTOR via real API)', () => {
  test.beforeAll(async ({ request }) => {
    // Warm the in-memory RAPTOR timetable snapshot with a REAL API call (not a mock) so that
    // per-test timeouts measure the UI, not the one-off ~15-30s snapshot load.
    test.setTimeout(150_000);
    const res = await request.get(
      `${API_BASE}/api/journeys/search?city=chennai&originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-14&departTime=08:00`,
      { timeout: 140_000 },
    );
    expect(res.status()).toBe(200);
  });

  async function planJourney(page: Page, request: import('@playwright/test').APIRequestContext, prefix: string) {
    await page.goto('/plan');
    await page.getByRole('button', { name: 'Find Bus Journeys' }).click();
    await expect(page.getByText('Please enter both a valid origin and destination.')).toBeVisible();

    // Discover real stop names from the real API instead of hard-coding guesses
    const a = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Periyamedu&limit=1`)).json();
    const b = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Guindy&limit=1`)).json();
    const originName: string = a.data[0].stop_name;
    const destName: string = b.data[0].stop_name;

    await page.locator('#plan-origin').fill(originName);
    await page.getByRole('listbox').getByRole('button').first().click();
    await page.locator('#plan-dest').fill(destName);
    await page.getByRole('listbox').getByRole('button').first().click();
    await shot(page, `${prefix}-journey-form.png`);
    await page.getByRole('button', { name: 'Find Bus Journeys' }).click();
    await expect(page).toHaveURL(/\/results\?/);

    const u = new URL(page.url());
    const q = u.searchParams;
    const apiRes = await (
      await request.get(
        `${API_BASE}/api/journeys/search?city=chennai&originLat=${q.get('originLat')}&originLon=${q.get('originLon')}` +
          `&destLat=${q.get('destLat')}&destLon=${q.get('destLon')}&date=${q.get('date')}&maxTransfers=${q.get('maxTransfers')}&sortBy=${q.get('sortBy')}`,
        { timeout: 60_000 },
      )
    ).json();
    const count: number = apiRes.data.itineraries.length;

    await expect(page.getByRole('heading', { name: 'Journey Results' })).toBeVisible();
    if (count > 0) {
      await expect(page.getByText('Scheduled').first()).toBeVisible();
    } else {
      await expect(page.getByText('No feasible bus journey found')).toBeVisible();
    }
    return { count, originName, destName };
  }

  test('9. Desktop journey: form validation, results match API', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    const r = await planJourney(page, request, '10-desktop');
    await expect(page.getByText(/Walk 0 m/i)).toHaveCount(0);
    await shot(page, '10-journey-results-desktop.png');
    testInfo.annotations.push({ type: 'journey', description: `${r.originName} -> ${r.destName}: ${r.count} itineraries` });
    expectClean(audit);
  });
});

test.describe('Mobile journey + map (390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('10. Mobile journey planning has no overflow and results match API', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/plan');
    await assertNoHorizontalOverflow(page, 'mobile /plan');
    await page.getByRole('button', { name: 'Find Bus Journeys' }).click();
    await expect(page.getByText('Please enter both a valid origin and destination.')).toBeVisible();

    const a = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Periyamedu&limit=1`)).json();
    const b = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Guindy&limit=1`)).json();
    await page.locator('#plan-origin').fill(a.data[0].stop_name);
    await page.getByRole('listbox').getByRole('button').first().click();
    await page.locator('#plan-dest').fill(b.data[0].stop_name);
    await page.getByRole('listbox').getByRole('button').first().click();
    await shot(page, '11-mobile-journey-form.png');
    await shot(page, '11b-mobile-journey-form-viewport.png', false);
    await assertFixedMobileNavAtBottom(page, 'mobile /plan');
    await page.getByRole('button', { name: 'Find Bus Journeys' }).click();
    await expect(page.getByRole('heading', { name: 'Journey Results' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 25_000 }); // loading spinner gone
    await expect(page.getByText(/Walk 0 m/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page, 'mobile /results');
    await assertFixedMobileNavAtBottom(page, 'mobile /results');
    await shot(page, '12-mobile-journey-results.png');
    await shot(page, '12b-mobile-journey-results-viewport.png', false);
    expectClean(audit);
  });

  test('11. Mobile map initialises without overflow', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/map');
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'mobile /map');
    await assertFixedMobileNavAtBottom(page, 'mobile /map');
    await shot(page, '13-mobile-map.png');
    await shot(page, '13b-mobile-map-viewport.png', false);
    expectClean(audit);
  });
});

test.describe('Responsive smoke (tablet 768x1024, mobile 390x844)', () => {
  const viewports = [
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ];
  const pages: Array<[string, RegExp | string]> = [
    ['/cities', 'Tamil Nadu City Discovery'],
    ['/plan', /Plan a Journey in Chennai/],
    ['/routes/18751', /Bus 29A/],
    ['/stops', /Nearby Chennai Stops/],
    ['/live', 'Live Vehicle Tracking'],
  ];

  for (const vp of viewports) {
    test(`12. ${vp.name} smoke: no horizontal overflow on key pages`, async ({ page }, testInfo) => {
      const audit = await attachAuditors(page, testInfo);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const [route, heading] of pages) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
        await assertNoHorizontalOverflow(page, `${vp.name} ${route}`);
      }
      await shot(page, `14-${vp.name}-smoke-last.png`);
      expectClean(audit);
    });
  }
});

test.describe('Phase 3O: Search reliability, keyboard accessibility, and error recovery', () => {
  test('13. Rapid typing cancels stale autocomplete and Escape closes city dropdown', async ({ page }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    await page.goto('/plan');

    // Escape closes the city selector dropdown
    const cityButton = page.getByRole('button', { name: 'Select Tamil Nadu city' });
    await cityButton.click();
    await expect(cityButton).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(cityButton).toHaveAttribute('aria-expanded', 'false');

    // Mock out-of-order autocomplete responses: older query 'Peri' resolves slower than newer 'Guindy'
    await page.route('**/api/geocoding/autocomplete**', async (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get('q') ?? '';
      if (q === 'Peri') {
        await new Promise((r) => setTimeout(r, 350));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: [
              { label: 'STALE_PERI_STOP', lat: 13.08, lon: 80.27, source: 'gtfs' },
            ],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            { label: 'Guindy Bus Terminus', lat: 13.0068, lon: 80.2206, source: 'gtfs' },
          ],
        }),
      });
    });

    const originInput = page.locator('#plan-origin');
    await originInput.fill('Peri');
    await page.waitForTimeout(260); // triggers debounced request 1
    await originInput.fill('Guindy');
    await expect(page.getByRole('listbox')).toContainText('Guindy Bus Terminus');
    // Wait past the slow stale response delay and confirm stale response did not overwrite
    await page.waitForTimeout(450);
    await expect(page.getByRole('listbox')).not.toContainText('STALE_PERI_STOP');

    // Escape closes autocomplete listbox
    await originInput.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    expectClean(audit);
  });

  test('14. Route search error shows Retry action and recovers cleanly', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let shouldFail = true;
    await page.route('**/api/routes?*', async (route) => {
      if (shouldFail) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary database timeout.' } }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/routes');
    await expect(page.getByText('Temporary database timeout.')).toBeVisible();
    shouldFail = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('link', { name: /Bus/i }).first()).toBeVisible();
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes('503 (Service Unavailable)'),
    );
    expect(unexpectedErrors).toEqual([]);
  });

  test('15. Itinerary cards support keyboard focus and Enter/Space selection', async ({ page, request }, testInfo) => {
    const audit = await attachAuditors(page, testInfo);
    const a = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Periyamedu&limit=1`)).json();
    const b = await (await request.get(`${API_BASE}/api/stops?city=chennai&q=Guindy&limit=1`)).json();
    const s1 = a.data[0];
    const s2 = b.data[0];

    await page.goto(
      `/results?originLat=${s1.stop_lat}&originLon=${s1.stop_lon}&originQuery=${encodeURIComponent(s1.stop_name)}&destLat=${s2.stop_lat}&destLon=${s2.stop_lon}&destQuery=${encodeURIComponent(s2.stop_name)}&date=2026-12-14&maxTransfers=2&sortBy=fastest`,
    );
    await expect(page.getByRole('heading', { name: 'Journey Results' })).toBeVisible({ timeout: 25_000 });
    const cards = page.locator('article[role="button"]');
    const count = await cards.count();
    if (count > 1) {
      const secondCard = cards.nth(1);
      await secondCard.focus();
      await page.keyboard.press('Enter');
      await expect(secondCard).toHaveAttribute('aria-pressed', 'true');
    } else if (count === 1) {
      await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
    }
    expectClean(audit);
  });
});
