import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { CityProvider } from './context/CityContext';
import { CitiesPage } from './pages/CitiesPage';
import { HomePage } from './pages/HomePage';
import { JourneyResultsPage } from './pages/JourneyResultsPage';
import { JourneySearchPage } from './pages/JourneySearchPage';
import { LiveTrackingPage } from './pages/LiveTrackingPage';
import { MapPage } from './pages/MapPage';
import { NearbyStopsPage } from './pages/NearbyStopsPage';
import { RouteDetailsPage } from './pages/RouteDetailsPage';
import { ScheduleDetailsPage } from './pages/ScheduleDetailsPage';

export function App() {
  return (
    <BrowserRouter>
      <CityProvider>
        <Layout>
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
        </Layout>
      </CityProvider>
    </BrowserRouter>
  );
}

export default App;
