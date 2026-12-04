/**
 * Phantom Hunter — Protected Route
 *
 * Redirects to /login if user is not authenticated.
 * Shows a light loading state while checking auth state.
 */

import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { colors, gradients } from '../styles/tokens';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div role="status" style={{ minHeight: '100vh', background: gradients.background, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', system-ui, sans-serif" }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: '2.5rem', height: '2.5rem', borderRadius: '50%', border: `3px solid ${colors.blueTint}`, borderTopColor: colors.blueDeep, animation: 'spin 0.8s linear infinite', margin: '0 auto 1rem' }} />
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          <div style={{ color: colors.textMuted, fontSize: 15 }}>Loading…</div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search, reason: 'signin' }} />;
  }

  return <>{children}</>;
}
