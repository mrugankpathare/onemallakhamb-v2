import { describe, expect, it } from 'vitest';
import {
  type EntryLike,
  type GroupConfig,
  federationQualifiers,
  isHangingEligible,
  medalFor,
  overallChampionship,
  rankEntries,
  selectQualifiers,
  splitTeamName,
  stageTotal,
  teamStandings,
} from '../src';

const groups: GroupConfig[] = [
  { prefix: 'U', limit: 14, gender: 'Boys', p: true, r: true, h: false, comp2_qualifiers: 3, comp3_qualifiers: 2 },
  { prefix: 'U', limit: 18, gender: 'Boys', p: true, r: true, h: true },
  { prefix: 'U', limit: 18, gender: 'Girls', p: true, r: true, h: false },
];

function ath(id: string, team: string, P: number, R: number, H = 0, extra: Partial<EntryLike> = {}, tb: Partial<Record<'P' | 'R' | 'H', number>> = {}): EntryLike {
  return {
    id,
    team,
    agegroup: 'U-14',
    gender: 'Boys',
    scores: {
      comp1: {
        ...(P ? { P: { averageScore: P, tieBreakerScore: tb.P ?? P } } : {}),
        ...(R ? { R: { averageScore: R, tieBreakerScore: tb.R ?? R } } : {}),
        ...(H ? { H: { averageScore: H, tieBreakerScore: tb.H ?? H } } : {}),
      },
    },
    ...extra,
  };
}

describe('Hanging eligibility', () => {
  it('follows the group config', () => {
    expect(isHangingEligible({ agegroup: 'U-18', gender: 'Boys' }, groups)).toBe(true);
    expect(isHangingEligible({ agegroup: 'U-18', gender: 'Girls' }, groups)).toBe(false);
    expect(isHangingEligible({ agegroup: 'U-14', gender: 'Boys' }, groups)).toBe(false);
  });
  it('matches Male/M/B to Boys and Female/F/G to Girls', () => {
    expect(isHangingEligible({ agegroup: 'u-18', gender: 'Male' }, groups)).toBe(true);
    expect(isHangingEligible({ agegroup: 'U-18', gender: 'F' }, groups)).toBe(false);
  });
  it('falls back to the legacy rule when no group matches', () => {
    expect(isHangingEligible({ agegroup: 'U-17', gender: 'Boys' }, undefined)).toBe(true);
    expect(isHangingEligible({ agegroup: 'U-19', gender: 'M' }, [])).toBe(true);
    expect(isHangingEligible({ agegroup: 'U-17', gender: 'Girls' }, undefined)).toBe(false);
    expect(isHangingEligible({ agegroup: 'U-14', gender: 'Boys' }, undefined)).toBe(false);
  });
});

describe('stage totals', () => {
  it('excludes Hanging for ineligible athletes', () => {
    expect(stageTotal(ath('a', 'X', 8, 8, 8), 'comp1', groups)).toBe(16);
  });
  it('includes Hanging for eligible athletes', () => {
    expect(stageTotal(ath('a', 'X', 8, 8, 8, { agegroup: 'U-18' }), 'comp1', groups)).toBe(24);
  });
});

