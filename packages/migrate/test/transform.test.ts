import { describe, expect, it } from 'vitest';
import { calculateScore } from '@onemallakhamb/scoring';
import { type LegacyCompetition, migrateCompetition } from '../src/transform';

const s4 = calculateScore({ j1: 8, j2: 8.5, j3: 9, j4: 7.5, superior: 8.6, time: 92 }, 'standard');
const s3 = calculateScore({ j1: 8.4, j2: 8.1, j3: 8.7 }, '3_judge');

const legacy: LegacyCompetition = {
  name: 'District Meet',
  organizerName: 'Club',
  startDate: '2026-01-10',
  ownerId: 'owner1',
  published: true,
  level: 'District',
  createdAt: { seconds: 1_700_000_000 },
  imageUrl: 'data:image/png;base64,AAAA',
  competitionSettings: {
    type: 'federation',
    runComp2: true,
    runComp3: true,
    teamCount: 5,
    teamSize: 6,
    passcode: '1234',
    scorers: { 'Priya@x.com': ['U-14 / Boys'], 'bob@x.com': ['Nope / Girls'] },
    groups: [{ prefix: 'U', limit: 14, gender: 'Boys', p: true, r: true, h: false }],
  },
  competitionState: {
    'U-14 / Boys': {
      phase: 'finals_scoring',
      judgeFormat: 'standard',
      formatSubmitted: true,
      comp2_declared: true,
      qualifiers: { comp2_all_round: [0, 1], comp3_pole: [0] },
      manualRanks: { '1': 1 },
    },
  },
  allAthletes: [
    { id: 0, name: 'Aarav', team: 'Pune A', agegroup: 'U-14', gender: 'Boys', email: 'A@x.com', scores: { comp1: { P: { ...s4, timestamp: 5 }, Rope: 8.2 }, comp2: {}, comp3: {} } },
    { id: 1, name: 'Vihaan', team: 'Thane', agegroup: 'U-14', gender: 'Boys', scores: { comp1: { P: { ...s4, averageScore: 9.9 } } } },
    { id: 2, name: 'Stray', team: 'X', agegroup: 'U-10', gender: 'Girls', scores: { comp1: { P: { ...s3 } } } },
  ],
};

describe('migrateCompetition', () => {
  const m = migrateCompetition('abc', legacy);

  it('maps competition settings', () => {
    expect(m.competition).toMatchObject({
      name: 'District Meet',
      organizer: 'Club',
      type: 'federation',
      startDate: '2026-01-10',
      endDate: '2026-01-10',
      timeZone: 'Asia/Kolkata',
      level: 'district',
      ownerUid: 'owner1',
      createdAt: 1_700_000_000_000,
      settings: { runComp2: true, runComp3: true, teamCount: 5, teamSize: 6 },
    });
  });

  it('creates groups with locks, qualifiers and rank overrides mapped to new ids', () => {
    const g = m.groups['u-14-boys']!;
    expect(g.phase).toBe('finals_scoring');
    expect(g.locked.comp1).toBe(true);
    expect(g.qualifiers.comp2_all_round).toEqual(['legacy-0', 'legacy-1']);
    expect(g.qualifiers.comp3_pole).toEqual(['legacy-0']);
    expect(g.rankOverrides).toEqual({ comp2: { 'legacy-1': 1 } });
  });

  it('creates one entry per athlete with a permanent id; emails go to private', () => {
    expect(m.entries['legacy-0']).toMatchObject({ athleteName: 'Aarav', team: 'Pune A', groupId: 'u-14-boys' });
    expect(m.entries['legacy-0']).not.toHaveProperty('email');
    expect(m.private.contacts['legacy-0']).toEqual({ email: 'a@x.com' });
  });

  it('creates one score doc per athlete × stage × apparatus, reading P and Pole keys and bare numbers', () => {
    expect(m.scores['legacy-0_comp1_P']!.result.averageScore).toBeCloseTo(s4.averageScore);
    expect(m.scores['legacy-0_comp1_P']!.inputs).toMatchObject({ j1: 8, j2: 8.5, j3: 9, j4: 7.5, superior: 8.6, time: 92 });
    expect(m.scores['legacy-0_comp1_P']!.updatedAt).toBe(5);
    expect(m.scores['legacy-0_comp1_R']!.result.averageScore).toBe(8.2);
  });

  it('keeps stored results but warns when they disagree with the rules', () => {
    expect(m.scores['legacy-1_comp1_P']!.result.averageScore).toBe(9.9);
    expect(m.warnings.some((w) => w.includes('Vihaan') && w.includes('stored 9.900'))).toBe(true);
    expect(m.warnings.some((w) => w.includes('Aarav'))).toBe(false);
  });

  it('creates a missing group and warns', () => {
    expect(m.entries['legacy-2']!.groupId).toBe('u-10-girls');
    expect(m.groups['u-10-girls']).toBeDefined();
    expect(m.warnings.some((w) => w.includes('Stray'))).toBe(true);
  });

  it('collects scorer emails per group and warns on unknown groups', () => {
    expect(m.private.scorerEmailsByGroup).toEqual({ 'u-14-boys': ['priya@x.com'] });
    expect(m.warnings.some((w) => w.includes('bob@x.com'))).toBe(true);
  });

  it('passes passcode and image to the private part only', () => {
    expect(m.private.passcode).toBe('1234');
    expect(m.private.imageDataUrl).toMatch(/^data:image\/png/);
    expect(JSON.stringify(m.competition)).not.toContain('1234');
  });
});

describe('invitational', () => {
  it('puts Best Player comp2 scores in the Best Player group', () => {
    const m = migrateCompetition('inv', {
      competitionSettings: { type: 'invitational', runComp2: true },
      competitionState: {
        'U-14 / Girls / Pole': { judgeFormat: '3_judge' },
        'Best Player - Girls': { phase: 'finals_scoring', judgeFormat: 'standard' },
      },
      allAthletes: [
        { id: 7, name: 'Isha', team: 'T', agegroup: 'U-14', gender: 'Girls', apparatus: 'pole', 'best-championship': 'Yes', scores: { comp1: { P: s3 }, comp2: { P: s4 } } },
      ],
    });
    expect(m.entries['legacy-7']).toMatchObject({ groupId: 'u-14-girls-pole', apparatus: 'P', bestChampionship: true });
    expect(m.groups['u-14-girls-pole']).toMatchObject({ apparatus: 'P', judgeFormat: '3_judge' });
    expect(m.scores['legacy-7_comp1_P']!.groupId).toBe('u-14-girls-pole');
    expect(m.scores['legacy-7_comp2_P']!.groupId).toBe('best-player-girls');
    expect(m.warnings).toEqual(['No ownerId on competition.']);
  });
});
