import { describe, expect, it } from 'vitest';
import { calculateScore, timeDeduction } from '../src';

describe('timeDeduction: every row of the table', () => {
  it.each([
    [undefined, 0],
    [Number.NaN, 0],
    [0, 0],
    [60, 0],
    [90, 0],
    [90.01, 0.2],
    [91, 0.2],
    [93, 0.2],
    [93.01, 0.3],
    [95, 0.3],
    [95.5, 0.4],
    [99, 0.4],
    [99.01, 0.5],
    [100, 0.5],
    [180, 0.5],
  ])('%s s → %s', (t, expected) => {
    expect(timeDeduction(t as number | undefined)).toBe(expected);
  });
});

describe('4-judge (standard) formula', () => {
  it('drops highest and lowest, averages the middle two', () => {
    const r = calculateScore({ j1: 8.0, j2: 8.5, j3: 9.0, j4: 7.5, superior: 8.6, time: 85 }, 'standard');
    // middle two: 8.0, 8.5 → 8.25
    expect(r.complete).toBe(true);
    expect(r.averageScore).toBeCloseTo(8.25, 10);
    expect(r.baseScore).toBeCloseTo((8.25 + 8.6) / 2, 10);
    expect(r.tieBreakerScore).toBe(r.baseScore);
  });

  it('applies time and other deductions to both score and tie-breaker', () => {
    const r = calculateScore({ j1: 9, j2: 9, j3: 9, j4: 9, superior: 9, time: 94, deductions: 0.1 }, 'standard');
    expect(r.timeDeduction).toBe(0.3);
    expect(r.averageScore).toBeCloseTo(9 - 0.3 - 0.1, 10);
    expect(r.tieBreakerScore).toBeCloseTo(9 - 0.3 - 0.1, 10);
  });

  it('handles duplicate highs and lows (only one of each is dropped)', () => {
    const r = calculateScore({ j1: 9, j2: 9, j3: 7, j4: 7, superior: 8 }, 'standard');
    expect(r.averageScore).toBeCloseTo(8, 10);
  });

  it('missing any judge → incomplete, score 0', () => {
    const r = calculateScore({ j1: 9, j2: 9, j3: 9, superior: 9 }, 'standard');
    expect(r.complete).toBe(false);
    expect(r.averageScore).toBe(0);
    expect(r.tieBreakerScore).toBe(0);
  });

  it('NaN judge mark counts as missing', () => {
    expect(calculateScore({ j1: 9, j2: Number.NaN, j3: 9, j4: 9, superior: 9 }, 'standard').complete).toBe(false);
  });

  it('missing superior: tie-breaker treats it as 0 instead of NaN (old site gave NaN)', () => {
    const r = calculateScore({ j1: 8, j2: 8, j3: 8, j4: 8 }, 'standard');
    expect(r.averageScore).toBe(8);
    expect(r.tieBreakerScore).toBe(4);
    expect(Number.isNaN(r.tieBreakerScore)).toBe(false);
  });
});

describe('3-judge formula', () => {
  it('averages all three, tie-breaker is J1', () => {
    const r = calculateScore({ j1: 8.4, j2: 8.1, j3: 8.7, time: 70 }, '3_judge');
    expect(r.averageScore).toBeCloseTo(8.4, 10);
    expect(r.tieBreakerScore).toBe(8.4);
    expect(r.superior).toBe(8.4);
  });

  it('ignores J4 and superior', () => {
    const r = calculateScore({ j1: 9, j2: 9, j3: 9, j4: 1, superior: 1 }, '3_judge');
    expect(r.averageScore).toBe(9);
  });

  it('applies deductions; tie-breaker (J1) is not reduced', () => {
    const r = calculateScore({ j1: 9, j2: 9, j3: 9, time: 100, deductions: 0.2 }, '3_judge');
    expect(r.averageScore).toBeCloseTo(9 - 0.5 - 0.2, 10);
    expect(r.tieBreakerScore).toBe(9);
  });

  it('missing a judge → incomplete', () => {
    expect(calculateScore({ j1: 9, j2: 9 }, '3_judge').averageScore).toBe(0);
  });
});