describe('qualifiers', () => {
  it('max 2 per team', () => {
    const list = [ath('a1', 'A', 9, 9), ath('a2', 'A', 8.9, 9), ath('a3', 'A', 8.8, 9), ath('b1', 'B', 7, 7)];
    const q = selectQualifiers(list, (a) => stageTotal(a, 'comp1', groups), () => 0, 3);
    expect(q).toEqual(['a1', 'a2', 'b1']);
  });

  it('Club A and Club B are separate teams for the 2-per-team rule', () => {
    const list = [ath('a1', 'Club A', 9, 9), ath('a2', 'Club A', 9, 8.9), ath('b1', 'Club B', 9, 8.8)];
    expect(selectQualifiers(list, (a) => stageTotal(a, 'comp1', groups), () => 0, 3)).toEqual(['a1', 'a2', 'b1']);
  });

  it('ties are broken by the tie-breaker', () => {
    const list = [ath('x', 'A', 8, 8, 0, {}, { P: 8, R: 8 }), ath('y', 'B', 8, 8, 0, {}, { P: 8.5, R: 8 })];
    const q = selectQualifiers(list, (a) => stageTotal(a, 'comp1', groups), (a) => (a.scores!.comp1!.P!.tieBreakerScore ?? 0) + (a.scores!.comp1!.R!.tieBreakerScore ?? 0), 1);
    expect(q).toEqual(['y']);
  });

  it('float noise does not decide a tie (0.1+0.2 vs 0.3)', () => {
    const list = [ath('x', 'A', 0.1 + 0.2, 0, 0, {}, { P: 1 }), ath('y', 'B', 0.3, 0, 0, {}, { P: 2 })];
    expect(selectQualifiers(list, (a) => a.scores!.comp1!.P!.averageScore!, (a) => a.scores!.comp1!.P!.tieBreakerScore!, 1)).toEqual(['y']);
  });

  it('federation declare uses group limits and Hanging eligibility', () => {
    const list = [ath('a', 'A', 9, 9, 9), ath('b', 'B', 8, 8, 8), ath('c', 'C', 7, 7), ath('d', 'D', 6, 6)];
    const q = federationQualifiers(list, groups);
    expect(q.comp2_all_round).toEqual(['a', 'b', 'c']); // comp2_qualifiers = 3
    expect(q.comp3_pole).toEqual(['a', 'b']); // comp3_qualifiers = 2
    expect(q.comp3_hanging).toEqual([]); // U-14 Boys has no Hanging
  });

  it('federation defaults are 18 and 8', () => {
    const list = Array.from({ length: 30 }, (_, i) => ath(`a${i}`, `T${i}`, 9 - i * 0.1, 9, 0, { agegroup: 'U-12' }));
    const q = federationQualifiers(list, groups);
    expect(q.comp2_all_round).toHaveLength(18);
    expect(q.comp3_pole).toHaveLength(8);
  });

  it('apparatus finals only consider athletes who scored on that apparatus', () => {
    const list = [ath('a', 'A', 9, 0), ath('b', 'B', 0, 9)];
    const q = federationQualifiers(list, groups);
    expect(q.comp3_pole).toEqual(['a']);
    expect(q.comp3_rope).toEqual(['b']);
  });
});

describe('ranking and medals', () => {
  it('equal score and tie-breaker share a rank', () => {
    const r = rankEntries([{ s: 9 }, { s: 8 }, { s: 8 }, { s: 7 }, { s: 0 }], (x) => x.s);
    expect(r.map((x) => x.rank)).toEqual([1, 2, 2, 4]);
  });
  it('tie-breaker separates equal scores', () => {
    const r = rankEntries([{ s: 8, t: 1 }, { s: 8, t: 2 }], (x) => x.s, (x) => x.t);
    expect(r.map((x) => x.entry.t)).toEqual([2, 1]);
    expect(r.map((x) => x.rank)).toEqual([1, 2]);
  });
  it('medals', () => {
    expect([1, 2, 3, 4].map(medalFor)).toEqual(['gold', 'silver', 'bronze', null]);
  });
});

describe('team championship best-N', () => {
  it('adds each team’s best N', () => {
    const list = [ath('a1', 'A', 9, 9), ath('a2', 'A', 8, 8), ath('a3', 'A', 1, 1), ath('b1', 'B', 9, 9), ath('b2', 'B', 9, 9)];
    const t = teamStandings(list, (a) => stageTotal(a, 'comp1', groups), 2);
    expect(t).toEqual([
      { team: 'B', total: 36, contributors: 2, rank: 1 },
      { team: 'A', total: 34, contributors: 2, rank: 2 },
    ]);
  });
});

describe('overall championship', () => {
  it('splits team names into club and child team', () => {
    expect(splitTeamName('Pune Club B')).toEqual({ club: 'Pune Club', child: 'B' });
    expect(splitTeamName('Pune Club')).toEqual({ club: 'Pune Club', child: 'A' });
  });
  it('counts boys and girls of the same age group separately, then adds them', () => {
    // best-N = 2. Old site pooled genders: only the two boys (20+20) would count = 40.
    const list = [
      ath('b1', 'Pune', 10, 10),
      ath('b2', 'Pune', 10, 10),
      ath('g1', 'Pune', 9, 9, 0, { gender: 'Girls' }),
      ath('g2', 'Pune', 9, 9, 0, { gender: 'F' }),
    ];
    expect(overallChampionship(list, (a) => stageTotal(a, 'comp1', groups), 2)).toEqual([{ club: 'Pune', total: 76, rank: 1 }]);
  });
  it('takes the best child team per age group, summed across age groups', () => {
    const list = [
      ath('1', 'Pune A', 9, 9), // U-14, child A: 18
      ath('2', 'Pune B', 10, 10), // U-14, child B: 20 (best)
      ath('3', 'Pune', 5, 5, 0, { agegroup: 'U-12' }), // U-12, child A: 10
      ath('4', 'Thane', 8, 8), // 16
    ];
    const r = overallChampionship(list, (a) => stageTotal(a, 'comp1', groups), 5);
    expect(r).toEqual([
      { club: 'Pune', total: 30, rank: 1 },
      { club: 'Thane', total: 16, rank: 2 },
    ]);
  });
});
