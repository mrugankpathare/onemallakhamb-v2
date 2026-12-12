import type { Group, Stage } from '@onemallakhamb/scoring';

export type Claims = { admin?: boolean; state_admin?: boolean } & Record<string, unknown>;

/** Why a score save is refused, or null if it's allowed. Pure so it can be unit-tested. */
export function scoreSaveRefusal(opts: {
  uid: string;
  claims: Claims;
  ownerUid: string;
  group: Group;
  stage: Stage;
  /** For comp2/comp3: the entry must be a qualifier. */
  isQualified: boolean;
}): string | null {
  const { uid, claims, ownerUid, group, stage, isQualified } = opts;
  const privileged = claims.admin === true || uid === ownerUid;
  if (!privileged && !group.scorerUids.includes(uid)) return 'You are not assigned to score this group.';
  if (!group.formatSubmitted) return 'The judge format for this group has not been submitted yet.';
  if (group.locked[stage]) return 'This stage is locked. Ask an admin to unlock it.';
  if (stage === 'comp1' && group.phase !== 'comp1_scoring') return 'Qualification scoring is closed for this group.';
  if (stage !== 'comp1' && group.phase !== 'finals_scoring') return 'Finals have not started for this group.';
  if (stage !== 'comp1' && !isQualified) return 'This athlete did not qualify for this final.';
  return null;
}
