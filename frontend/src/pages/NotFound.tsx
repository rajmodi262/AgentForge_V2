/** Phantom Hunter — page not found: a wrong link says so instead of silently showing the Overview. */
import { useLocation, useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';
import { PhantomNav, card, H, Icon, pill } from '../components/phantomUi';
import { colors } from '../styles/tokens';

export default function NotFound() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  return (
    <DashboardLayout>
      <PhantomNav />
      <div style={{ ...card, maxWidth: 560 }}>
        <H>No page at this address</H>
        <div style={{ color: colors.textMuted, fontSize: 13.5, lineHeight: 1.55 }}>Nothing lives at <code>{pathname}</code>. The link may be mistyped or out of date.</div>
        <button onClick={() => nav('/phantom')} style={{ ...pill('primary'), marginTop: 14 }}><Icon name="back" size={15} />Go to the Overview</button>
      </div>
    </DashboardLayout>
  );
}
