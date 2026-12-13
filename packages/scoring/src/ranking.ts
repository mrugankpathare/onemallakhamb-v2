import { isHangingEligible } from './groups';
import { round3 } from './score';
import type { Apparatus, EntryLike, GroupConfig, Stage } from './types';

/** One apparatus score for a stage (0 when absent). */
export function apparatusScore(e: EntryLike, stage: Stage, app: Apparatus): number {
  return Number(e.scores?.[stage]?.[app]?.averageScore ?? 0) || 0;
}

export function apparatusTieBreaker(e: EntryLike, stage: Stage, app: Apparatus): number {
  return Number(e.scores?.[stage]?.[app]?.tieBreakerScore ?? 0) || 0;
}

/** All-round total for a stage: Pole + Rope, plus Hanging only if the athlete's group has it. */
export function stageTotal(e: EntryLike, stage: Stage, groups: readonly GroupConfig[] | undefined): number {
  return (
    apparatusScore(e, stage, 'P') +
    apparatusScore(e, stage, 'R') +
    (isHangingEligible(e, groups) ? apparatusScore(e, stage, 'H') : 0)
  );
}

/** Sum of the apparatus tie-breakers for a stage (used for all-round qualifiers). */
export function stageTieBreaker(e: EntryLike, stage: Stage): number {
  return apparatusTieBreaker(e, stage, 'P') + apparatusTieBreaker(e, stage, 'R') + apparatusTieBreaker(e, stage, 'H');
}

type Num<T> = (x: T) => number;

/** Sort highest score first; equal scores (to 3 decimals) are separated by the tie-breaker. */
export function sortByScore<T>(list: readonly T[], score: Num<T>, tieBreak: Num<T> = () => 0): T[] {
  return [...list].sort((a, b) => {
    const d = round3(score(b)) - round3(score(a));
    if (d !== 0) return d;
    return round3(tieBreak(b)) - round3(tieBreak(a));
  });
}

/** Key the max-per-team rule uses. 'Club A' and 'Club B' count as different teams. */
const teamKey = (e: EntryLike) => `${e.team}|${e.agegroup}|${e.gender}`;

/**
 * Pick qualifiers: best score first (tie-breaker separates ties), at most `maxPerTeam`
 * (default 2) from the same team, until `count` are chosen. Returns athlete ids in order.
 */
export function selectQualifiers<T extends EntryLike>(
  list: readonly T[],
  score: Num<T>,
  tieBreak: Num<T>,
  count: number,
  maxPerTeam = 2,
): string[] {
  const picked: string[] = [];
  const perTeam = new Map<string, number>();
  for (const e of sortByScore(list, score, tieBreak)) {
    if (picked.length >= count) break;
    const k = teamKey(e);
    const n = perTeam.get(k) ?? 0;
    if (n < maxPerTeam) {
      picked.push(e.id);
      perTeam.set(k, n + 1);
    }
  }
  return picked;
}

export interface Ranked<T> {
  entry: T;
  rank: number;
  score: number;
}

/**
 * Rank everyone with a score above 0. Athletes whose score AND tie-breaker are equal
 * share a rank (1, 2, 2, 4). Entries with no score are left out.
 */
export function rankEntries<T>(list: readonly T[], score: Num<T>, tieBreak: Num<T> = () => 0): Ranked<T>[] {
  const scored = sortByScore(
    list.filter((e) => score(e) > 0),
    score,
    tieBreak,
  );
  const out: Ranked<T>[] = [];
  scored.forEach((e, i) => {
    const prev = out[i - 1];
    const same =
      prev &&
      round3(score(prev.entry)) === round3(score(e)) &&
      round3(tieBreak(prev.entry)) === round3(tieBreak(e));
    out.push({ entry: e, rank: same ? prev.rank : i + 1, score: score(e) });
  });
  return out;
}

export interface TeamStanding {
  team: string;
  total: number;
  contributors: number;
  rank: number;
}

/** Team championship: each team's best `bestN` scores added together (default 5). */
export function teamStandings<T extends EntryLike>(list: readonly T[], score: Num<T>, bestN = 5): TeamStanding[] {
  const byTeam = new Map<string, number[]>();
  for (const e of list) {
    const s = score(e);
    if (s > 0) {
      const arr = byTeam.get(e.team) ?? [];
      arr.push(s);
      byTeam.set(e.team, arr);
    }
  }
  const rows = [...byTeam.entries()].map(([team, scores]) => {
    const top = scores.sort((a, b) => b - a).slice(0, bestN);
    return { team, total: top.reduce((a, b) => a + b, 0), contributors: top.length };
  });
  return rankEntries(rows, (r) => r.total).map((r) => ({ ...r.entry, rank: r.rank }));
}

/** Split 'Pune Club B' into base club 'Pune Club' and child team 'B'. No letter means team 'A'. */
export function splitTeamName(team: string): { club: string; child: string } {
  const m = team.match(/^(.*?)(?:\s+([A-Z]))?$/);
  return { club: (m?.[1] ?? team).trim(), child: m?.[2] ?? 'A' };
}

export interface ClubStanding {
  club: string;
  total: number;
  rank: number;
}

/**
 * Overall championship: every club's boys and girls across all age groups, combined.
 *
 * For each club, and for each age group + gender (the same groups the team championship
 * uses), take the club's best child team ('Pune A' vs 'Pune B') by its best-N total.
 * The club's overall score is the sum of those across all groups.
 *
 * This differs from the old site, which pooled boys and girls of one age group into a single
 * best-N, so with N = 5 a club's girls could be pushed out by its boys. See NOTES.md.
 */
export function overallChampionship<T extends EntryLike>(list: readonly T[], score: Num<T>, bestN = 5): ClubStanding[] {
  const clubs = new Map<string, Map<string, Map<string, number[]>>>();
  for (const e of list) {
    const s = score(e);
    if (s <= 0) continue;
    const { club, child } = splitTeamName(e.team);
    const groupKey = `${e.agegroup}|${normalizeGender(e.gender)}`;
    const groups = clubs.get(club) ?? new Map();
    const children = groups.get(groupKey) ?? new Map();
    const arr = children.get(child) ?? [];
    arr.push(s);
    children.set(child, arr);
    groups.set(groupKey, children);
    clubs.set(club, groups);
  }
  const rows: { club: string; total: number }[] = [];
  for (const [club, groups] of clubs) {
    let total = 0;
    for (const children of groups.values()) {
      let best = 0;
      for (const scores of children.values()) {
        const t = [...scores]
          .sort((a, b) => b - a)
          .slice(0, bestN)
          .reduce((a, b) => a + b, 0);
        if (t > best) best = t;
      }
      total += best;
    }
    if (total > 0) rows.push({ club, total });
  }
  return rankEntries(rows, (r) => r.total).map((r) => ({ ...r.entry, rank: r.rank }));
}

/** 'Boys', 'boy', 'M', 'Male' → 'boys'; 'Girls', 'F', 'Female' → 'girls'; anything else lower-cased. */
export function normalizeGender(g: string): string {
  const x = (g || '').trim().toLowerCase();
  if (x.startsWith('m') || x.startsWith('b')) return 'boys';
  if (x.startsWith('f') || x.startsWith('g')) return 'girls';
  return x;
}

export type Medal = 'gold' | 'silver' | 'bronze' | null;
export function medalFor(rank: number): Medal {
  return rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : null;
}
