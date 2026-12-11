import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LoadingSpinner } from './components/StatusStates';
import { CityProvider } from './context/CityContext';
import { HomePage } from './pages/HomePage';

const CitiesPage = lazy(() => import('./pages/CitiesPage').then((m) => ({ default: m.CitiesPage })));
const JourneySearchPage = lazy(() =>
  import('./pages/JourneySearchPage').then((m) => ({ default: m.JourneySearchPage })),
);
const JourneyResultsPage = lazy(() =>
  import('./pages/JourneyResultsPage').then((m) => ({ default: m.JourneyResultsPage })),
);
const RouteDetailsPage = lazy(() =>
  import('./pages/RouteDetailsPage').then((m) => ({ default: m.RouteDetailsPage })),
);
const NearbyStopsPage = lazy(() =>
  import('./pages/NearbyStopsPage').then((m) => ({ default: m.NearbyStopsPage })),
);
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })));
const ScheduleDetailsPage = lazy(() =>
  import('./pages/ScheduleDetailsPage').then((m) => ({ default: m.ScheduleDetailsPage })),
);
const LiveTrackingPage = lazy(() =>
  import('./pages/LiveTrackingPage').then((m) => ({ default: m.LiveTrackingPage })),
);

export function App() {
  return (
    <BrowserRouter>
      <CityProvider>
        <Layout>
          <Suspense fallback={<LoadingSpinner label="Loading page..." />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/cities" element={<CitiesPage />} />
              <Route path="/plan" element={<JourneySearchPage />} />
              <Route path="/results" element={<JourneyResultsPage />} />
              <Route path="/routes" element={<RouteDetailsPage />} />
              <Route path="/routes/:id" element={<RouteDetailsPage />} />
              <Route path="/stops" element={<NearbyStopsPage />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/schedules/route/:routeId" element={<ScheduleDetailsPage />} />
              <Route path="/schedules/:tripId" element={<ScheduleDetailsPage />} />
              <Route path="/live" element={<LiveTrackingPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Layout>
      </CityProvider>
    </BrowserRouter>
  );
}

export default App;
