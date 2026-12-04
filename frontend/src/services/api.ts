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

// --- Session ---
// The token lives in an httpOnly cookie set by the server, so page scripts never see it.
// SIGNED_IN is only a hint for routing ("try /auth/me"); it grants nothing.
export const SIGNED_IN = 'ph_signed_in';
localStorage.removeItem('agentforge_token');   // tokens stored by older versions

function markSignedIn(): void {
  localStorage.setItem(SIGNED_IN, '1');
}

function clearToken(): void {
  localStorage.removeItem(SIGNED_IN);
}

// --- Core Fetch Wrapper ---
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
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
      detail = errorText(errorBody) || detail;
    } catch {
      // response body might not be JSON
    }

    const error: ApiError = { status: response.status, detail };
    throw error;
  }

  return response.json();
}

/** The server sends `detail` as a sentence, or as a list of {loc, msg} when the input is invalid (422). Screens need one sentence. */
export function errorText(body: { detail?: unknown } | null): string {
  const d = body?.detail;
  if (typeof d === 'string') return d;
  if (!Array.isArray(d)) return '';
  return d.map((e: { loc?: unknown[]; msg?: string }) => {
    const msg = (e.msg || 'Invalid input').replace(/^Value error, /, '');
    const field = e.loc?.[e.loc.length - 1];
    return typeof field === 'string' && field !== 'body' && !msg.toLowerCase().includes(field.toLowerCase()) ? `${field.replace(/_/g, ' ')}: ${msg}` : msg;
  }).join('. ');
}

// --- Auth API ---
export async function register(email: string, password: string, name?: string) {
  const data = await apiFetch<{ access_token: string; token_type: string }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
  markSignedIn();
  return data;
}

export async function login(email: string, password: string) {
  const data = await apiFetch<{ access_token: string; token_type: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  markSignedIn();
  return data;
}

export function logout() {
  clearToken();
  // the server clears the cookie; if it is unreachable the cookie simply expires
  fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
}

export async function getMe(): Promise<User> {
  return apiFetch<User>('/auth/me');
}

export function isAuthenticated(): boolean {
  return localStorage.getItem(SIGNED_IN) === '1';
}
