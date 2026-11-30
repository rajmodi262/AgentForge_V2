import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import PhantomHunter from './pages/PhantomHunter';
import PhantomProject from './pages/PhantomProject';
import PhantomPower from './pages/PhantomPower';
import PhantomTime from './pages/PhantomTime';
import PhantomWhatIf from './pages/PhantomWhatIf';
import PhantomCalibration from './pages/PhantomCalibration';
import PhantomWorkbench from './pages/PhantomWorkbench';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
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
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
