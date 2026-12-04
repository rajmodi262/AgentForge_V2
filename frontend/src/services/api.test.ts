/**
 * API client: the session is an httpOnly cookie (never readable here); calls send it, a 401 drops the signed-in hint.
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

  it('login keeps no token in storage and later calls send the cookie', async () => {
    mockFetch.mockResolvedValueOnce(ok({ access_token: 'tok123', token_type: 'bearer' }));
    await api.login('a@b.com', 'pw');
    expect(api.isAuthenticated()).toBe(true);
    expect(JSON.stringify(localStorage)).not.toContain('tok123');

    mockFetch.mockResolvedValueOnce(ok({ id: '1', email: 'a@b.com', name: null, created_at: '' }));
    await api.getMe();
    const [url, opts] = mockFetch.mock.calls[1];
    expect(url).toBe(`${api.API_BASE}/auth/me`);
    expect(opts.credentials).toBe('include');
    expect(opts.headers.Authorization).toBeUndefined();
  });

  it('a 401 clears the token and surfaces the server message', async () => {
    localStorage.setItem(api.SIGNED_IN, '1');
    mockFetch.mockResolvedValueOnce({ ok: false, status: 401, json: () => Promise.resolve({ detail: 'Token expired' }) });
    await expect(api.getMe()).rejects.toEqual({ status: 401, detail: 'Token expired' });
    expect(api.isAuthenticated()).toBe(false);
  });

  it('a 422 list of problems becomes one readable sentence, not an object', () => {
    expect(api.errorText({ detail: [{ loc: ['body', 'password'], msg: 'Value error, Password must contain at least one number' }] })).toBe('Password must contain at least one number');
    expect(api.errorText({ detail: [{ loc: ['path', 'project_id'], msg: 'Input should be a valid UUID' }] })).toBe('project id: Input should be a valid UUID');
    expect(api.errorText(null)).toBe('');
  });

  it('a non-JSON error body still gives a readable error', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.reject(new Error('html')) });
    await expect(api.register('a@b.com', 'pw')).rejects.toEqual({ status: 500, detail: 'An error occurred' });
  });

  it('logout forgets the session and asks the server to clear the cookie', () => {
    localStorage.setItem(api.SIGNED_IN, '1');
    mockFetch.mockResolvedValueOnce(ok({ signed_out: true }));
    api.logout();
    expect(mockFetch.mock.calls[0][0]).toBe(`${api.API_BASE}/auth/logout`);
    expect(api.isAuthenticated()).toBe(false);
  });
});
