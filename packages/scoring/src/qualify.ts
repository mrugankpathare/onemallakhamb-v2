import { isHangingEligible, qualifierLimits } from './groups';
import { apparatusScore, apparatusTieBreaker, selectQualifiers, stageTieBreaker, stageTotal } from './ranking';
import type { Apparatus, EntryLike, GroupConfig } from './types';

export interface FederationQualifiers {
  comp2_all_round: string[];
  comp3_pole: string[];
  comp3_rope: string[];
  comp3_hanging: string[];
}

/**
 * What happens when a federation group's qualification round (comp1) is locked:
 * - All-round final: top N by comp1 total (default 18), tie-broken by summed tie-breakers.
 * - Apparatus finals: top M per apparatus (default 8) among athletes who scored on it;
 *   Hanging only for athletes whose group has Hanging.
 * Max 2 per team in every list.
 */
export function federationQualifiers<T extends EntryLike>(
  athletesInGroup: readonly T[],
  groups: readonly GroupConfig[] | undefined,
): FederationQualifiers {
  const limits = qualifierLimits(athletesInGroup[0], groups);
  const hasScore = (app: Apparatus) => (a: T) => a.scores?.comp1?.[app] != null;
  const byApp = (app: Apparatus, pool: readonly T[]) =>
    selectQualifiers(
      pool,
      (a) => apparatusScore(a, 'comp1', app),
      (a) => apparatusTieBreaker(a, 'comp1', app),
      limits.comp3,
    );

  return {
    comp2_all_round: selectQualifiers(
      athletesInGroup,
      (a) => stageTotal(a, 'comp1', groups),
      (a) => stageTieBreaker(a, 'comp1'),
      limits.comp2,
    ),
    comp3_pole: byApp('P', athletesInGroup.filter(hasScore('P'))),
    comp3_rope: byApp('R', athletesInGroup.filter(hasScore('R'))),
    comp3_hanging: byApp(
      'H',
      athletesInGroup.filter((a) => hasScore('H')(a) && isHangingEligible(a, groups)),
    ),
  };
}

/** Invitational: top `count` (default 1) on the group's apparatus move to Best Player. */
export function invitationalBestPlayerQualifiers<T extends EntryLike>(
  athletesInGroup: readonly T[],
  app: Apparatus,
  count = 1,
): string[] {
  return selectQualifiers(
    athletesInGroup,
    (a) => apparatusScore(a, 'comp1', app),
    (a) => apparatusTieBreaker(a, 'comp1', app),
    count,
  );
}
