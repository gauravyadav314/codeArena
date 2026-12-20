import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { evaluateSubmission } from '../src/services/judge.service';
import type { TestCase } from '../src/services/judge.service';

const javaImage = process.env.CODEARENA_JAVA_IMAGE || 'codearena-java:latest';
const javacCheck = spawnSync('docker', ['run', '--rm', '--pull=never', javaImage, 'javac', '-version'], {
  encoding: 'utf8',
  timeout: 5_000,
});
const javacAvailable = !javacCheck.error && javacCheck.status === 0;

if (!javacAvailable) {
  console.warn(`SKIP Java judge integration suite: javac is unavailable in configured Docker image ${javaImage}.`);
}

const tempDir = tmpdir();
const existingJudgeDirs = new Set(
  readdirSync(tempDir).filter((name) => name.startsWith('java_judge_'))
);
const testCases: TestCase[] = [
  { input: { nums: [2, 7], target: 9 }, expected: [0, 1] },
];

const correctSolution = `
class Solution {
  public int[] twoSum(int[] nums, int target) {
    java.util.Map<Integer, Integer> seen = new java.util.HashMap<>();
    for (int i = 0; i < nums.length; i++) {
      int complement = target - nums[i];
      if (seen.containsKey(complement)) return new int[] { seen.get(complement), i };
      seen.put(nums[i], i);
    }
    return new int[0];
  }
}
`;

describe.skipIf(!javacAvailable)('Java judge integration (real javac and java)', () => {
  it('accepts a correct Java solution after executing it', async () => {
    const verdict = await evaluateSubmission(correctSolution, testCases, undefined, 'java');
    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.passedCount).toBe(1);
    expect(verdict.results[0].actual).toEqual([0, 1]);
  });

  it('rejects a solution that returns the wrong answer', async () => {
    const wrongSolution = `class Solution {
      public int[] twoSum(int[] nums, int target) { return new int[] { 0, 0 }; }
    }`;
    const verdict = await evaluateSubmission(wrongSolution, testCases, undefined, 'java');
    expect(verdict.status).toBe('WRONG_ANSWER');
    expect(verdict.passedCount).toBe(0);
  });

  it('kills an infinite loop and reports TIME_LIMIT_EXCEEDED', async () => {
    const infiniteLoop = `class Solution {
      public int[] twoSum(int[] nums, int target) { while (true) { } }
    }`;
    const verdict = await evaluateSubmission(infiniteLoop, testCases, undefined, 'java');
    expect(verdict.status).toBe('TIME_LIMIT_EXCEEDED');
    expect(verdict.message).toContain('Java process was killed');
  });

  it('returns compiler output for a syntax error', async () => {
    const syntaxError = `class Solution {
      public int[] twoSum(int[] nums, int target) { return new int[] { 0; }
    }`;
    const verdict = await evaluateSubmission(syntaxError, testCases, undefined, 'java');
    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.message).toContain('Compilation Error');
    expect(verdict.results[0].error).toMatch(/error/i);
  });

  it('returns a compiler error when the required method is missing', async () => {
    const missingMethod = `class Solution {
      public int[] anotherMethod(int[] nums, int target) { return new int[] { 0, 1 }; }
    }`;
    const verdict = await evaluateSubmission(missingMethod, testCases, 'twoSum', 'java');
    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.message).toContain('Compilation Error');
    expect(verdict.results[0].error).toMatch(/cannot find symbol/i);
  });

  it('ignores debug System.out output when evaluating the result', async () => {
    const debugSolution = `class Solution {
      public int[] twoSum(int[] nums, int target) {
        System.out.println("debug output must not be parsed as a verdict");
        return new int[] { 0, 1 };
      }
    }`;
    const verdict = await evaluateSubmission(debugSolution, testCases, undefined, 'java');
    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.results[0].actual).toEqual([0, 1]);
  });
});

afterAll(() => {
  const remaining = readdirSync(tempDir).filter(
    (name) => name.startsWith('java_judge_') && !existingJudgeDirs.has(name)
  );
  expect(remaining).toEqual([]);
});
