import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GroupConfig } from '@onemallakhamb/scoring';
import { call } from '../lib/call';
import { useAuth } from '../lib/auth';

const emptyGroup = (): GroupConfig => ({ prefix: 'U', limit: 14, gender: 'Boys', custom: '', p: true, r: true, h: false, comp2_qualifiers: 18, comp3_qualifiers: 8 });

export function Setup() {
  const { user, claims } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({
    name: '',
    organizer: '',
    venue: '',
    startDate: '',
    endDate: '',
    type: 'federation' as 'federation' | 'invitational',
    level: 'district' as 'district' | 'state' | 'national',
    runComp2: true,
    runComp3: true,
    teamCount: 5,
    teamSize: 6,
    overallChampionship: false,
    bestPlayerCount: 1,
  });
  const [groups, setGroups] = useState<GroupConfig[]>([emptyGroup()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!user) return <p>Sign in to create a competition.</p>;
  if (!claims.admin && !claims.state_admin && !claims.organizer) return <p>Ask an admin to give you organiser access.</p>;

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const setG = (i: number, patch: Partial<GroupConfig>) => setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          const { compId } = await call<unknown, { compId: string }>('createCompetition', {
            name: f.name,
            organizer: f.organizer,
            venue: f.venue,
            startDate: f.startDate,
            endDate: f.endDate || f.startDate,
            timeZone: 'Asia/Kolkata',
            type: f.type,
            level: f.level,
            settings: { runComp2: f.runComp2, runComp3: f.runComp3, teamCount: f.teamCount, teamSize: f.teamSize, overallChampionship: f.overallChampionship, bestPlayerCount: f.bestPlayerCount },
            groupConfigs: groups.map((g) => ({ ...g, limit: g.prefix === 'OPEN' ? undefined : g.limit })),
          });
          nav(`/c/${compId}`);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
      style={{ display: 'grid', gap: 10, maxWidth: 640 }}
    >
      <h1>New competition</h1>
      <label>Name <input required value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
      <label>Organiser <input value={f.organizer} onChange={(e) => set('organizer', e.target.value)} /></label>
      <label>Venue <input value={f.venue} onChange={(e) => set('venue', e.target.value)} /></label>
      <label>Start <input type="date" required value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></label>
      <label>End <input type="date" value={f.endDate} onChange={(e) => set('endDate', e.target.value)} /></label>
      <label>
        Level{' '}
        <select value={f.level} onChange={(e) => set('level', e.target.value as typeof f.level)}>
          <option value="district">District</option>
          <option value="state">State</option>
          <option value="national">National</option>
        </select>
      </label>
      <fieldset>
        <legend>Format</legend>
        <label><input type="radio" checked={f.type === 'federation'} onChange={() => set('type', 'federation')} /> Federation</label>{' '}
        <label><input type="radio" checked={f.type === 'invitational'} onChange={() => set('type', 'invitational')} /> Invitational</label>
        {f.type === 'federation' ? (
          <div>
            <label><input type="checkbox" checked={f.runComp2} onChange={(e) => set('runComp2', e.target.checked)} /> All-round final</label>{' '}
            <label><input type="checkbox" checked={f.runComp3} onChange={(e) => set('runComp3', e.target.checked)} /> Apparatus finals</label>
          </div>
        ) : (
          <div>
            <label><input type="checkbox" checked={f.runComp2} onChange={(e) => set('runComp2', e.target.checked)} /> Best Player championship</label>{' '}
            {f.runComp2 && <label>qualifiers per apparatus <input type="number" min={1} value={f.bestPlayerCount} onChange={(e) => set('bestPlayerCount', +e.target.value)} style={{ width: 60 }} /></label>}
          </div>
        )}
      </fieldset>
      <label>Max athletes per team <input type="number" min={1} value={f.teamSize} onChange={(e) => set('teamSize', +e.target.value)} style={{ width: 60 }} /></label>
      <label>Best scores that count for a team <input type="number" min={1} value={f.teamCount} onChange={(e) => set('teamCount', +e.target.value)} style={{ width: 60 }} /></label>
      <label><input type="checkbox" checked={f.overallChampionship} onChange={(e) => set('overallChampionship', e.target.checked)} /> Overall championship (boys and girls of all age groups, per club)</label>

      <fieldset>
        <legend>Age groups</legend>
        {groups.map((g, i) => (
          <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <select value={g.prefix} onChange={(e) => setG(i, { prefix: e.target.value })}>
              <option value="U">Under</option>
              <option value="A">Above</option>
              <option value="OPEN">Open</option>
            </select>
            {g.prefix !== 'OPEN' && <input type="number" value={g.limit ?? ''} onChange={(e) => setG(i, { limit: +e.target.value })} style={{ width: 56 }} aria-label="Age" />}
            <select value={g.gender} onChange={(e) => setG(i, { gender: e.target.value })}>
              <option>Boys</option>
              <option>Girls</option>
            </select>
            <input placeholder="Label (optional)" value={g.custom ?? ''} onChange={(e) => setG(i, { custom: e.target.value })} style={{ width: 110 }} />
            <label><input type="checkbox" checked={!!g.p} onChange={(e) => setG(i, { p: e.target.checked })} />Pole</label>
            <label><input type="checkbox" checked={!!g.r} onChange={(e) => setG(i, { r: e.target.checked })} />Rope</label>
            <label><input type="checkbox" checked={!!g.h} onChange={(e) => setG(i, { h: e.target.checked })} />Hanging</label>
            {f.type === 'federation' && (
              <>
                <label>Final <input type="number" value={g.comp2_qualifiers} onChange={(e) => setG(i, { comp2_qualifiers: +e.target.value })} style={{ width: 48 }} /></label>
                <label>App. finals <input type="number" value={g.comp3_qualifiers} onChange={(e) => setG(i, { comp3_qualifiers: +e.target.value })} style={{ width: 48 }} /></label>
              </>
            )}
            <button type="button" onClick={() => setGroups(groups.filter((_, j) => j !== i))} disabled={groups.length === 1}>Remove</button>
          </div>
        ))}
        <button type="button" onClick={() => setGroups([...groups, emptyGroup()])}>Add age group</button>
      </fieldset>

      {error && <p role="alert" style={{ color: '#a00' }}>{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create competition'}</button>
    </form>
  );
}
