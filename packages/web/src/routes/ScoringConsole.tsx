import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { collection, doc, query, where } from 'firebase/firestore';
import {
  APPARATUS,
  APPARATUS_NAME,
  type Apparatus,
  type Competition,
  type Entry,
  type Group,
  type ScoreDoc,
  type ScoreInputs,
  type Stage,
  calculateScore,
  isHangingEligible,
  scoreId,
  scoreResult,
} from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useLiveDoc, useLiveQuery } from '../lib/useLive';
import { discard, enqueueScore, overwrite, setQueueRoles, usePendingScores } from '../lib/scoreQueue';
import { declareStage, lockStage, submitJudgeFormat, unlockStage } from '../lib/actions';

const FIELDS: { key: keyof ScoreInputs; label: string; fourOnly?: boolean }[] = [
  { key: 'j1', label: 'J1' },
  { key: 'j2', label: 'J2' },
  { key: 'j3', label: 'J3' },
  { key: 'j4', label: 'J4', fourOnly: true },
  { key: 'superior', label: 'Superior', fourOnly: true },
  { key: 'time', label: 'Time (s)' },
  { key: 'deductions', label: 'Deductions' },
];

interface Editing {
  entry: Entry & { id: string };
  apparatus: Apparatus;
  existing?: ScoreDoc;
}

