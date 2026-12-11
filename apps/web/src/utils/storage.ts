export interface LocationSelection {
  label: string;
  lat?: number;
  lon?: number;
}

export interface RecentJourneySearch {
  id: string;
  origin: LocationSelection;
  destination: LocationSelection;
  timestamp: string;
}

const RECENT_KEY = 'ztransit_recent_searches_v1';

export function getRecentSearches(): RecentJourneySearch[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentJourneySearch[];
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(origin: LocationSelection, destination: LocationSelection): void {
  try {
    const current = getRecentSearches().filter(
      (item) => !(item.origin.label === origin.label && item.destination.label === destination.label),
    );
    const updated: RecentJourneySearch[] = [
      {
        id: `${Date.now()}`,
        origin,
        destination,
        timestamp: new Date().toISOString(),
      },
      ...current,
    ].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // Ignore
  }
}
