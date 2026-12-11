import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CityMetadata } from '@ztransit/shared';

const CHENNAI: CityMetadata = {
  city_id: 'chennai',
  name: 'Chennai',
  district_name: 'Chennai',
  state_code: 'TN',
  state_name: 'Tamil Nadu',
  center_lat: 13.0827,
  center_lon: 80.2707,
  bbox: { min_lat: 12.5, min_lon: 79.7, max_lat: 13.6, max_lon: 80.45 },
  coverage_status: 'schedule_data_available',
  is_active: true,
  live_tracking_available: false,
  attribution_text: 'MTC ChennaiGTFS',
  operators: [
    {
      agency_id: '69',
      agency_name: 'MTC',
      operator_code: 'MTC',
      primary_mode_id: 3,
      mode_code: 'BUS',
      mode_name: 'Bus',
    },
  ],
  hubs: [],
  route_count: 4611,
  stop_count: 5580,
  trip_count: 47047,
};

const MADURAI: CityMetadata = {
  city_id: 'madurai',
  name: 'Madurai',
  district_name: 'Madurai',
  state_code: 'TN',
  state_name: 'Tamil Nadu',
  center_lat: 9.9252,
  center_lon: 78.1198,
  bbox: { min_lat: 9.8, min_lon: 77.98, max_lat: 10.05, max_lon: 78.25 },
  coverage_status: 'integration_pending',
  is_active: false,
  live_tracking_available: false,
  attribution_text: 'Pending',
  operators: [],
  hubs: [],
  route_count: 0,
  stop_count: 0,
  trip_count: 0,
};

let mockSelectedCity = CHENNAI;

vi.mock('../src/context/CityContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/context/CityContext')>();
  return {
    ...actual,
    useCity: () => ({
      cities: [CHENNAI, MADURAI],
      selectedCityId: mockSelectedCity.city_id,
      selectedCity: mockSelectedCity,
      setSelectedCityId: () => {},
      loading: false,
    }),
  };
});

import { ProvenanceBadge } from '../src/components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../src/components/StatusStates';
import { Layout } from '../src/components/Layout';
import { LocationInput } from '../src/components/LocationInput';
import { ApiClientError, api, isAbortError } from '../src/api/client';
import { CitiesPage } from '../src/pages/CitiesPage';
import { LiveTrackingPage } from '../src/pages/LiveTrackingPage';
import { MapPage } from '../src/pages/MapPage';

describe('Phase 3L: Frontend Passenger UI Component Contracts', () => {
  it('renders ProvenanceBadge states accurately without fabricating live status', () => {
    expect(renderToStaticMarkup(<ProvenanceBadge provenance="scheduled" />)).toContain('Scheduled');
    expect(renderToStaticMarkup(<ProvenanceBadge provenance="estimated" />)).toContain('Estimated');
    expect(renderToStaticMarkup(<ProvenanceBadge provenance="live" ageSeconds={12} />)).toContain('Live (12s ago)');
    expect(renderToStaticMarkup(<ProvenanceBadge provenance="unavailable" />)).toContain('Live Unavailable');
  });

  it('renders LoadingSpinner, ErrorBanner, and EmptyState cleanly', () => {
    expect(renderToStaticMarkup(<LoadingSpinner label="Searching..." />)).toContain('Searching...');
    expect(renderToStaticMarkup(<ErrorBanner message="API unreachable" />)).toContain('API unreachable');
    expect(
      renderToStaticMarkup(
        <EmptyState title="No routes found" description="Try another query." />,
      ),
    ).toContain('No routes found');
  });

  it('renders CitiesPage distinguishing active Chennai from inactive pending cities', () => {
    mockSelectedCity = CHENNAI;
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/cities']}>
        <Routes>
          <Route path="/cities" element={<CitiesPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(html).toContain('Chennai');
    expect(html).toContain('Madurai');
    expect(html).toContain('Schedule data available');
    expect(html).toContain('Integration pending');
  });

  it('renders LiveTrackingPage with Live Unavailable badge by default', () => {
    mockSelectedCity = CHENNAI;
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/live']}>
        <Routes>
          <Route path="/live" element={<LiveTrackingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(html).toContain('Live Vehicle Tracking');
    expect(html).toContain('Live Unavailable');
  });

  it('renders MapPage with active Chennai vs inactive Madurai distinction', () => {
    mockSelectedCity = CHENNAI;
    const activeHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/map']}>
        <Routes>
          <Route path="/map" element={<MapPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(activeHtml).toContain('Scheduled');
    expect(activeHtml).toContain('Live Unavailable');

    mockSelectedCity = MADURAI;
    const inactiveHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/map']}>
        <Routes>
          <Route path="/map" element={<MapPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(inactiveHtml).toContain('Madurai');
    expect(inactiveHtml).toContain('unavailable for Madurai');
  });
});

describe('Phase 3O: Search Reliability, Error Handling, and Accessibility Contracts', () => {
  it('detects AbortError instances accurately and preserves normal errors', () => {
    const domAbort = new Error('The operation was aborted.');
    domAbort.name = 'AbortError';
    expect(isAbortError(domAbort)).toBe(true);
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('Network failure'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('forwards AbortSignal in api.searchRoutes and returns passenger-friendly network error', async () => {
    const controller = new AbortController();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    try {
      await expect(
        api.searchRoutes('101', 10, 'chennai', undefined, controller.signal),
      ).rejects.toMatchObject({
        code: 'NETWORK_ERROR',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const init = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined;
      expect(init?.signal).toBe(controller.signal);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('renders LocationInput with combobox ARIA attributes and ErrorBanner retry action', () => {
    const inputHtml = renderToStaticMarkup(
      <LocationInput
        id="test-loc"
        label="Origin"
        placeholder="Search stop"
        value={{ query: '' }}
        onChange={() => {}}
      />,
    );
    expect(inputHtml).toContain('role="combobox"');
    expect(inputHtml).toContain('aria-autocomplete="list"');
    expect(inputHtml).toContain('aria-expanded="false"');
    expect(inputHtml).toContain('aria-controls="test-loc-listbox"');

    const retryHtml = renderToStaticMarkup(
      <ErrorBanner message="Temporary network error" onRetry={() => {}} />,
    );
    expect(retryHtml).toContain('Temporary network error');
    expect(retryHtml).toContain('Retry');
  });

  it('renders Layout with menu ARIA and 44px minimum mobile touch targets', () => {
    mockSelectedCity = CHENNAI;
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <Layout>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('min-h-[44px]');
    expect(html).toContain('focus-visible:ring-2');
  });
});
