import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
import { declareStage, lockStage, setScorers, submitJudgeFormat, unlockStage } from '../lib/actions';
import { GroupStatus } from '../lib/groupStatus';

const STAGE_NAME: Record<Stage, string> = { comp1: 'Qualification', comp2: 'All-round final', comp3: 'Apparatus finals' };

const FIELDS: { key: keyof ScoreInputs; label: string; fourOnly?: boolean; optional?: boolean; max: number }[] = [
  { key: 'j1', label: 'Judge 1', max: 10 },
  { key: 'j2', label: 'Judge 2', max: 10 },
  { key: 'j3', label: 'Judge 3', max: 10 },
  { key: 'j4', label: 'Judge 4', fourOnly: true, max: 10 },
  { key: 'superior', label: 'Superior judge', fourOnly: true, max: 10 },
  { key: 'time', label: 'Time (seconds)', optional: true, max: 600 },
  { key: 'deductions', label: 'Other deductions', optional: true, max: 10 },
];

interface Editing {
  entry: Entry & { id: string };
  apparatus: Apparatus;
  existing?: ScoreDoc;
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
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
  const online = useOnline();
  setQueueRoles(claims);

  if (authLoading) return <p className="lede">Loading…</p>;
  if (!user)
    return (
      <div className="empty">
        <p style={{ marginBottom: 12 }}>Sign in to score this group.</p>
        <button className="btn" onClick={signIn}>
          Sign in with Google
        </button>
      </div>
    );
  if (comp.loading || group.loading) return <p className="lede">Loading…</p>;
  if (!comp.data || !group.data) return <p className="empty">This group doesn't exist.</p>;

  const g = group.data;
  const isOrganiser = claims.admin === true || comp.data.ownerUid === user.uid;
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
  const sample = entries.data[0] ?? { agegroup: g.agegroup, gender: g.gender };
  const apps = g.apparatus ? [g.apparatus] : APPARATUS.filter((a) => a !== 'H' || isHangingEligible(sample, comp.data!.groupConfigs));
  const rows = entries.data
    .filter((e) => !e.withdrawn && apps.some((a) => qualified(e, a)))
    .sort((a, b) => a.team.localeCompare(b.team) || a.athleteName.localeCompare(b.athleteName));

