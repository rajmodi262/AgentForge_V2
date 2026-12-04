/**
 * Phantom Hunter — Login / Register Page
 *
 * A white card on the lavender page. The password rule is always shown; errors are plain sentences.
 */

import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { card, pill, display } from '../components/phantomUi';
import { colors, gradients } from '../styles/tokens';

export default function Login() {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgot, setForgot] = useState(false);
  const guestBtn = useRef<HTMLButtonElement>(null);
  const { login, register, error, clearError } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const params = new URLSearchParams(loc.search);
  const state = (loc.state as { from?: string; reason?: string } | null) ?? (params.get('expired') ? { from: params.get('from') ?? undefined, reason: 'expired' } : null);
  const from = state?.from;
  const back = from && from.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/phantom';   // only same-site paths

  // Reviewers should not need an account: a one-click guest account, with a random password nobody sees.
  // shortcut: one user row per guest visit, fine for a portfolio app; add a shared read-only role if it grows.
  const guest = async () => {
    setLoading(true);
    try {
      const rnd = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      await register(`guest-${rnd.slice(0, 10)}@guest.phantom-hunter.app`, `G-${rnd}-9a`, 'Guest');
      navigate(back);
    } catch { /* error shown from auth context */ } finally { setLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isRegister) {
        await register(email, password, name || undefined);
      } else {
        await login(email, password);
      }
      navigate(back);
    } catch {
      // Error is set in auth context
    } finally {
      setLoading(false);
    }
  };

  // one sentence: capital first letter, full stop at the end
  const e = error?.trim();
  const sentence = e && `${e[0].toUpperCase()}${e.slice(1)}${/[.!?]$/.test(e) ? '' : '.'}`;

  return (
    <div style={{ minHeight: '100vh', background: gradients.background, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', system-ui, sans-serif", padding: '2rem', color: colors.ink }}>
      <div style={{ width: '100%', maxWidth: 440 }}>
        <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
          <div style={{ fontFamily: display, fontSize: '2rem', fontWeight: 600, color: colors.ink, letterSpacing: '-0.01em' }}>Phantom Hunter</div>
          <div style={{ color: colors.textMuted, fontSize: 15, marginTop: 4 }}>Which data-centre projects are real</div>
          <div style={{ color: colors.ink, fontSize: 14, marginTop: 12, lineHeight: 1.55 }}>
            AI agents read the news on 398 data-centre projects in India, Malaysia, Singapore and Indonesia, check every claim against its source, and score how likely each one is to be built.
          </div>
          <div style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>Built by Raj Modi · Agentic AI &amp; Product Intelligence internship candidate</div>
        </div>

        <div style={{ ...card, padding: '2.25rem' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, margin: '0 0 0.4rem 0', color: colors.ink }}>
            {isRegister ? 'Create an account' : 'Sign in'}
          </h1>
          <p style={{ color: colors.textMuted, fontSize: 15, margin: '0 0 1.75rem 0' }}>
            {isRegister ? 'Track which data-centre projects are real.' : state?.reason === 'signin' ? 'Sign in to open that page. Or look around as a guest.' : state?.reason === 'expired' ? 'Your session ended. Sign in again to carry on where you were.' : state?.reason === 'signedout' ? 'You are signed out.' : 'Use your account, or look around as a guest.'}
          </p>
          <button ref={guestBtn} type="button" onClick={guest} disabled={loading}
            style={{ ...pill('accent'), width: '100%', justifyContent: 'center', padding: '0.85rem', fontSize: 15, marginBottom: '1.5rem', cursor: loading ? 'not-allowed' : 'pointer' }}>
            Look around as a guest, no account needed
          </button>

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <div style={{ marginBottom: '1.25rem' }}>
                <label htmlFor="name" style={labelStyle}>Full name</label>
                <input id="name" autoComplete="name" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" style={inputStyle} />
              </div>
            )}

            <div style={{ marginBottom: '1.25rem' }}>
              <label htmlFor="email" style={labelStyle}>Email</label>
              <input id="email" aria-invalid={!!sentence} aria-describedby="form-error" autoComplete="email" type="email" value={email} onChange={e => { setEmail(e.target.value); clearError(); }}
                placeholder="you@example.com" required style={inputStyle} />
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <label htmlFor="password" style={labelStyle}>Password</label>
                {!isRegister && <button type="button" onClick={() => { setForgot((f) => !f); guestBtn.current?.focus(); }} aria-expanded={forgot}
                  style={{ background: 'none', border: 'none', padding: 0, color: colors.blueDeep, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}>Forgot password?</button>}
              </div>
              {forgot && !isRegister && <div role="note" style={{ fontSize: 13, color: colors.ink, background: colors.blueTint, borderRadius: 12, padding: '8px 12px', marginBottom: 8, lineHeight: 1.5 }}>
                There is no password reset: accounts here are optional and hold no data of yours. Use <b>Look around as a guest</b> above, or create a new account.
              </div>}
              <input id="password" aria-invalid={!!sentence} aria-describedby={isRegister ? 'password-rule form-error' : 'form-error'} autoComplete={isRegister ? 'new-password' : 'current-password'} type="password"
                value={password} onChange={e => { setPassword(e.target.value); clearError(); }} placeholder="••••••••" required minLength={8} style={inputStyle} />
              {isRegister && <div id="password-rule" style={{ color: colors.textMuted, fontSize: 13, marginTop: 6 }}>At least 8 characters, with a letter and a number.</div>}
            </div>

            <button type="submit" disabled={loading}
              style={{ ...pill('primary'), width: '100%', justifyContent: 'center', padding: '0.85rem', fontSize: 15, background: colors.blueDeep, color: colors.white, opacity: loading ? 0.6 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}>
              {loading ? (isRegister ? 'Creating your account…' : 'Signing in…') : isRegister ? 'Create account' : 'Sign in'}
            </button>
            {/* space kept for the error, so the card does not jump when one appears */}
            <div id="form-error" role="alert" style={{ minHeight: 46, marginTop: 10, color: colors.peachDeep, fontSize: 14, lineHeight: 1.5 }}>
              {sentence && <div style={{ background: colors.peachTint, border: `1px solid ${colors.peach}`, borderRadius: 14, padding: '0.6rem 1rem' }}>{sentence}</div>}
            </div>
          </form>

          <div style={{ textAlign: 'center', marginTop: '0.5rem', color: colors.textMuted, fontSize: 14 }}>
            {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button type="button" onClick={() => { setIsRegister(!isRegister); clearError(); }}
              style={{ background: 'none', border: 'none', padding: 0, color: colors.blueDeep, cursor: 'pointer', fontWeight: 600, fontSize: 14, fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}>
              {isRegister ? 'Sign in' : 'Sign up'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', color: colors.ink, fontSize: 14, fontWeight: 600, marginBottom: 6 };

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.75rem 1rem', background: colors.bgInput, border: `1px solid ${colors.borderLight}`, borderRadius: 14,
  color: colors.ink, fontSize: 15, fontFamily: 'inherit', boxSizing: 'border-box',
};
