import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateSubmission } from '../src/services/judge.service';

const childProcessMocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('child_process', () => ({
  spawn: childProcessMocks.spawn,
  execFileSync: vi.fn(),
}));

function stubDockerContainer(
  createResults: (testCases: Array<{ input: unknown; expected: unknown }>) => unknown[]
): { getFiles: () => { runner: string; submission: string; testCases: Array<{ input: unknown; expected: unknown }>; config: { functionName: string | null } } | undefined } {
  let files: { runner: string; submission: string; testCases: Array<{ input: unknown; expected: unknown }>; config: { functionName: string | null } } | undefined;
  childProcessMocks.spawn.mockImplementation((_command: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();

    queueMicrotask(() => {
      const mount = args.find((arg) => arg.startsWith('type=bind,source='));
      const sourceDirectory = mount?.slice('type=bind,source='.length).split(',target=')[0];
      if (!sourceDirectory) {
        child.stderr.write('Missing read-only work mount.');
        child.emit('close', 1);
        return;
      }

      files = {
        runner: readFileSync(`${sourceDirectory}/runner.py`, 'utf8'),
        submission: readFileSync(`${sourceDirectory}/submission.py`, 'utf8'),
        testCases: JSON.parse(readFileSync(`${sourceDirectory}/test_cases.json`, 'utf8')),
        config: JSON.parse(readFileSync(`${sourceDirectory}/runner_config.json`, 'utf8')),
      };
      const output = createResults(files.testCases);
      child.stdout.write(`PY_RESULTS_START\n${JSON.stringify(output)}\nPY_RESULTS_END\n`);
      child.emit('close', 0);
    });

    return child;
  });
  return { getFiles: () => files };
}

describe('Python JSON harness', () => {
  beforeEach(() => {
    childProcessMocks.spawn.mockReset();
  });

  it('loads JSON test cases and preserves booleans, null, nested arrays, and dictionaries', async () => {
    const testCases = [
      { input: { value: true }, expected: true },
      { input: { value: null }, expected: null },
      {
        input: { value: { values: [false, null, { answer: 42 }] } },
        expected: { values: [false, null, { answer: 42 }] },
      },
    ];
    const fakeContainer = stubDockerContainer((cases) => cases.map((testCase, index) => ({
      testIndex: index + 1,
      actual: testCase.expected,
      runtimeMs: 1,
    })));

    const verdict = await evaluateSubmission(
      'def echo(value):\n    return value\n',
      testCases,
      'echo',
      'python'
    );

    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.passedCount).toBe(3);
    expect(fakeContainer.getFiles()?.testCases).toEqual(testCases);
    expect(fakeContainer.getFiles()?.submission).toContain('def echo');
    expect(fakeContainer.getFiles()?.config.functionName).toBe('echo');
    expect(fakeContainer.getFiles()?.runner).toContain('json.load(test_file)');
    expect(fakeContainer.getFiles()?.runner).toContain('callable(entrypoint)');
    expect(fakeContainer.getFiles()?.runner).toContain('ast.FunctionDef');
  });

  it('maps a missing explicitly named method from the runner to RUNTIME_ERROR', async () => {
    const fakeContainer = stubDockerContainer(() => [{
      testIndex: 1,
      error: 'Could not find a callable top-level Python method named "expected" in submitted code.',
      runtimeMs: 0,
    }]);

    const verdict = await evaluateSubmission(
      'def another(value):\n    return value\n',
      [{ input: { value: 1 }, expected: 1 }],
      'expected',
      'python'
    );

    expect(fakeContainer.getFiles()?.config.functionName).toBe('expected');
    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.results[0]?.error).toContain('named "expected"');
  });
});
