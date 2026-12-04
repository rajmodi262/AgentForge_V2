/**
 * Phantom Hunter — Dashboard Layout
 *
 * A floating white rail on the left (icon + label for every view, sign out at the bottom)
 * and the page on a soft sky-to-lavender background.
 */

import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { DEMO } from '../services/phantom';
import { colors, gradients, shadow, radii } from '../styles/tokens';
import { Icon, VIEWS, display } from './phantomUi';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // A project page (/phantom/<id>) belongs to Overview; every other view matches its own path.
  // a project dossier is not one of the views: no rail item lights up there (it used to light Overview)
  const activePath = VIEWS.some((v) => v.path === pathname) ? pathname : /^\/phantom\/[^/]+$/.test(pathname) ? '' : '/phantom';

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: gradients.background, color: colors.ink, position: 'relative', overflowX: 'hidden' }}>
      {/* two slow, soft glows in the palette's blue and peach: the page feels lit, not flat */}
      <div aria-hidden="true" className="ph-glow" style={{ width: 520, height: 520, left: '18%', top: -180, background: 'rgba(141,185,240,0.55)' }} />
      <div aria-hidden="true" className="ph-glow" style={{ width: 460, height: 460, right: -120, top: 120, background: 'rgba(245,182,158,0.45)', animationDelay: '-9s' }} />
      <aside aria-label="Main navigation" style={{ position: 'sticky', zIndex: 2, top: 0, height: '100vh', padding: 14, flexShrink: 0 }}>
        <div style={{ height: '100%', width: 84, background: colors.white, borderRadius: 28, boxShadow: shadow, border: `1px solid ${colors.border}`,
          display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '14px 0', gap: 4 }}>
          <button onClick={() => navigate('/phantom')} title="Phantom Hunter: home" aria-label="Phantom Hunter home"
            style={{ width: 44, height: 44, borderRadius: 14, background: colors.ink, color: colors.white, fontFamily: display, fontWeight: 700, fontSize: 17, marginBottom: 10 }}>
            PH
          </button>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, overflowY: 'auto', width: '100%', alignItems: 'center' }}>
            {VIEWS.map((v) => {
              const on = v.path === activePath;
              return (
                <Link key={v.path} to={v.path} title={v.hint} aria-current={on ? 'page' : undefined}
                  style={{ textDecoration: 'none', width: 70, padding: '8px 0 6px', borderRadius: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
                    background: on ? colors.blue : 'transparent', color: on ? colors.ink : colors.textMuted, fontSize: 10.5, fontWeight: on ? 700 : 500, transition: 'background .15s' }}>
                  <Icon name={v.icon} size={20} />
                  {v.label}
                </Link>
              );
            })}
          </nav>

          <div role="img" title={`Signed in as ${user?.email || ''}`} aria-label={`Signed in as ${user?.email || ''}`}
            style={{ width: 36, height: 36, borderRadius: radii.full, background: colors.peach, color: colors.ink, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 14, marginTop: 6 }}>
            {(user?.email || '?')[0].toUpperCase()}
          </div>
          {!DEMO && (
            <button onClick={() => { logout(); navigate('/login', { state: { reason: 'signedout' } }); }} title="Sign out"
              style={{ width: 70, padding: '6px 0', borderRadius: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, color: colors.textMuted, fontSize: 10.5 }}>
              <Icon name="out" size={18} />
              Sign out
            </button>
          )}
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, padding: '18px 28px 48px 14px', position: 'relative', zIndex: 1 }}>
        <div className="ph-page" style={{ maxWidth: 1280, margin: '0 auto' }}>
          {DEMO && (
            <div role="note" style={{ marginBottom: 14, padding: '8px 16px', borderRadius: radii.pill, background: colors.peachTint, fontSize: 13, color: colors.ink }}>
              Read-only demo with a fixed data snapshot. Hunts, questions and edits need the full app: <a href="https://github.com/rajmodi262/phantom-hunter">source and setup</a>.
            </div>
          )}
          {children}
          <footer style={{ marginTop: 32, fontSize: 12.5, color: colors.textMuted }}>
            Built by <a href="https://github.com/rajmodi262/phantom-hunter" target="_blank" rel="noreferrer">Raj Modi</a>
          </footer>
        </div>
      </main>
    </div>
  );
}
