import { useEffect, useRef, useState } from 'react';
import { Bus, LocateFixed, MapPin, X } from 'lucide-react';
import type { GeocodePlace } from '@ztransit/shared';
import { api, isAbortError } from '../api/client';
import { useCity } from '../context/CityContext';
import type { LocationSelection } from '../utils/storage';

interface Props {
  id: string;
  label: string;
  placeholder: string;
  value: LocationSelection;
  onChange: (next: LocationSelection) => void;
  allowCurrentLocation?: boolean;
}

export function LocationInput({
  id,
  label,
  placeholder,
  value,
  onChange,
  allowCurrentLocation = false,
}: Props) {
  const { selectedCityId, selectedCity } = useCity();
  const [suggestions, setSuggestions] = useState<GeocodePlace[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    setSuggestions([]);
    setOpen(false);
  }, [selectedCityId]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const q = value.label.trim();
    if (q.length < 2 || (value.lat !== undefined && !open)) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const myReqId = ++reqIdRef.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.autocompleteLocations(q, 6, selectedCityId, controller.signal);
        if (!controller.signal.aborted && myReqId === reqIdRef.current) {
          setSuggestions(res.data);
        }
      } catch (err) {
        if (!isAbortError(err) && myReqId === reqIdRef.current) {
          setSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted && myReqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value.label, value.lat, open, selectedCityId]);

  const handleUseCurrentLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lon = Number(pos.coords.longitude.toFixed(5));
        let resolvedLabel = `Current Location (${lat}, ${lon})`;
        try {
          const rev = await api.reverseGeocode(lat, lon, selectedCityId);
          resolvedLabel = rev.data.label.split(',').slice(0, 2).join(', ');
        } catch {
          // Keep coordinate label if reverse geocode fails
        }
        onChange({ label: resolvedLabel, lat, lon });
        setOpen(false);
        setLocating(false);
      },
      (err) => {
        setGeoError(err.message || 'Location permission denied.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && (loading || suggestions.length > 0)}
          aria-controls={`${id}-listbox`}
          value={value.label}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          onChange={(e) => {
            setGeoError(null);
            setOpen(true);
            onChange({ label: e.target.value, lat: undefined, lon: undefined });
          }}
          className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-3.5 pr-20 text-sm text-slate-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {value.label && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => {
                onChange({ label: '', lat: undefined, lon: undefined });
                setSuggestions([]);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {allowCurrentLocation && (
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={locating}
              title="Use current GPS location"
              aria-label="Use current GPS location"
              className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 disabled:opacity-50"
            >
              <LocateFixed className={`h-4 w-4 ${locating ? 'animate-pulse' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {geoError && <p className="mt-1 text-xs text-red-600">{geoError}</p>}

      {open && (loading || suggestions.length > 0) && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {loading && suggestions.length === 0 && (
            <li className="px-3.5 py-2 text-xs text-slate-500">
              Searching {selectedCity.name} stops & places...
            </li>
          )}
          {suggestions.map((place, idx) => (
            <li key={`${place.label}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  onChange({ label: place.label, lat: place.lat, lon: place.lon });
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-brand-50"
              >
                {place.provider === 'local_stop' ? (
                  <Bus className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                ) : (
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-800">{place.label}</p>
                  <p className="text-xs text-slate-500">
                    {place.provider === 'local_stop' ? 'Verified Bus Stop' : 'OSM Place'} ·{' '}
                    {place.lat.toFixed(4)}, {place.lon.toFixed(4)}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
