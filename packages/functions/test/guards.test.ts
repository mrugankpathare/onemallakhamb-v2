import { describe, expect, it } from 'vitest';
import type { Group } from '@onemallakhamb/scoring';
import { scoreSaveRefusal } from '../src/guards';

const group = (over: Partial<Group> = {}): Group => ({
  label: 'U-14 / Boys',
  agegroup: 'U-14',
  gender: 'Boys',
  order: 0,
  phase: 'comp1_scoring',
  judgeFormat: 'standard',
  formatSubmitted: true,
  locked: {},
  declared: {},
  qualifiers: {},
  scorerUids: ['scorer1'],
  ...over,
});
const base = { uid: 'scorer1', claims: {}, ownerUid: 'owner', stage: 'comp1' as const, isQualified: true };

describe('scoreSaveRefusal', () => {
  it('allows an assigned scorer on an open group', () => {
    expect(scoreSaveRefusal({ ...base, group: group() })).toBeNull();
  });
  it('refuses an unassigned user', () => {
    expect(scoreSaveRefusal({ ...base, uid: 'random', group: group() })).toMatch(/not assigned/);
  });
  it('allows admin and owner without assignment', () => {
    expect(scoreSaveRefusal({ ...base, uid: 'x', claims: { admin: true }, group: group() })).toBeNull();
    expect(scoreSaveRefusal({ ...base, uid: 'owner', group: group() })).toBeNull();
  });
  it('refuses before the judge format is submitted', () => {
    expect(scoreSaveRefusal({ ...base, group: group({ formatSubmitted: false }) })).toMatch(/judge format/);
  });
  it('refuses a locked stage, even for admins', () => {
    expect(scoreSaveRefusal({ ...base, claims: { admin: true }, group: group({ locked: { comp1: true } }) })).toMatch(/locked/);
  });
  it('refuses finals scoring before finals start, and for non-qualifiers', () => {
    expect(scoreSaveRefusal({ ...base, stage: 'comp2', group: group() })).toMatch(/Finals have not started/);
    expect(scoreSaveRefusal({ ...base, stage: 'comp2', isQualified: false, group: group({ phase: 'finals_scoring' }) })).toMatch(/did not qualify/);
  });
  it('refuses comp1 once finals have started', () => {
    expect(scoreSaveRefusal({ ...base, group: group({ phase: 'finals_scoring' }) })).toMatch(/Qualification scoring is closed/);
  });
});
