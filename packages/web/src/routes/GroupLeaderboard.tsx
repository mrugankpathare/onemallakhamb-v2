import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { collection, doc, query, where } from 'firebase/firestore';
import {
  APPARATUS,
  APPARATUS_NAME,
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

const MEDAL = { gold: '🥇', silver: '🥈', bronze: '🥉' } as const;

/** Join entries with their score docs into the shape the scoring module expects. */
function toEntryLike(entries: (Entry & { id: string })[], scores: ScoreDoc[]): EntryLike[] {
  const byEntry = new Map<string, EntryLike>();
  for (const e of entries) {
    byEntry.set(e.id, { id: e.id, team: e.team, agegroup: e.agegroup, gender: e.gender, scores: {} });
  }
  for (const s of scores) {
    const e = byEntry.get(s.entryId);
    if (!e) continue;
    e.scores![s.stage] ??= {};
    e.scores![s.stage]![s.apparatus] = scoreResult(s);
  }
  return [...byEntry.values()];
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

  if (comp.loading || group.loading) return <p>Loading…</p>;
  if (!comp.data || !group.data) return <p>Group not found.</p>;

  const cfg = comp.data.groupConfigs;
  const stage: Stage = group.data.declared.comp2 ? 'comp2' : 'comp1';
  const athletes = toEntryLike(entries.data, scores.data);
  const names = new Map(entries.data.map((e) => [e.id, e.athleteName]));
  const ranked = rankEntries(athletes, (a) => stageTotal(a, stage, cfg), (a) => stageTieBreaker(a, stage));
  const teams = teamStandings(athletes, (a) => stageTotal(a, stage, cfg), comp.data.settings.teamCount || 5);
  const isFinal = !!group.data.locked[stage];

  return (
    <section>
      <h1>
        {group.data.label} <small style={{ fontSize: 14 }}>{isFinal ? 'Final result' : 'Live standings'}</small>
      </h1>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left' }}>
            <th>Rank</th>
            <th>Athlete</th>
            <th>Team</th>
            {APPARATUS.map((app) => (
              <th key={app} style={{ textAlign: 'right' }}>
                {APPARATUS_NAME[app]}
              </th>
            ))}
            <th style={{ textAlign: 'right' }}>Total</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map(({ entry: a, rank, score }) => {
            const medal = medalFor(rank);
            return (
              <tr key={a.id} style={{ borderTop: '1px solid #eee' }}>
                <td>
                  {medal ? MEDAL[medal] : ''} {rank}
                </td>
                <td>{names.get(a.id)}</td>
                <td>{a.team}</td>
                {APPARATUS.map((app) => {
                  const v = a.scores?.[stage]?.[app]?.averageScore;
                  const counts = app !== 'H' || isHangingEligible(a, cfg);
                  return (
                    <td key={app} style={{ textAlign: 'right', fontFamily: 'monospace', opacity: counts ? 1 : 0.4 }}>
                      {v != null ? v.toFixed(3) : '–'}
                    </td>
                  );
                })}
                <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{score.toFixed(3)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Team championship (best {comp.data.settings.teamCount || 5})</h2>
      <ol>
        {teams.map((t) => (
          <li key={t.team}>
            {t.team}: <strong>{t.total.toFixed(3)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
