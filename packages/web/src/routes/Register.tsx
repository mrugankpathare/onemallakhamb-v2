import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { collection, doc, query, where } from 'firebase/firestore';
import { type Apparatus, type Competition, type Entry, ageGroupLabel } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { registerTeam } from '../lib/actions';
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

  if (!user) return <p className="empty">Sign in to register a team.</p>;
  if (comp.loading) return <p className="lede">Loading…</p>;
  if (!comp.data) return <p className="empty">This competition isn't open for registration.</p>;
  const c = comp.data;
  const ages = [...new Map(c.groupConfigs.map((g) => [`${ageGroupLabel(g)}|${g.gender}`, { age: ageGroupLabel(g), gender: g.gender }])).values()];
  const locked = c.registration.additionsOnly;
  const inv = c.type === 'invitational';

  const rowEditor = (r: Row, onChange: (r: Row) => void, disabled = false) => (
    <>
      <input value={r.athleteName} disabled={disabled} onChange={(e) => onChange({ ...r, athleteName: e.target.value })} placeholder="Athlete's full name" aria-label="Athlete's full name" />
      <select
        value={`${r.agegroup}|${r.gender}`}
        disabled={disabled}
        aria-label="Age group"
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
      {inv && (
        <select value={r.apparatus ?? 'P'} disabled={disabled} aria-label="Apparatus" onChange={(e) => onChange({ ...r, apparatus: e.target.value as Apparatus })}>
          <option value="P">Pole</option>
          <option value="R">Rope</option>
          <option value="H">Hanging</option>
        </select>
      )}
    </>
  );

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div>
        <h1>Register a team</h1>
        <p className="lede">{c.name}</p>
      </div>
      {!c.registration.open && <p className="notice notice-error">Registration is closed.</p>}
      {locked && <p className="notice">Scoring has started. You can add athletes, but registered ones can't be changed.</p>}

      <label className="field">
        <span>Team name</span>
        <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Pune Club A" />
        <small>Use the same name every time so your athletes stay together. Add A, B or C for extra teams from one club.</small>
      </label>

      {existing.data.length > 0 && (
        <fieldset className="stack">
          <legend>Already registered</legend>
          {existing.data.map((e) => {
            const r = edits[e.id] ?? { entryId: e.id, athleteName: e.athleteName, agegroup: e.agegroup, gender: e.gender, apparatus: e.apparatus, withdrawn: e.withdrawn };
            return (
              <div key={e.id} className={`row-editor${inv ? ' inv' : ''}`} style={{ opacity: r.withdrawn ? 0.55 : 1 }}>
                {rowEditor(r, (n) => setEdits({ ...edits, [e.id]: n }), locked)}
                {!locked ? (
                  <label className="check">
                    <input type="checkbox" checked={!!r.withdrawn} onChange={(ev) => setEdits({ ...edits, [e.id]: { ...r, withdrawn: ev.target.checked } })} /> Withdrawn
                  </label>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </fieldset>
      )}

      <fieldset className="stack">
        <legend>Add athletes</legend>
        {newRows.map((r, i) => (
          <div key={i} className={`row-editor${inv ? ' inv' : ''}`}>
            {rowEditor(r, (n) => setNewRows(newRows.map((x, j) => (j === i ? n : x))))}
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setNewRows(newRows.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-quiet" onClick={() => setNewRows([...newRows, { athleteName: '', agegroup: ages[0]?.age ?? '', gender: ages[0]?.gender ?? '' }])}>
            Add athlete
          </button>
        </div>
      </fieldset>

      <div>
        <button
          className="btn"
          disabled={!team.trim() || (!newRows.some((r) => r.athleteName.trim()) && !Object.keys(edits).length)}
          onClick={async () => {
            setMsg('');
            try {
              const rows = [...Object.values(edits), ...newRows.filter((r) => r.athleteName.trim())];
              const results = await registerTeam(compId, team.trim(), rows);
              const added = results.filter((r) => r.action === 'created').length;
              const updated = results.filter((r) => r.action === 'updated').length;
              setMsg(`Saved. ${added} added, ${updated} updated.`);
              setNewRows([]);
              setEdits({});
            } catch (e) {
              setMsg((e as Error).message);
            }
          }}
        >
          Save registration
        </button>
      </div>
      {msg && <p className={msg.startsWith('Saved') ? 'notice notice-ok' : 'notice notice-error'} role="status">{msg}</p>}
    </div>
  );
}
