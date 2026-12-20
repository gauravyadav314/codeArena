import { createServer, type AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { evaluateSubmission } from '../src/services/judge.service';

const cases = [{ input: { a: 20, b: 22 }, expected: 42 }];

describe('JavaScript and TypeScript child-process judge', () => {
  it('accepts a correct JavaScript function', async () => {
    const verdict = await evaluateSubmission('function add(a, b) { return a + b; }', cases);
    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.results[0].actual).toBe(42);
  });

  it('rejects a wrong answer', async () => {
    const verdict = await evaluateSubmission('function add(a, b) { return a - b; }', cases);
    expect(verdict.status).toBe('WRONG_ANSWER');
  });

  it('kills a timed-out child process', async () => {
    const verdict = await evaluateSubmission('function add() { while (true) {} }', cases);
    expect(verdict.status).toBe('TIME_LIMIT_EXCEEDED');
    expect(verdict.message).toContain('process was killed');
  });

  it('reports JavaScript syntax errors as runtime errors', async () => {
    const verdict = await evaluateSubmission('function add(a, b) { return a + ; }', cases);
    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.results[0].error).toMatch(/syntaxerror/i);
  });

  it('transpiles TypeScript using the TypeScript compiler', async () => {
    const source = 'function add(a: number, b: number): number { return a + b; }';
    const verdict = await evaluateSubmission(source, cases, undefined, 'typescript');
    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.results[0].actual).toBe(42);
  });

  it('rejects a wrong TypeScript answer', async () => {
    const source = 'function add(a: number, b: number): number { return a - b; }';
    const verdict = await evaluateSubmission(source, cases, 'add', 'typescript');
    expect(verdict.status).toBe('WRONG_ANSWER');
  });

  it('kills a timed-out TypeScript child process', async () => {
    const source = 'function add(): number { while (true) {} }';
    const verdict = await evaluateSubmission(source, cases, 'add', 'typescript');
    expect(verdict.status).toBe('TIME_LIMIT_EXCEEDED');
  });

  it('reports TypeScript syntax errors during transpilation', async () => {
    const source = 'function add(a: number): number { return a + ; }';
    const verdict = await evaluateSubmission(source, cases, 'add', 'typescript');
    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.message).toMatch(/transpilation error/i);
  });

  it.each(['javascript', 'typescript'] as const)('%s can still inspect host files (this runner is not a sandbox)', async (language) => {
    const returnType = language === 'typescript' ? ': boolean' : '';
    const source = `function canReadHostFile()${returnType} {
      return process.getBuiltinModule('node:fs').existsSync(process.execPath);
    }`;
    const verdict = await evaluateSubmission(source, [{ input: null, expected: true }], 'canReadHostFile', language);

    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.results[0].actual).toBe(true);
  });

  it.each(['javascript', 'typescript'] as const)('%s can reach a loopback service (this runner is not a sandbox)', async (language) => {
    const server = createServer((socket) => socket.end());
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address() as AddressInfo;
    const connected = new Promise<void>((resolve) => server.once('connection', () => resolve()));
    try {
      const portType = language === 'typescript' ? 'port: number' : 'port';
      const returnType = language === 'typescript' ? ': boolean' : '';
      const source = `function probeLocalNetwork(${portType})${returnType} {
        const socket = process.getBuiltinModule('node:net').connect(port, '127.0.0.1');
        socket.once('connect', () => socket.end());
        return true;
      }`;
      const verdict = await evaluateSubmission(
        source,
        [{ input: { port: address.port }, expected: true }],
        'probeLocalNetwork',
        language
      );
      await connected;
      expect(verdict.status).toBe('ACCEPTED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
