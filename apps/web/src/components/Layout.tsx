import { useEffect, useRef, useState } from 'react';
import {
  Bus,
  ChevronDown,
  Compass,
  Globe2,
  Home,
  Map as MapIcon,
  MapPin,
  Radio,
  Route,
} from 'lucide-react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { COVERAGE_BADGE_MAP, useCity } from '../context/CityContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/plan', label: 'Journey', icon: Compass },
  { to: '/routes', label: 'Routes', icon: Route },
  { to: '/stops', label: 'Stops', icon: MapPin },
  { to: '/map', label: 'Map', icon: MapIcon },
  { to: '/live', label: 'Live', icon: Radio },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const { cities, selectedCity, selectCity } = useCity();
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const cov = COVERAGE_BADGE_MAP[selectedCity.coverage_status];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Link to="/" className="flex items-center gap-2.5 font-bold text-slate-900">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
                <Bus className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-lg tracking-tight">ZTransit</span>
            </Link>

            {/* Functional Tamil Nadu City Selector */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Select Tamil Nadu city"
                className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50/80 px-2.5 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{selectedCity.name}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
              </button>

              {menuOpen && (
                <div className="absolute left-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl sm:w-80">
                  <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Tamil Nadu Cities
                  </div>
                  <div className="max-h-64 space-y-1 overflow-y-auto">
                    {cities.map((c) => {
                      const cCov = COVERAGE_BADGE_MAP[c.coverage_status];
                      const active = c.city_id === selectedCity.city_id;
                      return (
                        <button
                          key={c.city_id}
                          type="button"
                          onClick={() => {
                            selectCity(c.city_id);
                            setMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                            active
                              ? 'bg-brand-50 font-semibold text-brand-800'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div>
                            <div className="font-semibold">{c.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {c.district_name} District
                            </div>
                          </div>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cCov.badgeClass}`}
                          >
                            {cCov.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate('/cities');
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      <Globe2 className="h-3.5 w-3.5" />
                      Explore All Tamil Nadu Cities
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-0.5 md:flex lg:gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition lg:gap-1.5 lg:px-3 lg:text-sm ${
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
            <NavLink
              to="/cities"
              className={({ isActive }) =>
                `inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition lg:gap-1.5 lg:px-3 lg:text-sm ${
                  isActive
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              <Globe2 className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
              Cities
            </NavLink>
          </nav>
        </div>

        {/* Unsupported / Pending City Coverage Banner */}
        {!selectedCity.is_active && (
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
              <span>
                <strong>{selectedCity.name}</strong> ({cov.label}):{' '}
                {selectedCity.coverage_notes ?? cov.summary}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectCity('chennai')}
                  className="rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  Switch to Chennai (Active)
                </button>
                <Link to="/cities" className="font-semibold underline">
                  City Coverage
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 md:pb-10">{children}</main>

      <footer className="hidden border-t border-slate-200 bg-white py-4 text-xs text-slate-500 md:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4">
          <span>
            ZTransit Tamil Nadu — {selectedCity.name} ({selectedCity.district_name} District)
          </span>
          <span className="truncate">{selectedCity.attribution_text}</span>
        </div>
      </footer>

      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-20 grid grid-cols-7 border-t border-slate-200 bg-white py-1 md:hidden"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex min-h-[44px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                isActive ? 'text-brand-600' : 'text-slate-500'
              }`
            }
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <NavLink
          to="/cities"
          className={({ isActive }) =>
            `flex min-h-[44px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
              isActive ? 'text-brand-600' : 'text-slate-500'
            }`
          }
        >
          <Globe2 className="h-4 w-4" aria-hidden="true" />
          <span>Cities</span>
        </NavLink>
      </nav>
    </div>
  );
}
