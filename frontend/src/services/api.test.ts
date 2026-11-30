/**
 * API client: the auth token is stored on sign-in, sent on every call, and dropped on a 401.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as api from './api';

const mockFetch = vi.fn();
globalThis.fetch = mockFetch as unknown as typeof fetch;

const ok = (body: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(body) });

describe('API client', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    localStorage.clear();
  });

  it('login stores the token and later calls send it', async () => {
    mockFetch.mockResolvedValueOnce(ok({ access_token: 'tok123', token_type: 'bearer' }));
    await api.login('a@b.com', 'pw');
    expect(api.isAuthenticated()).toBe(true);

    mockFetch.mockResolvedValueOnce(ok({ id: '1', email: 'a@b.com', name: null, created_at: '' }));
    await api.getMe();
    const [url, opts] = mockFetch.mock.calls[1];
    expect(url).toBe(`${api.API_BASE}/auth/me`);
    expect(opts.headers.Authorization).toBe('Bearer tok123');
  });

  it('a 401 clears the token and surfaces the server message', async () => {
    localStorage.setItem('agentforge_token', 'expired');
    mockFetch.mockResolvedValueOnce({ ok: false, status: 401, json: () => Promise.resolve({ detail: 'Token expired' }) });
    await expect(api.getMe()).rejects.toEqual({ status: 401, detail: 'Token expired' });
    expect(api.isAuthenticated()).toBe(false);
  });

  it('a non-JSON error body still gives a readable error', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.reject(new Error('html')) });
    await expect(api.register('a@b.com', 'pw')).rejects.toEqual({ status: 500, detail: 'An error occurred' });
  });

  it('logout forgets the token', () => {
    localStorage.setItem('agentforge_token', 't');
    api.logout();
    expect(api.isAuthenticated()).toBe(false);
  });
});
