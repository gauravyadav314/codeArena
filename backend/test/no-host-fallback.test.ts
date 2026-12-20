import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { evaluateSubmission } from '../src/services/judge.service';
import type { TestCase } from '../src/services/judge.service';

type Language = 'cpp' | 'python' | 'java';
const imageByLanguage: Record<Language, string> = {
  cpp: process.env.CODEARENA_CPP_IMAGE || 'codearena-cpp:latest',
  python: process.env.CODEARENA_PYTHON_IMAGE || 'codearena-python:latest',
  java: process.env.CODEARENA_JAVA_IMAGE || 'codearena-java:latest',
};
const testCases: TestCase[] = [{ input: { value: 1 }, expected: 2 }];
const solutions: Record<Language, string> = {
  cpp: 'class Solution { public: int solve(int value) { return value + 1; } };',
  python: 'def solve(value):\n    return value + 1\n',
  java: 'class Solution { public int solve(int value) { return value + 1; } }',
};
const cppSignature = JSON.stringify({
  functionName: 'solve',
  cpp: { className: 'Solution', returnType: 'int', parameters: [{ name: 'value', type: 'int' }] },
});

for (const language of Object.keys(imageByLanguage) as Language[]) {
  const probe = spawnSync('docker', ['image', 'inspect', imageByLanguage[language]], {
    encoding: 'utf8',
    timeout: 2_000,
  });
  if (!probe.error && probe.status === 0) continue;

  describe(`${language} unavailable-runtime behavior`, () => {
    it('returns RUNTIME_ERROR without executing the submission on the host', async () => {
      const verdict = language === 'cpp'
        ? await evaluateSubmission(solutions[language], testCases, undefined, language, {}, cppSignature)
        : await evaluateSubmission(solutions[language], testCases, 'solve', language);

      expect(verdict.status).toBe('RUNTIME_ERROR');
      expect(verdict.message).toMatch(/execution is not configured|docker/i);
    });
  });
}
