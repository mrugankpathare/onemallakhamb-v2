/** Apparatus codes used throughout. Legacy data sometimes uses the long names. */
export type Apparatus = 'P' | 'R' | 'H';
export const APPARATUS: readonly Apparatus[] = ['P', 'R', 'H'];
export const APPARATUS_NAME: Record<Apparatus, 'Pole' | 'Rope' | 'Hanging'> = {
  P: 'Pole',
  R: 'Rope',
  H: 'Hanging',
};

/**
 * Competition stages.
 * comp1 = qualification / all-round, comp2 = all-round final (or Best Player in invitational),
 * comp3 = apparatus finals.
 */
export type Stage = 'comp1' | 'comp2' | 'comp3';

/** 'standard' = 4 judges + superior judge. '3_judge' = 3 judges, J1 acts as superior. */
export type JudgeFormat = 'standard' | '3_judge';

export interface ScoreInputs {
  j1?: number;
  j2?: number;
  j3?: number;
  j4?: number;
  superior?: number;
  /** Routine duration in seconds. */
  time?: number;
  /** Other deductions (already in points). */
  deductions?: number;
}

export interface ScoreResult {
  /** True when every required judge mark is present. Incomplete scores count as 0. */
  complete: boolean;
  jScores: number[];
  superior: number;
  time: number;
  deductions: number;
  timeDeduction: number;
  /** The athlete's score for this apparatus. */
  averageScore: number;
  /** 4-judge only: ((middle-two average + superior) / 2) - deductions. */
  baseScore?: number;
  /** Used to separate tied athletes when picking qualifiers. */
  tieBreakerScore: number;
}

export type Gender = string;

/** One age/gender group as configured on the competition setup screen. */
export interface GroupConfig {
  /** 'U' (under), 'A' (above) or 'OPEN'. */
  prefix: string;
  limit?: number;
  gender: string;
  custom?: string;
  /** Which apparatus this group competes on. */
  p?: boolean;
  r?: boolean;
  h?: boolean;
  comp2_qualifiers?: number;
  comp3_qualifiers?: number;
}

/** The minimum an athlete entry needs for the scoring rules. */
export interface EntryLike {
  id: string;
  team: string;
  agegroup: string;
  gender: string;
  scores?: Partial<Record<Stage, Partial<Record<Apparatus, Partial<ScoreResult>>>>>;
}