export function ScoringConsole() {
  const { compId = '', groupId = '' } = useParams();
  const { user, claims, loading: authLoading, signIn } = useAuth();
  const compRef = useMemo(() => doc(db, 'competitions', compId), [compId]);
  const groupRef = useMemo(() => doc(db, 'competitions', compId, 'groups', groupId), [compId, groupId]);
  const entriesQ = useMemo(() => query(collection(db, 'competitions', compId, 'entries'), where('groupId', '==', groupId)), [compId, groupId]);
  const scoresQ = useMemo(() => query(collection(db, 'competitions', compId, 'scores'), where('groupId', '==', groupId)), [compId, groupId]);
  const comp = useLiveDoc<Competition>(compRef);
  const group = useLiveDoc<Group>(groupRef);
  const entries = useLiveQuery<Entry>(entriesQ);
  const scores = useLiveQuery<ScoreDoc>(scoresQ);
  const pending = usePendingScores().filter((p) => p.compId === compId);
  const [editing, setEditing] = useState<Editing | null>(null);
  setQueueRoles(claims);

  if (authLoading) return <p>Loading…</p>;
  if (!user) return <button onClick={signIn}>Sign in to score</button>;
  if (comp.loading || group.loading) return <p>Loading…</p>;
  if (!comp.data || !group.data) return <p>Group not found.</p>;

  const g = group.data;
  const stage: Stage = g.phase === 'comp1_scoring' ? 'comp1' : g.declared.comp3 && !g.declared.comp2 ? 'comp3' : 'comp2';
  const scoreById = new Map(scores.data.map((s) => [s.id, s]));
  const pendingByKey = new Map(pending.map((p) => [`${p.entryId}/${p.stage}/${p.apparatus}`, p]));
  const waiting = pending.filter((p) => p.status === 'waiting').length;
  const problems = pending.filter((p) => p.status !== 'waiting');

  const qualified = (e: { id: string }, app: Apparatus) => {
    if (stage === 'comp1') return true;
    if (stage === 'comp2') return (g.qualifiers.comp2_all_round ?? []).includes(e.id);
    const list = { P: g.qualifiers.comp3_pole, R: g.qualifiers.comp3_rope, H: g.qualifiers.comp3_hanging }[app];
    return (list ?? []).includes(e.id);
  };
  const apps = APPARATUS.filter((a) => !g.apparatus || g.apparatus === a);

  return (
    <section>
      <h1>
        Scoring: {g.label} <small>({stage})</small>
      </h1>
      {(claims.admin === true || comp.data.ownerUid === user.uid) && <OrganiserPanel compId={compId} groupId={groupId} group={g} stage={stage} isAdmin={claims.admin === true} />}
      {!g.formatSubmitted && <p role="alert">The judge format hasn't been submitted for this group yet. Scores will be refused.</p>}
      {g.locked[stage] && <p role="alert">This stage is locked.</p>}
      <p aria-live="polite" style={{ fontWeight: 600 }}>
        {navigator.onLine ? '' : 'Offline. '}
        {waiting > 0 ? `${waiting} score${waiting === 1 ? '' : 's'} waiting to sync` : 'All scores synced'}
      </p>

      {problems.map((p) => (
        <div key={p.key} role="alert" style={{ border: '2px solid #c00', padding: 8, marginBottom: 8 }}>
          <strong>
            {p.athleteName} · {APPARATUS_NAME[p.apparatus]}:
          </strong>{' '}
          {p.message}
          {p.status === 'conflict' && (
            <>
              {' '}
              Their score: {p.current ? scoreResult(p.current).averageScore.toFixed(3) : '–'}. Yours: {calculateScore(p.inputs, g.judgeFormat).averageScore.toFixed(3)}.{' '}
              <button onClick={() => overwrite(p.key)}>Overwrite with mine</button> <button onClick={() => discard(p.key)}>Keep theirs</button>
            </>
          )}
          {p.status === 'error' && <button onClick={() => discard(p.key)}>Dismiss</button>}
        </div>
      ))}

      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left' }}>
            <th>Athlete</th>
            <th>Team</th>
            {apps.map((a) => (
              <th key={a}>{APPARATUS_NAME[a]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.data
            .filter((e) => apps.some((a) => qualified(e, a)))
            .sort((a, b) => a.team.localeCompare(b.team) || a.athleteName.localeCompare(b.athleteName))
            .map((e) => (
              <tr key={e.id} style={{ borderTop: '1px solid #eee' }}>
                <td>{e.athleteName}</td>
                <td>{e.team}</td>
                {apps.map((a) => {
                  if (!qualified(e, a) || (a === 'H' && !isHangingEligible(e, comp.data!.groupConfigs))) return <td key={a}>–</td>;
                  const s = scoreById.get(scoreId(e.id, stage, a));
                  const p = pendingByKey.get(`${e.id}/${stage}/${a}`);
                  return (
                    <td key={a}>
                      <button onClick={() => setEditing({ entry: e, apparatus: a, existing: s })} style={{ minWidth: 80 }}>
                        {p ? `${calculateScore(p.inputs, g.judgeFormat).averageScore.toFixed(3)} ⏳` : s ? scoreResult(s).averageScore.toFixed(3) : 'Score'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
        </tbody>
      </table>

      {editing && (
        <ScoreForm
          key={`${editing.entry.id}/${editing.apparatus}`}
          title={`${editing.entry.athleteName} · ${APPARATUS_NAME[editing.apparatus]}`}
          format={g.judgeFormat}
          initial={editing.existing?.inputs ?? {}}
          onCancel={() => setEditing(null)}
          onSave={(inputs) => {
            enqueueScore({
              compId,
              entryId: editing.entry.id,
              athleteName: editing.entry.athleteName,
              stage,
              apparatus: editing.apparatus,
              inputs,
              baseVersion: editing.existing?.version ?? 0,
            });
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}

function ScoreForm(props: {
  title: string;
  format: Group['judgeFormat'];
  initial: ScoreInputs;
  onSave: (i: ScoreInputs) => void;
  onCancel: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(props.initial).map(([k, v]) => [k, v == null ? '' : String(v)])),
  );
  const fields = FIELDS.filter((f) => !(f.fourOnly && props.format === '3_judge'));
  const inputs: ScoreInputs = Object.fromEntries(fields.map((f) => [f.key, vals[f.key] === '' || vals[f.key] == null ? undefined : Number(vals[f.key])]));
  const preview = calculateScore(inputs, props.format);
  const missing = fields.filter((f) => f.key !== 'deductions' && f.key !== 'time' && inputs[f.key] == null);

  return (
    <div role="dialog" aria-label={props.title} style={{ position: 'fixed', inset: 0, background: '#0006', display: 'grid', placeItems: 'center' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (missing.length === 0) props.onSave(inputs);
        }}
        style={{ background: '#fff', padding: 20, borderRadius: 12, minWidth: 320, display: 'grid', gap: 8 }}
      >
        <h2 style={{ margin: 0 }}>{props.title}</h2>
        <p style={{ margin: 0, color: '#666' }}>{props.format === '3_judge' ? '3 judges' : '4 judges + superior'}</p>
        {fields.map((f) => (
          <label key={f.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            {f.label}
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={vals[f.key] ?? ''}
              onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
              style={{ width: 100, fontSize: 18 }}
            />
          </label>
        ))}
        <p style={{ fontSize: 20, margin: '8px 0' }}>
          Score: <strong>{preview.complete ? preview.averageScore.toFixed(3) : '–'}</strong>
          {preview.timeDeduction > 0 && <small> (time −{preview.timeDeduction.toFixed(2)})</small>}
        </p>
        {missing.length > 0 && <p style={{ color: '#a00', margin: 0 }}>Needed: {missing.map((m) => m.label).join(', ')}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={missing.length > 0}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function OrganiserPanel({ compId, groupId, group, stage, isAdmin }: { compId: string; groupId: string; group: Group; stage: Stage; isAdmin: boolean }) {
  const [fmt, setFmt] = useState(group.judgeFormat);
  const [msg, setMsg] = useState('');
  const run = async (action: () => Promise<unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setMsg('');
    try {
      await action();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div style={{ border: '1px solid #ccc', borderRadius: 8, padding: 10, marginBottom: 12, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <strong>Organiser</strong>
      {!group.formatSubmitted ? (
        <>
          <select value={fmt} onChange={(e) => setFmt(e.target.value as Group['judgeFormat'])}>
            <option value="standard">4 judges + superior</option>
            <option value="3_judge">3 judges</option>
          </select>
          <button onClick={() => run(() => submitJudgeFormat(compId, groupId, fmt))}>Submit format</button>
        </>
      ) : (
        <span>Format: {group.judgeFormat === '3_judge' ? '3 judges' : '4 judges + superior'}</span>
      )}
      {!group.locked[stage] ? (
        <button onClick={() => run(() => lockStage(compId, groupId, stage), stage === 'comp1' ? 'Lock qualification? This picks the qualifiers.' : `Lock ${stage}?`)}>Lock {stage}</button>
      ) : (
        isAdmin && <button onClick={() => run(() => unlockStage(compId, groupId, stage), `Unlock ${stage}? This is recorded in the audit log.`)}>Unlock {stage}</button>
      )}
      {group.phase === 'finals_scoring' && !group.declared.comp2 && <button onClick={() => run(() => declareStage(compId, groupId, 'comp2'))}>Show final results</button>}
      {msg && <span role="alert" style={{ color: '#a00' }}>{msg}</span>}
    </div>
  );
}
