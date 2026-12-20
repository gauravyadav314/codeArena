import { describe, expect, it } from 'vitest';
import { deepEqual, evaluateSubmission } from '../src/services/judge.service';

describe('recursive judge comparison', () => {
  it('compares nested lists and dictionaries recursively without depending on object key order', () => {
    expect(deepEqual(
      { outer: [{ left: [1, { ok: true }] }] },
      { outer: [{ left: [1, { ok: true }] }] }
    )).toBe(true);
    expect(deepEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
  });

  it('supports unordered arrays as an opt-in multiset comparison, including nested values', () => {
    const actual = [{ id: 1, tags: ['a', 'b'] }, { id: 1, tags: ['c'] }];
    const expected = [{ tags: ['c'], id: 1 }, { tags: ['b', 'a'], id: 1 }];

    expect(deepEqual(actual, expected)).toBe(false);
    expect(deepEqual(actual, expected, { unorderedArrays: true })).toBe(true);
    expect(deepEqual([1, 1, 2], [1, 2, 2], { unorderedArrays: true })).toBe(false);
  });

  it('uses configurable floating-point tolerances with a small default', () => {
    expect(deepEqual(3.1415926, 3.1415927)).toBe(true);
    expect(deepEqual(1, 1.001)).toBe(false);
    expect(deepEqual(1, 1.005, { floatTolerance: 0.01 })).toBe(true);
    expect(deepEqual(1, 1.005, { floatTolerance: 0.001 })).toBe(false);
  });

  it('applies the supplied comparison options to JavaScript verdicts', async () => {
    const verdict = await evaluateSubmission(
      'function solve() { return [{ value: 2 }, { value: 1 }]; }',
      [{ input: null, expected: [{ value: 1 }, { value: 2 }] }],
      'solve',
      'javascript',
      { unorderedArrays: true }
    );

    expect(verdict.status).toBe('ACCEPTED');
  });
});
