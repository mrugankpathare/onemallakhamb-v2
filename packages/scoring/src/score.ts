import type { JudgeFormat, ScoreInputs, ScoreResult } from './types';

/** Routine time limit in seconds. */
export const TIME_LIMIT_SECONDS = 90;

/**
 * Time-overrun deduction table (ported from the current site):
 *   up to 90 s            → 0
 *   over by ≤ 3 s         → 0.20
 *   over by > 3 and ≤ 5 s → 0.30
 *   over by > 5 and ≤ 9 s → 0.40
 *   over by > 9 s         → 0.50
 * A missing or non-numeric time gives no deduction.
 */
export function timeDeduction(seconds: number | undefined): number {
  if (typeof seconds !== 'number' || Number.isNaN(seconds)) return 0;
  if (seconds <= TIME_LIMIT_SECONDS) return 0;
  const over = seconds - TIME_LIMIT_SECONDS;
  if (over <= 3) return 0.2;
  if (over <= 5) return 0.3;
  if (over <= 9) return 0.4;
  return 0.5;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

function emptyResult(): ScoreResult {
  return {
    complete: false,
    jScores: [],
    superior: 0,
    time: 0,
    deductions: 0,
    timeDeduction: 0,
    averageScore: 0,
    tieBreakerScore: 0,
  };
}

/**
 * Calculate one apparatus score.
 *
 * 3-judge: score = (J1 + J2 + J3) / 3 − time deduction − deductions. Tie-breaker = J1.
 *
 * 4-judge ('standard'): drop the highest and lowest of J1–J4 and average the middle two (X).
 *   score      = X − time deduction − deductions
 *   tie-breaker = ((X + superior) / 2) − time deduction − deductions
 *
 * If any required judge mark is missing the result is incomplete and scores 0, as today.
 */
export function calculateScore(inputs: ScoreInputs, format: JudgeFormat): ScoreResult {
  const deductions = isNum(inputs.deductions) ? inputs.deductions : 0;
  const time = isNum(inputs.time) ? inputs.time : 0;
  const td = timeDeduction(inputs.time);

  if (format === '3_judge') {
    const js = [inputs.j1, inputs.j2, inputs.j3].filter(isNum);
    if (js.length < 3) return emptyResult();
    const total = js.reduce((a, b) => a + b, 0);
    const j1 = js[0]!;
    return {
      complete: true,
      jScores: js,
      superior: j1,
      time,
      deductions,
      timeDeduction: td,
      averageScore: total / 3 - td - deductions,
      tieBreakerScore: j1,
    };
  }

  const js = [inputs.j1, inputs.j2, inputs.j3, inputs.j4].filter(isNum);
  if (js.length < 4) return emptyResult();
  const x = (js.reduce((a, b) => a + b, 0) - Math.max(...js) - Math.min(...js)) / 2;
  // The current site produces NaN here when the superior mark is blank. Treat blank as 0
  // so the tie-breaker stays a number; the scoring console should require it anyway.
  const superior = isNum(inputs.superior) ? inputs.superior : 0;
  const baseScore = (x + superior) / 2 - td - deductions;
  return {
    complete: true,
    jScores: js,
    superior,
    time,
    deductions,
    timeDeduction: td,
    averageScore: x - td - deductions,
    baseScore,
    tieBreakerScore: baseScore,
  };
}

/** Scores are shown to 3 decimals; compare at that precision so float noise never decides a tie. */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
