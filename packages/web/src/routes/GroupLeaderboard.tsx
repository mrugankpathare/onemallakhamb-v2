import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { collection, doc, query, where } from 'firebase/firestore';
import {
  APPARATUS,
  APPARATUS_NAME,
  type Apparatus,
  type Competition,
  type Entry,
  type EntryLike,
  type Group,
  type ScoreDoc,
  type Stage,
  isHangingEligible,
  medalFor,
  rankEntries,
  scoreResult,
  stageTieBreaker,
  stageTotal,
  teamStandings,
} from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useLiveDoc, useLiveQuery } from '../lib/useLive';
import { GroupStatus } from '../lib/groupStatus';

const STAGE_NAME: Record<Stage, string> = { comp1: 'Qualification', comp2: 'All-round final', comp3: 'Apparatus finals' };

/** Join entries with their score docs into the shape the scoring module expects. */
function toEntryLike(entries: (Entry & { id: string })[], scores: ScoreDoc[]): EntryLike[] {
  const byEntry = new Map<string, EntryLike>();
  for (const e of entries) {
    if (!e.withdrawn) byEntry.set(e.id, { id: e.id, team: e.team, agegroup: e.agegroup, gender: e.gender, scores: {} });
  }
  for (const s of scores) {
    const e = byEntry.get(s.entryId);
    if (!e) continue;
    e.scores![s.stage] ??= {};
    e.scores![s.stage]![s.apparatus] = scoreResult(s);
  }
  return [...byEntry.values()];
}

function Rank({ rank }: { rank: number }) {
  const m = medalFor(rank);
  return (
    <span className={`rank${m ? ` rank-${m}` : ''}`} aria-label={m ? `${rank}, ${m} medal` : String(rank)}>
      {rank}
    </span>
  );
}

export function GroupLeaderboard() {
  const { compId = '', groupId = '' } = useParams();
  const compRef = useMemo(() => doc(db, 'competitions', compId), [compId]);
  const groupRef = useMemo(() => doc(db, 'competitions', compId, 'groups', groupId), [compId, groupId]);
  const entriesQ = useMemo(() => query(collection(db, 'competitions', compId, 'entries'), where('groupId', '==', groupId)), [compId, groupId]);
  const scoresQ = useMemo(() => query(collection(db, 'competitions', compId, 'scores'), where('groupId', '==', groupId)), [compId, groupId]);

  const comp = useLiveDoc<Competition>(compRef);
  const group = useLiveDoc<Group>(groupRef);
  const entries = useLiveQuery<Entry>(entriesQ);
  const scores = useLiveQuery<ScoreDoc>(scoresQ);

  if (comp.loading || group.loading) return <p className="lede">Loading…</p>;
  if (!comp.data || !group.data) return <p className="empty">This group doesn't exist.</p>;

  const cfg = comp.data.groupConfigs;
  const g = group.data;
  const stage: Stage = g.declared.comp2 ? 'comp2' : 'comp1';
  const athletes = toEntryLike(entries.data, scores.data);
  const names = new Map(entries.data.map((e) => [e.id, e.athleteName]));
  const overrides = g.locked[stage] ? g.rankOverrides?.[stage] : undefined;
  const ranked = rankEntries(athletes, (a) => stageTotal(a, stage, cfg), (a) => stageTieBreaker(a, stage))
    .map((r) => ({ ...r, rank: overrides?.[r.entry.id] ?? r.rank }))
    .sort((a, b) => a.rank - b.rank);
  const bestN = comp.data.settings.teamCount || 5;
  const teams = teamStandings(athletes, (a) => stageTotal(a, stage, cfg), bestN);
  const sample = athletes[0] ?? { agegroup: g.agegroup, gender: g.gender };
  const apps: Apparatus[] = g.apparatus ? [g.apparatus] : APPARATUS.filter((a) => a !== 'H' || isHangingEligible(sample, cfg));
  const fmt = (v: number | undefined) => (v == null ? '–' : v.toFixed(3));

  return (
    <>
      <p style={{ marginBottom: 8 }}>
        <Link to={`/c/${compId}`}>{comp.data.name}</Link>
      </p>
      <div className="page-head">
        <div>
          <h1>{g.label}</h1>
          <p className="lede">{STAGE_NAME[stage]}</p>
        </div>
        <GroupStatus group={g} />
      </div>

      {ranked.length === 0 ? (
        <p className="empty">No scores yet. Standings appear here as soon as the first score is saved.</p>
      ) : (
        <div className="board" style={{ ['--apps' as string]: apps.length }} role="table" aria-label={`${g.label} standings`}>
          <div className="board-head" role="row">
            <span role="columnheader">Rank</span>
            <span role="columnheader">Athlete</span>
            {apps.map((a) => (
              <span key={a} className="r" role="columnheader">
                {APPARATUS_NAME[a]}
              </span>
            ))}
            <span className="r" role="columnheader">
              Total
            </span>
          </div>
          {ranked.map(({ entry: a, rank, score }) => (
            <div className="board-row" key={a.id} role="row">
              <span role="cell">
                <Rank rank={rank} />
              </span>
              <span className="athlete" role="cell">
                <b>{names.get(a.id)}</b>
                <small>{a.team}</small>
                <span className="app-line">
                  {apps.map((app) => (
                    <span key={app}>
                      {APPARATUS_NAME[app]} <span className="num">{fmt(a.scores?.[stage]?.[app]?.averageScore)}</span>
                    </span>
                  ))}
                </span>
              </span>
              {apps.map((app) => (
                <span key={app} className="app-score" role="cell">
                  {fmt(a.scores?.[stage]?.[app]?.averageScore)}
                </span>
              ))}
              <span className="total" role="cell">
                {score.toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      )}

      {teams.length > 0 && (
        <section className="section">
          <h2>Team championship</h2>
          <p className="lede" style={{ marginBottom: 12 }}>
            Each team's best {bestN} totals added together.
          </p>
          <table className="team-table">
            <tbody>
              {teams.map((t) => (
                <tr key={t.team}>
                  <td>
                    <Rank rank={t.rank} />
                  </td>
                  <td>
                    <b>{t.team}</b>
                  </td>
                  <td className="total">{t.total.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
