/**
 * Firestore data layout, shared by the web app and the server functions.
 *
 *   competitions/{compId}                      Competition (settings only; public if published)
 *   competitions/{compId}/groups/{groupId}     Group (phase, judge format, locks, qualifiers, scorers)
 *   competitions/{compId}/entries/{entryId}    Entry (one per athlete in this competition)
 *   competitions/{compId}/scores/{scoreId}     ScoreDoc (one per athlete × stage × apparatus)
 *   competitions/{compId}/audit/{auditId}      AuditEntry (append-only, written by functions)
 *   competitions/{compId}/private/{docId}      admin-only: passcode hash, contact details
 *
 * Clients can only read. Every write goes through a Cloud Function.
 */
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
  createdAt: number;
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
  createdAt: number;
  withdrawn?: boolean;
}

export interface ScoreDoc {
  entryId: string;
  groupId: string;
  stage: Stage;
  apparatus: Apparatus;
  inputs: ScoreInputs;
  result: ScoreResult;
  /** Increments on every save; the client sends the version it edited to detect conflicts. */
  version: number;
  updatedAt: number;
  updatedByUid: string;
  updatedByName: string;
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
  | 'competition.update';

export interface AuditEntry {
  action: AuditAction;
  at: number;
  byUid: string;
  byName: string;
  target: string;
  before?: unknown;
  after?: unknown;
}

export type Role = 'admin' | 'state_admin' | 'organizer' | 'scorer';
