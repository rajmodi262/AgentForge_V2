/**
 * Phantom Hunter — API client for sign-in (Phantom data calls live in phantom.ts)
 *
 * Centralized API client with auth headers, error handling, and typed responses.
 */

export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

// --- Types ---
interface ApiError {
  status: number;
  detail: string;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  user_id: string;
  title: string;
  business_idea: string;
  target_market: string | null;
  budget_range: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
}

export interface WorkflowStartResponse {
  message: string;
  workflow_id: string;
  websocket_url: string;
}

// --- Auth Token Management ---
function getToken(): string | null {
  return localStorage.getItem('agentforge_token');
}

function setToken(token: string): void {
  localStorage.setItem('agentforge_token', token);
}

function clearToken(): void {
  localStorage.removeItem('agentforge_token');
}

// --- Core Fetch Wrapper ---
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    // Handle specific error codes
    if (response.status === 401) {
      clearToken();
      // Don't redirect automatically — let the caller handle it
    }

    let detail = 'An error occurred';
    try {
      const errorBody = await response.json();
      detail = errorBody.detail || detail;
    } catch {
      // response body might not be JSON
    }

    const error: ApiError = { status: response.status, detail };
    throw error;
  }

  return response.json();
}

// --- Auth API ---
export async function register(email: string, password: string, name?: string) {
  const data = await apiFetch<{ access_token: string; token_type: string }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
  setToken(data.access_token);
  return data;
}

export async function login(email: string, password: string) {
  const data = await apiFetch<{ access_token: string; token_type: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setToken(data.access_token);
  return data;
}

export function logout() {
  clearToken();
}

export async function getMe(): Promise<User> {
  return apiFetch<User>('/auth/me');
}

export function isAuthenticated(): boolean {
  return !!getToken();
}
