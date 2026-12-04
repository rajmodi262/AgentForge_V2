/** "Was this useful?" — one click, plus an optional note on what was wrong. Stored for the team to read. */
import { useState } from 'react';
import { colors } from '../styles/tokens';
import { pill } from './phantomUi';
import { phantom, DEMO } from '../services/phantom';

const btn: React.CSSProperties = { ...pill('ghost'), padding: '4px 14px', fontSize: 12.5 };

export default function Feedback({ kind, subject }: { kind: 'answer' | 'project'; subject: string }) {
  const [state, setState] = useState<'ask' | 'why' | 'done'>('ask');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  if (DEMO) return null;

  const send = async (useful: boolean) => {
    try { await phantom.feedback(kind, subject, useful, note.trim()); setState('done'); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 12, fontSize: 13, color: colors.textMuted }}>
      {state === 'done' ? <span role="status">Thank you, saved.</span> : state === 'ask' ? (
        <>
          {kind === 'answer' ? 'Was this answer useful?' : 'Does this look right to you?'}
          <span style={{ fontWeight: 400 }}> (saved for the team that tunes the rules; nothing changes on screen)</span>
          <button style={btn} onClick={() => send(true)}>Yes</button>
          <button style={btn} onClick={() => setState('why')}>No</button>
        </>
      ) : (
        <>
          <input autoFocus aria-label="What was wrong?" placeholder="What was wrong? (optional)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send(false)}
            style={{ flex: 1, minWidth: 200, padding: '6px 12px', background: colors.white, color: colors.ink, border: `1px solid ${colors.borderLight}`, borderRadius: 999, fontSize: 13, fontFamily: 'inherit' }} />
          <button style={{ ...btn, ...pill('primary'), padding: '4px 14px', fontSize: 12.5 }} onClick={() => send(false)}>Send</button>
        </>
      )}
      {err && <span role="alert" style={{ color: colors.error }}>{err}</span>}
    </div>
  );
}
