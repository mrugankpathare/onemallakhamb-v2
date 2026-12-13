import { describe, expect, it, vi } from 'vitest';
vi.mock('firebase-functions/v2/https', () => ({ onCall: (f: unknown) => f, HttpsError: class extends Error {} }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({}) }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({}) }));
const { groupsForSetup } = await import('../src/competitionAdmin');

const cfg = [
  { prefix: 'U', limit: 14, gender: 'Boys', p: true, r: true, h: false },
  { prefix: 'OPEN', gender: 'Girls', custom: 'Rural', p: true, r: false, h: false },
];

describe('groupsForSetup', () => {
  it('federation: one group per age group and gender', () => {
    const g = groupsForSetup('federation', cfg, true);
    expect(Object.keys(g)).toEqual(['u-14-boys', 'open-rural-girls']);
    expect(g['u-14-boys']).toMatchObject({ label: 'U-14 / Boys', phase: 'comp1_scoring', formatSubmitted: false, order: 0 });
    expect(g['open-rural-girls']!.label).toBe('OPEN Rural / Girls');
  });
  it('invitational: one group per apparatus, plus Best Player per gender', () => {
    const g = groupsForSetup('invitational', cfg, true);
    expect(Object.keys(g)).toEqual(['u-14-boys-pole', 'u-14-boys-rope', 'open-rural-girls-pole', 'best-player-boys', 'best-player-girls']);
    expect(g['u-14-boys-rope']!.apparatus).toBe('R');
    expect(g['best-player-girls']).toMatchObject({ phase: 'finals_scoring', declared: { comp2: true }, qualifiers: { comp2_all_round: [] } });
  });
  it('invitational without Best Player', () => {
    expect(Object.keys(groupsForSetup('invitational', cfg, false))).not.toContain('best-player-boys');
  });
});
