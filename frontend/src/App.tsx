import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';

// Pages load on demand so the login screen doesn't download three.js (the globe).
const PhantomHunter = lazy(() => import('./pages/PhantomHunter'));
const PhantomExplore = lazy(() => import('./pages/PhantomExplore'));
const PhantomProject = lazy(() => import('./pages/PhantomProject'));
const PhantomPower = lazy(() => import('./pages/PhantomPower'));
const PhantomTime = lazy(() => import('./pages/PhantomTime'));
const PhantomWhatIf = lazy(() => import('./pages/PhantomWhatIf'));
const PhantomCalibration = lazy(() => import('./pages/PhantomCalibration'));
const PhantomWorkbench = lazy(() => import('./pages/PhantomWorkbench'));
const NotFound = lazy(() => import('./pages/NotFound'));

/** Visitors land on the scroll story (a static page next to the app); someone already signed in goes straight to the tracker. */
function Landing() {
  if (localStorage.getItem('ph_signed_in')) return <Navigate to="/phantom" replace />;
  window.location.replace(`${import.meta.env.BASE_URL}story.html`);
  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Suspense fallback={<div role="status" style={{ padding: 48, fontSize: 15, color: "#5B5A7A", fontFamily: "Inter, system-ui, sans-serif" }}>Loading the page…</div>}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/phantom" element={<ProtectedRoute><ErrorBoundary key="Overview" page="Overview"><PhantomHunter /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/explore" element={<ProtectedRoute><ErrorBoundary key="Explore" page="Explore"><PhantomExplore /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/power" element={<ProtectedRoute><ErrorBoundary key="Power" page="Power"><PhantomPower /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/time" element={<ProtectedRoute><ErrorBoundary key="Time machine" page="Time machine"><PhantomTime /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/what-if" element={<ProtectedRoute><ErrorBoundary key="What-if" page="What-if"><PhantomWhatIf /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/calibration" element={<ProtectedRoute><ErrorBoundary key="Calibration" page="Calibration"><PhantomCalibration /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/workbench" element={<ProtectedRoute><ErrorBoundary key="Workbench" page="Workbench"><PhantomWorkbench /></ErrorBoundary></ProtectedRoute>} />
            <Route path="/phantom/:id" element={<ProtectedRoute><ErrorBoundary key="project" page="project"><PhantomProject /></ErrorBoundary></ProtectedRoute>} />
            <Route path="*" element={<ProtectedRoute><ErrorBoundary key="missing" page="missing"><NotFound /></ErrorBoundary></ProtectedRoute>} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
