import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { collection, doc, query, where } from 'firebase/firestore';
import { type Apparatus, type Competition, type Entry, ageGroupLabel } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { call } from '../lib/call';
import { useAuth } from '../lib/auth';
import { useLiveDoc, useLiveQuery } from '../lib/useLive';

interface Row {
  entryId?: string;
  athleteName: string;
  agegroup: string;
  gender: string;
  apparatus?: Apparatus;
  withdrawn?: boolean;
}

/** Register a team. Existing athletes are edited in place (permanent ids), never replaced. */
export function Register() {
  const { compId = '' } = useParams();
  const { user } = useAuth();
  const [team, setTeam] = useState('');
  const [newRows, setNewRows] = useState<Row[]>([]);
  const [edits, setEdits] = useState<Record<string, Row>>({});
  const [msg, setMsg] = useState('');
  const compRef = useMemo(() => doc(db, 'competitions', compId), [compId]);
  const comp = useLiveDoc<Competition>(compRef);
  const existingQ = useMemo(() => (team.trim() ? query(collection(db, 'competitions', compId, 'entries'), where('team', '==', team.trim())) : null), [compId, team]);
  const existing = useLiveQuery<Entry>(existingQ);

  if (!user) return <p>Sign in to register.</p>;
  if (comp.loading) return <p>Loading…</p>;
  if (!comp.data) return <p>Competition not found.</p>;
  const c = comp.data;
  const ages = [...new Map(c.groupConfigs.map((g) => [`${ageGroupLabel(g)}|${g.gender}`, { age: ageGroupLabel(g), gender: g.gender, g }])).values()];
  const locked = c.registration.additionsOnly;

  const rowEditor = (r: Row, onChange: (r: Row) => void, disabled = false) => (
    <>
      <input value={r.athleteName} disabled={disabled} onChange={(e) => onChange({ ...r, athleteName: e.target.value })} placeholder="Full name" />
      <select
        value={`${r.agegroup}|${r.gender}`}
        disabled={disabled}
        onChange={(e) => {
          const [agegroup = '', gender = ''] = e.target.value.split('|');
          onChange({ ...r, agegroup, gender });
        }}
      >
        {ages.map((a) => (
          <option key={`${a.age}|${a.gender}`} value={`${a.age}|${a.gender}`}>
            {a.age} {a.gender}
          </option>
        ))}
      </select>
      {c.type === 'invitational' && (
        <select value={r.apparatus ?? 'P'} disabled={disabled} onChange={(e) => onChange({ ...r, apparatus: e.target.value as Apparatus })}>
          <option value="P">Pole</option>
          <option value="R">Rope</option>
          <option value="H">Hanging</option>
        </select>
      )}
    </>
  );

  return (
    <section style={{ display: 'grid', gap: 10, maxWidth: 720 }}>
      <h1>Register for {c.name}</h1>
      {!c.registration.open && <p role="alert">Registration is closed.</p>}
      {locked && <p>Scoring has started. You can add athletes, but registered ones can't be changed.</p>}
      <label>
        Team <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="e.g. Pune Club A" />
      </label>

      {existing.data.length > 0 && (
        <>
          <h2>Already registered</h2>
          {existing.data.map((e) => {
            const r = edits[e.id] ?? { entryId: e.id, athleteName: e.athleteName, agegroup: e.agegroup, gender: e.gender, apparatus: e.apparatus, withdrawn: e.withdrawn };
            return (
              <div key={e.id} style={{ display: 'flex', gap: 6, opacity: r.withdrawn ? 0.5 : 1 }}>
                {rowEditor(r, (n) => setEdits({ ...edits, [e.id]: n }), locked)}
                {!locked && (
                  <label>
                    <input type="checkbox" checked={!!r.withdrawn} onChange={(ev) => setEdits({ ...edits, [e.id]: { ...r, withdrawn: ev.target.checked } })} /> Withdrawn
                  </label>
                )}
              </div>
            );
          })}
        </>
      )}

      <h2>Add athletes</h2>
      {newRows.map((r, i) => (
        <div key={i} style={{ display: 'flex', gap: 6 }}>
          {rowEditor(r, (n) => setNewRows(newRows.map((x, j) => (j === i ? n : x))))}
          <button type="button" onClick={() => setNewRows(newRows.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => setNewRows([...newRows, { athleteName: '', agegroup: ages[0]?.age ?? '', gender: ages[0]?.gender ?? '' }])}>Add athlete</button>

      <button
        disabled={!team.trim() || (!newRows.length && !Object.keys(edits).length)}
        onClick={async () => {
          setMsg('');
          try {
            const rows = [...Object.values(edits), ...newRows.filter((r) => r.athleteName.trim())];
            const res = await call<unknown, { results: { action: string }[] }>('registerTeam', { compId, team: team.trim(), rows });
            setMsg(`Saved: ${res.results.filter((r) => r.action === 'created').length} added, ${res.results.filter((r) => r.action === 'updated').length} updated.`);
            setNewRows([]);
            setEdits({});
          } catch (e) {
            setMsg((e as Error).message);
          }
        }}
      >
        Save registration
      </button>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
