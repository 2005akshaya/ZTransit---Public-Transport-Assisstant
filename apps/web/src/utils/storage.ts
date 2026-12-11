export interface LocationSelection {
  label: string;
  lat?: number;
  lon?: number;
}

export interface RecentJourneySearch {
  id: string;
  city_id?: string;
  origin: LocationSelection;
  destination: LocationSelection;
  timestamp: string;
}

const RECENT_KEY = 'ztransit_recent_searches_v1';
const CITY_KEY = 'ztransit_selected_city_v1';

export function getStoredCityId(): string {
  try {
    return localStorage.getItem(CITY_KEY) || 'chennai';
  } catch {
    return 'chennai';
  }
}

export function setStoredCityId(cityId: string): void {
  try {
    localStorage.setItem(CITY_KEY, cityId);
  } catch {
    // Ignore storage quota errors
  }
}

export function getRecentSearches(cityId = 'chennai'): RecentJourneySearch[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentJourneySearch[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => (item.city_id ?? 'chennai') === cityId).slice(0, 6);
  } catch {
    return [];
  }
}

export function saveRecentSearch(
  origin: LocationSelection,
  destination: LocationSelection,
  cityId = 'chennai',
): void {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const all: RecentJourneySearch[] = raw ? (JSON.parse(raw) as RecentJourneySearch[]) : [];
    const current = (Array.isArray(all) ? all : []).filter(
      (item) =>
        !(
          (item.city_id ?? 'chennai') === cityId &&
          item.origin.label === origin.label &&
          item.destination.label === destination.label
        ),
    );
    const updated: RecentJourneySearch[] = [
      {
        id: `${Date.now()}`,
        city_id: cityId,
        origin,
        destination,
        timestamp: new Date().toISOString(),
      },
      ...current,
    ].slice(0, 18);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearRecentSearches(cityId = 'chennai'): void {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return;
    const all = JSON.parse(raw) as RecentJourneySearch[];
    const remaining = (Array.isArray(all) ? all : []).filter(
      (item) => (item.city_id ?? 'chennai') !== cityId,
    );
    localStorage.setItem(RECENT_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore
  }
}
