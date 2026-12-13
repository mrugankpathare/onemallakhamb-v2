/**
 * Firestore data layout, shared by the web app, the migration script and firestore.rules.
 *
 *   competitions/{compId}                      Competition (settings only; public if published)
 *   competitions/{compId}/groups/{groupId}     Group (phase, judge format, locks, qualifiers, scorers)
 *   competitions/{compId}/entries/{entryId}    Entry (one per athlete in this competition)
 *   competitions/{compId}/scores/{scoreId}     ScoreDoc (one per athlete × stage × apparatus)
 *   competitions/{compId}/audit/{auditId}      AuditEntry (create-only)
 *   roles/{uid}                                Roles (admin-managed)
 *   userByEmail/{email}                        { uid, name } so organisers can assign scorers by email
 *
 * Runs on the free Spark plan: there are no server functions. firestore.rules decides every
 * write: who may write, whether the group is open, and that each change carries a new audit
 * entry written in the same batch. Scores store only the judges' marks; every reader computes
 * the result with this module, so a stored total can never be faked.
 */
import { calculateScore } from './score';
import type { Apparatus, GroupConfig, JudgeFormat, ScoreInputs, ScoreResult, Stage } from './types';

export type CompetitionType = 'federation' | 'invitational';

export interface Competition {
  name: string;
  organizer: string;
  type: CompetitionType;
  /** ISO dates (yyyy-mm-dd) in the competition's own time zone. */
  startDate: string;
  endDate: string;
  /** IANA zone, e.g. 'Asia/Kolkata'. */
  timeZone: string;
  venue?: string;
  /** Path in Firebase Storage. */
  imagePath?: string;
  published: boolean;
  archived: boolean;
  /** Federation level for the promotion flow. */
  level?: 'district' | 'state' | 'national';
  state?: string;
  settings: {
    runComp2: boolean;
    runComp3: boolean;
    /** Best N scores that count for a team (default 5). */
    teamCount: number;
    /** Max athletes per team (default 6). */
    teamSize: number;
    overallChampionship: boolean;
    bestPlayerCount?: number;
  };
  groupConfigs: GroupConfig[];
  /** Registration is locked once scoring starts; afterwards only additions are allowed. */
  registration: { open: boolean; additionsOnly: boolean };
  ownerUid: string;
  createdAt: TimeLike;
  auditId: string;
}

export type GroupPhase = 'comp1_scoring' | 'finals_scoring' | 'complete';

export interface Group {
  label: string; // 'U-14 / Boys' or 'U-14 / Boys / Pole' or 'Best Player - Boys'
  agegroup: string;
  gender: string;
  apparatus?: Apparatus; // invitational only
  order: number;
  phase: GroupPhase;
  judgeFormat: JudgeFormat;
  formatSubmitted: boolean;
  locked: Partial<Record<Stage, boolean>>;
  declared: Partial<Record<Stage, boolean>>;
  qualifiers: {
    comp2_all_round?: string[];
    comp3_pole?: string[];
    comp3_rope?: string[];
    comp3_hanging?: string[];
  };
  /** Rank overrides made by an admin after locking: entryId → rank. */
  rankOverrides?: Partial<Record<Stage, Record<string, number>>>;
  scorerUids: string[];
  auditId?: string;
}

export interface Entry {
  /** Permanent id: never changes, even if the name is corrected. */
  athleteName: string;
  team: string;
  agegroup: string;
  gender: string;
  groupId: string;
  apparatus?: Apparatus;
  /** Linked user account, if the athlete has one. */
  userUid?: string;
  bestChampionship?: boolean;
  createdAt: TimeLike;
  createdByUid: string;
  withdrawn?: boolean;
  auditId: string;
}

/** A Firestore Timestamp or epoch millis (migrated data). */
export type TimeLike = { toMillis(): number } | number;
export const toMillis = (t: TimeLike | undefined | null): number => (t == null ? 0 : typeof t === 'number' ? t : t.toMillis());

export interface ScoreDoc {
  entryId: string;
  groupId: string;
  stage: Stage;
  apparatus: Apparatus;
  /** Judge format the marks were entered under. */
  format: JudgeFormat;
  inputs: ScoreInputs;
  /** Only on migrated scores that were stored as a bare number with no judge marks. */
  legacyResult?: number;
  /** Increments on every save. Rules require exactly +1, so a save based on stale data fails. */
  version: number;
  updatedAt: TimeLike;
  updatedByUid: string;
  updatedByName: string;
  auditId: string;
}

/** The result of a stored score. Always recomputed from the marks. */
export function scoreResult(s: Pick<ScoreDoc, 'inputs' | 'format' | 'legacyResult'>): ScoreResult {
  const r = calculateScore(s.inputs ?? {}, s.format ?? 'standard');
  if (!r.complete && typeof s.legacyResult === 'number') {
    return { ...r, complete: true, averageScore: s.legacyResult };
  }
  return r;
}

export const scoreId = (entryId: string, stage: Stage, app: Apparatus) => `${entryId}_${stage}_${app}`;

export type AuditAction =
  | 'score.create'
  | 'score.update'
  | 'group.lock'
  | 'group.unlock'
  | 'group.declare'
  | 'group.format'
  | 'group.rankOverride'
  | 'group.scorers'
  | 'entry.create'
  | 'entry.update'
  | 'competition.create'
  | 'competition.update'
  | 'role.update';

export type AuditKind = 'competition' | 'groups' | 'entries' | 'scores';

export interface AuditEntry {
  action: AuditAction;
  /** Which document this entry belongs to; that document's auditId must equal this entry's id. */
  kind: AuditKind;
  docId: string;
  at: TimeLike;
  byUid: string;
  byName: string;
  before?: unknown;
  after?: unknown;
}

export type Role = 'admin' | 'state_admin' | 'organizer';
export type Roles = Partial<Record<Role, boolean>>;