  return (
    <>
      <p style={{ marginBottom: 8 }}>
        <Link to={`/c/${compId}`}>{comp.data.name}</Link>
      </p>
      <div className="page-head">
        <div>
          <h1>{g.label}</h1>
          <p className="lede">
            Scoring the {STAGE_NAME[stage].toLowerCase()}, {g.judgeFormat === '3_judge' ? '3 judges' : '4 judges and a superior judge'}
          </p>
        </div>
        <GroupStatus group={g} />
      </div>

      {isOrganiser && <OrganiserPanel compId={compId} groupId={groupId} group={g} stage={stage} isAdmin={claims.admin === true} />}
      <div className="stack" style={{ marginBottom: 16 }}>
        {!g.formatSubmitted && <p className="notice">Scoring opens once the organiser sets the judge format for this group.</p>}
        {g.locked[stage] && <p className="notice">This stage is locked. Scores can't be changed.</p>}
        {problems.map((p) => (
          <div key={p.key} className="notice notice-error" role="alert">
            <p>
              <b>
                {p.athleteName}, {APPARATUS_NAME[p.apparatus]}:
              </b>{' '}
              {p.message}
            </p>
            {p.status === 'conflict' && (
              <>
                <p style={{ margin: '6px 0 10px' }}>
                  Their score <span className="num">{p.current ? scoreResult(p.current).averageScore.toFixed(3) : '–'}</span>, yours{' '}
                  <span className="num">{calculateScore(p.inputs, g.judgeFormat).averageScore.toFixed(3)}</span>.
                </p>
                <div className="btn-row">
                  <button className="btn btn-small btn-danger" onClick={() => overwrite(p.key)}>
                    Overwrite with mine
                  </button>
                  <button className="btn btn-small btn-quiet" onClick={() => discard(p.key)}>
                    Keep theirs
                  </button>
                </div>
              </>
            )}
            {p.status === 'error' && (
              <button className="btn btn-small btn-quiet" style={{ marginTop: 8 }} onClick={() => discard(p.key)}>
                Dismiss
              </button>
            )}
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="empty">{stage === 'comp1' ? 'No athletes registered in this group yet.' : 'No qualifiers in this final.'}</p>
      ) : (
        <div className="score-list">
          {rows.map((e) => (
            <div className="score-row" key={e.id}>
              <div className="athlete">
                <b>{e.athleteName}</b>
                <small>{e.team}</small>
              </div>
              <div className="score-chips">
                {apps.map((a) => {
                  if (!qualified(e, a)) return null;
                  const s = scoreById.get(scoreId(e.id, stage, a));
                  const p = pendingByKey.get(`${e.id}/${stage}/${a}`);
                  const cls = p ? 'chip pending' : s ? 'chip' : 'chip todo';
                  const value = p ? calculateScore(p.inputs, g.judgeFormat).averageScore.toFixed(3) : s ? scoreResult(s).averageScore.toFixed(3) : 'Score';
                  return (
                    <button
                      key={a}
                      className={cls}
                      disabled={!g.formatSubmitted || !!g.locked[stage]}
                      onClick={() => setEditing({ entry: e, apparatus: a, existing: s })}
                      aria-label={`${APPARATUS_NAME[a]} for ${e.athleteName}: ${p ? `${value}, waiting to sync` : s ? value : 'not scored'}`}
                    >
                      <small>{APPARATUS_NAME[a]}</small>
                      <span className={s || p ? 'num' : ''}>{value}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className={`syncbar${!online ? ' offline' : waiting ? ' waiting' : ''}`} role="status">
        {!online ? `Offline. ${waiting} score${waiting === 1 ? '' : 's'} saved on this device` : waiting ? `${waiting} score${waiting === 1 ? '' : 's'} waiting to sync` : 'All scores synced'}
      </div>

      {editing && (
        <ScoreForm
          key={`${editing.entry.id}/${editing.apparatus}`}
          athlete={editing.entry.athleteName}
          team={editing.entry.team}
          apparatus={APPARATUS_NAME[editing.apparatus]}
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
    </>
  );
}

function ScoreForm(props: {
  athlete: string;
  team: string;
  apparatus: string;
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
  const missing = fields.filter((f) => !f.optional && inputs[f.key] == null);
  const outOfRange = fields.filter((f) => inputs[f.key] != null && (inputs[f.key]! < 0 || inputs[f.key]! > f.max));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && props.onCancel()}>
      <form
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`${props.apparatus} score for ${props.athlete}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (missing.length === 0 && outOfRange.length === 0) props.onSave(inputs);
        }}
      >
        <div>
          <h2>{props.athlete}</h2>
          <p className="lede" style={{ marginTop: 2 }}>
            {props.team}, {props.apparatus}
          </p>
        </div>
        <div className="sheet-total" aria-live="polite">
          <span>{preview.timeDeduction > 0 ? `Score (time −${preview.timeDeduction.toFixed(2)})` : 'Score'}</span>
          <span className="num">{preview.complete ? preview.averageScore.toFixed(3) : '–'}</span>
        </div>
        <div className="marks">
          {fields.map((f, i) => (
            <label key={f.key} className="field">
              <span>{f.label}</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                max={f.max}
                autoFocus={i === 0}
                value={vals[f.key] ?? ''}
                onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
                aria-invalid={outOfRange.includes(f)}
              />
            </label>
          ))}
        </div>
        {outOfRange.length > 0 && <p className="notice notice-error">Marks must be between 0 and 10, and time under 600 seconds.</p>}
        <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-quiet" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={missing.length > 0 || outOfRange.length > 0}>
            {missing.length > 0 ? `Enter ${missing[0]!.label.toLowerCase()}` : 'Save score'}
          </button>
        </div>
      </form>
    </div>
  );
}

function OrganiserPanel({ compId, groupId, group, stage, isAdmin }: { compId: string; groupId: string; group: Group; stage: Stage; isAdmin: boolean }) {
  const [fmt, setFmt] = useState(group.judgeFormat);
  const [emails, setEmails] = useState('');
  const [msg, setMsg] = useState('');
  const run = async (action: () => Promise<unknown>, confirmText?: string, done?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setMsg('');
    try {
      await action();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const stageName = STAGE_NAME[stage].toLowerCase();
  return (
    <div className="organiser">
      {!group.formatSubmitted ? (
        <>
          <select value={fmt} onChange={(e) => setFmt(e.target.value as Group['judgeFormat'])} aria-label="Judge format">
            <option value="standard">4 judges and a superior judge</option>
            <option value="3_judge">3 judges</option>
          </select>
          <button className="btn btn-small" onClick={() => run(() => submitJudgeFormat(compId, groupId, fmt), 'Start scoring with this format? Registered athletes can no longer be edited after this.')}>
            Start scoring
          </button>
        </>
      ) : !group.locked[stage] ? (
        <button
          className="btn btn-small"
          onClick={() => run(() => lockStage(compId, groupId, stage), stage === 'comp1' ? 'Lock qualification? This picks the finalists.' : `Lock the ${stageName}?`)}
        >
          Lock {stageName}
        </button>
      ) : (
        isAdmin && (
          <button className="btn btn-small btn-quiet" onClick={() => run(() => unlockStage(compId, groupId, stage), `Unlock the ${stageName}? This is recorded in the audit log.`)}>
            Unlock {stageName}
          </button>
        )
      )}
      {group.phase === 'finals_scoring' && !group.declared.comp2 && (
        <button className="btn btn-small btn-quiet" onClick={() => run(() => declareStage(compId, groupId, 'comp2'))}>
          Show final standings
        </button>
      )}
      <span style={{ display: 'flex', gap: 8, flex: '1 1 260px' }}>
        <input placeholder="Scorer emails, separated by commas" value={emails} onChange={(e) => setEmails(e.target.value)} aria-label="Scorer emails" />
        <button
          className="btn btn-small btn-quiet"
          disabled={!emails.trim()}
          onClick={() => run(() => setScorers(compId, groupId, emails.split(',')), undefined, 'Scorers assigned.')}
        >
          Assign
        </button>
      </span>
      {msg && (
        <p className={msg === 'Scorers assigned.' ? 'notice notice-ok' : 'notice notice-error'} style={{ flexBasis: '100%' }}>
          {msg}
        </p>
      )}
    </div>
  );
}
