import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GroupConfig } from '@onemallakhamb/scoring';
import { createCompetition } from '../lib/actions';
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

  if (!user) return <p className="empty">Sign in to create a competition.</p>;
  if (!claims.admin && !claims.state_admin && !claims.organizer) return <p className="empty">Ask an admin to give you organiser access, then reload this page.</p>;

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const setG = (i: number, patch: Partial<GroupConfig>) => setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          const compId = await createCompetition({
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
      className="stack"
      style={{ maxWidth: 760 }}
    >
      <div>
        <h1>New competition</h1>
        <p className="lede">It stays private until you publish it.</p>
      </div>

      <fieldset className="stack">
        <legend>Details</legend>
        <label className="field">
          <span>Competition name</span>
          <input required value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Pune District Mallakhamb Championship 2027" />
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Organiser</span>
            <input value={f.organizer} onChange={(e) => set('organizer', e.target.value)} />
          </label>
          <label className="field">
            <span>Venue</span>
            <input value={f.venue} onChange={(e) => set('venue', e.target.value)} />
          </label>
          <label className="field">
            <span>First day</span>
            <input type="date" required value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
          </label>
          <label className="field">
            <span>Last day</span>
            <input type="date" value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} />
          </label>
          <label className="field">
            <span>Level</span>
            <select value={f.level} onChange={(e) => set('level', e.target.value as typeof f.level)}>
              <option value="district">District</option>
              <option value="state">State</option>
              <option value="national">National</option>
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset className="stack">
        <legend>Format</legend>
        <div className="btn-row">
          <label className="check">
            <input type="radio" checked={f.type === 'federation'} onChange={() => set('type', 'federation')} /> Federation (all-round)
          </label>
          <label className="check">
            <input type="radio" checked={f.type === 'invitational'} onChange={() => set('type', 'invitational')} /> Invitational (by apparatus)
          </label>
        </div>
        {f.type === 'federation' ? (
          <div className="btn-row">
            <label className="check">
              <input type="checkbox" checked={f.runComp2} onChange={(e) => set('runComp2', e.target.checked)} /> All-round final
            </label>
            <label className="check">
              <input type="checkbox" checked={f.runComp3} onChange={(e) => set('runComp3', e.target.checked)} /> Apparatus finals
            </label>
          </div>
        ) : (
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <label className="check">
              <input type="checkbox" checked={f.runComp2} onChange={(e) => set('runComp2', e.target.checked)} /> Best Player championship
            </label>
            {f.runComp2 && (
              <label className="field" style={{ width: 200 }}>
                <span>Qualifiers per apparatus</span>
                <input type="number" min={1} value={f.bestPlayerCount} onChange={(e) => set('bestPlayerCount', +e.target.value)} />
              </label>
            )}
          </div>
        )}
        <div className="form-grid">
          <label className="field">
            <span>Most athletes per team</span>
            <input type="number" min={1} value={f.teamSize} onChange={(e) => set('teamSize', +e.target.value)} />
          </label>
          <label className="field">
            <span>Scores that count for a team</span>
            <input type="number" min={1} value={f.teamCount} onChange={(e) => set('teamCount', +e.target.value)} />
            <small>The team's best totals are added together.</small>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={f.overallChampionship} onChange={(e) => set('overallChampionship', e.target.checked)} /> Overall championship: each club's boys and girls of all age groups combined
        </label>
      </fieldset>

      <fieldset className="stack">
        <legend>Age groups</legend>
        {groups.map((g, i) => (
          <div key={i} className="agegroup-row">
            <div className="line">
              <select value={g.prefix} onChange={(e) => setG(i, { prefix: e.target.value })} aria-label="Age rule">
                <option value="U">Under</option>
                <option value="A">Above</option>
                <option value="OPEN">Open</option>
              </select>
              {g.prefix !== 'OPEN' && <input type="number" value={g.limit ?? ''} onChange={(e) => setG(i, { limit: +e.target.value })} style={{ width: 72 }} aria-label="Age" />}
              <select value={g.gender} onChange={(e) => setG(i, { gender: e.target.value })} aria-label="Gender">
                <option>Boys</option>
                <option>Girls</option>
              </select>
              <input placeholder="Extra label, optional" value={g.custom ?? ''} onChange={(e) => setG(i, { custom: e.target.value })} style={{ width: 170 }} aria-label="Extra label" />
              <button type="button" className="btn btn-quiet btn-small" onClick={() => setGroups(groups.filter((_, j) => j !== i))} disabled={groups.length === 1}>
                Remove
              </button>
            </div>
            <div className="line">
              <label className="check"><input type="checkbox" checked={!!g.p} onChange={(e) => setG(i, { p: e.target.checked })} />Pole</label>
              <label className="check"><input type="checkbox" checked={!!g.r} onChange={(e) => setG(i, { r: e.target.checked })} />Rope</label>
              <label className="check"><input type="checkbox" checked={!!g.h} onChange={(e) => setG(i, { h: e.target.checked })} />Hanging</label>
              {f.type === 'federation' && (
                <>
                  <label className="check">All-round finalists <input type="number" value={g.comp2_qualifiers} onChange={(e) => setG(i, { comp2_qualifiers: +e.target.value })} style={{ width: 68 }} /></label>
                  <label className="check">Apparatus finalists <input type="number" value={g.comp3_qualifiers} onChange={(e) => setG(i, { comp3_qualifiers: +e.target.value })} style={{ width: 68 }} /></label>
                </>
              )}
            </div>
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-quiet" onClick={() => setGroups([...groups, emptyGroup()])}>
            Add age group
          </button>
        </div>
      </fieldset>

      {error && <p className="notice notice-error">{error}</p>}
      <div>
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Creating…' : 'Create competition'}
        </button>
      </div>
    </form>
  );
}
