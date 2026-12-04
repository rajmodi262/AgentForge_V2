/**
 * Phantom Hunter — Auth Hook
 * 
 * React context for global authentication state.
 */

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import * as api from '../services/api';
import { DEMO } from '../services/phantom';

const VISITOR: api.User = { id: 'demo', email: 'demo visitor', name: null, created_at: '' };

interface AuthState {
  user: api.User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  logout: () => void;
  error: string | null;
  clearError: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<api.User | null>(DEMO ? VISITOR : null);
  const [isLoading, setIsLoading] = useState(!DEMO);
  const [error, setError] = useState<string | null>(null);

  // Check for existing token on mount
  useEffect(() => {
    if (DEMO) return;
    if (api.isAuthenticated()) {
      api.getMe()
        .then(setUser)
        .catch(() => {
          api.logout();
        })
        .finally(() => setIsLoading(false));
    } else {
      setIsLoading(false);
    }
  }, []);

  const login = async (email: string, password: string) => {
    setError(null);
    try {
      await api.login(email, password);
      const me = await api.getMe();
      setUser(me);
    } catch (err: any) {
      // fetch throws TypeError when the server can't be reached; that is not a wrong password
      const msg = err instanceof TypeError ? 'The server could not be reached. Check that the backend is running, then try again.' : err?.detail || 'Login failed. Please check your credentials.';
      setError(msg);
      throw err;
    }
  };

  const register = async (email: string, password: string, name?: string) => {
    setError(null);
    try {
      await api.register(email, password, name);
      const me = await api.getMe();
      setUser(me);
    } catch (err: any) {
      const msg = err instanceof TypeError ? 'The server could not be reached. Check that the backend is running, then try again.' : err?.detail || 'Registration failed. Please try again.';
      setError(msg);
      throw err;
    }
  };

  const logout = () => {
    api.logout();
    setUser(null);
  };

  const clearError = () => setError(null);

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user,
      isLoading,
      login,
      register,
      logout,
      error,
      clearError,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
