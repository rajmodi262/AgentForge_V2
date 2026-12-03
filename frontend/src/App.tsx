import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';

// Pages load on demand so the login screen doesn't download three.js (the globe).
const PhantomHunter = lazy(() => import('./pages/PhantomHunter'));
const PhantomProject = lazy(() => import('./pages/PhantomProject'));
const PhantomPower = lazy(() => import('./pages/PhantomPower'));
const PhantomTime = lazy(() => import('./pages/PhantomTime'));
const PhantomWhatIf = lazy(() => import('./pages/PhantomWhatIf'));
const PhantomCalibration = lazy(() => import('./pages/PhantomCalibration'));
const PhantomWorkbench = lazy(() => import('./pages/PhantomWorkbench'));

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Navigate to="/phantom" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/phantom" element={<ProtectedRoute><PhantomHunter /></ProtectedRoute>} />
            <Route path="/phantom/power" element={<ProtectedRoute><PhantomPower /></ProtectedRoute>} />
            <Route path="/phantom/time" element={<ProtectedRoute><PhantomTime /></ProtectedRoute>} />
            <Route path="/phantom/what-if" element={<ProtectedRoute><PhantomWhatIf /></ProtectedRoute>} />
            <Route path="/phantom/calibration" element={<ProtectedRoute><PhantomCalibration /></ProtectedRoute>} />
            <Route path="/phantom/workbench" element={<ProtectedRoute><PhantomWorkbench /></ProtectedRoute>} />
            <Route path="/phantom/:id" element={<ProtectedRoute><PhantomProject /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/phantom" replace />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
