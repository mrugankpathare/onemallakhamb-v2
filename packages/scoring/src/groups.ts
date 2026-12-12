import type { EntryLike, GroupConfig } from './types';

/** Label for an age group, e.g. 'U-14', 'A-18', 'OPEN', 'U-14 Rural'. */
export function ageGroupLabel(g: GroupConfig): string {
  let s = g.prefix === 'OPEN' ? 'OPEN' : `${g.prefix}-${g.limit}`;
  if (g.custom) s += ` ${g.custom}`;
  return s;
}

/** Gender match used by the current site: 'Boys' also matches M/Male/B…, 'Girls' matches F/Female/G…. */
export function genderMatches(groupGender: string, athleteGender: string): boolean {
  const g = (groupGender || '').toLowerCase();
  const a = (athleteGender || '').toLowerCase();
  return (
    g === a ||
    (g === 'boys' && (a.startsWith('m') || a.startsWith('b'))) ||
    (g === 'girls' && (a.startsWith('f') || a.startsWith('g')))
  );
}

export function findGroupConfig(
  athlete: Pick<EntryLike, 'agegroup' | 'gender'>,
  groups: readonly GroupConfig[] | undefined,
): GroupConfig | undefined {
  if (!groups) return undefined;
  return groups.find(
    (g) =>
      ageGroupLabel(g).toLowerCase() === (athlete.agegroup || '').toLowerCase() &&
      genderMatches(g.gender, athlete.gender),
  );
}

const LEGACY_HANGING_GROUPS = ['A-18', 'U-18', 'U-17', 'U-19'];

/**
 * Whether Hanging counts for this athlete. Uses the group's 'h' setting; when no group
 * config matches, falls back to the old rule (boys in A-18, U-17, U-18, U-19).
 */
export function isHangingEligible(
  athlete: Pick<EntryLike, 'agegroup' | 'gender'>,
  groups: readonly GroupConfig[] | undefined,
): boolean {
  const cfg = findGroupConfig(athlete, groups);
  if (cfg) return !!cfg.h;
  const gender = (athlete.gender || '').toLowerCase();
  const isMale = gender.startsWith('m') || gender.startsWith('b');
  return isMale && LEGACY_HANGING_GROUPS.includes((athlete.agegroup || '').toUpperCase());
}

/** Qualifier counts for a group, defaulting to 18 (all-round final) and 8 (apparatus finals). */
export function qualifierLimits(
  athlete: Pick<EntryLike, 'agegroup' | 'gender'> | undefined,
  groups: readonly GroupConfig[] | undefined,
): { comp2: number; comp3: number } {
  const cfg = athlete ? findGroupConfig(athlete, groups) : undefined;
  return {
    comp2: cfg?.comp2_qualifiers ?? 18,
    comp3: cfg?.comp3_qualifiers ?? 8,
  };
}

/** Group key used for federation competitions: 'U-14 / Boys'. */
export function groupKey(a: Pick<EntryLike, 'agegroup' | 'gender'>): string {
  return `${a.agegroup} / ${a.gender}`;
}
