/**
 * Phantom client: number formatting the screens rely on, score bands that match the backend,
 * and requests that carry the sign-in token.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fmtMW, pct, scoreColor, phantom, matches, demoFile, WS_BASE, type PhProject } from './phantom';
import { API_BASE } from './api';

const mockFetch = vi.fn();
globalThis.fetch = mockFetch as unknown as typeof fetch;

describe('formatting', () => {
  it('shows MW below a gigawatt and GW above it', () => {
    expect(fmtMW(null)).toBe('—');
    expect(fmtMW(149.6)).toBe('150 MW');
    expect(fmtMW(1500)).toBe('1.5 GW');
    expect(fmtMW(78186)).toBe('78 GW');
  });

  it('formats shares as percentages', () => {
    expect(pct(undefined)).toBe('—');
    expect(pct(0.405)).toBe('41%');
    expect(pct(0.1912, 1)).toBe('19.1%');
  });

  it('score colours follow the report bands: likely ≥70%, at risk 45–70%, phantom risk <45%', () => {
    const [green, amber, red] = ['#2F5FA8', '#6B6E9E', '#A3452A']; // likely, at risk, phantom risk
    expect(scoreColor(0.7)).toBe(green);
    expect(scoreColor(0.69)).toBe(amber);
    expect(scoreColor(0.45)).toBe(amber);
    expect(scoreColor(0.44)).toBe(red);
  });
});

it('demo file names follow the backend rule (demo.file_name)', () => {
  expect(demoFile('/who-to-call?segment=power&limit=8')).toBe('who-to-call_segment_power_limit_8.json');
});

describe('requests', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    localStorage.clear();
  });

  it('sends the session cookie and hits the phantom API', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ total: 0, projects: [] }) });
    await phantom.projects('?country=India');
    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toBe(`${API_BASE}/phantom/projects?country=India`);
    expect(opts.credentials).toBe('include');
  });

  it('turns a server error into a readable message', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404, json: () => Promise.resolve({ detail: 'Project not found' }) });
    await expect(phantom.project('x')).rejects.toThrow('Project not found');
    mockFetch.mockResolvedValueOnce({ ok: false, status: 502, json: () => Promise.reject(new Error('html')) });
    await expect(phantom.summary()).rejects.toThrow('HTTP 502');
  });

  it('posts JSON for a hunt and builds a websocket base without the API prefix', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ run_id: 'r1', websocket_url: '/ws/hunt-r1' }) });
    await phantom.hunt('india');
    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({ region: 'india', max_rounds: 2 });
    expect(WS_BASE.startsWith('ws')).toBe(true);
    expect(WS_BASE.endsWith('/api/v1')).toBe(false);
  });
});

describe('search', () => {
  it('finds a project by any mix of words, and by the names people use', () => {
    const p = { name: 'Yotta D1', developer: 'Yotta', city: 'Bengaluru', state: 'Karnataka', country: 'India', stage_name: 'LIVE' } as PhProject;
    expect(matches(p, 'yotta bangalore live')).toBe(true);
    expect(matches(p, 'yotta mumbai')).toBe(false);
    expect(matches(p, '')).toBe(true);
  });
});
