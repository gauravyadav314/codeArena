import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { evaluateSubmission } from '../src/services/judge.service';
import type { TestCase } from '../src/services/judge.service';

type ContainerLanguage = 'python' | 'cpp' | 'java';

const images: Record<ContainerLanguage, string> = {
  python: process.env.CODEARENA_PYTHON_IMAGE || 'codearena-python:latest',
  cpp: process.env.CODEARENA_CPP_IMAGE || 'codearena-cpp:latest',
  java: process.env.CODEARENA_JAVA_IMAGE || 'codearena-java:latest',
};

const dockerProbe = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
  encoding: 'utf8',
  timeout: 2_000,
});
const dockerAvailable = !dockerProbe.error && dockerProbe.status === 0;
const imageAvailable = Object.fromEntries((Object.keys(images) as ContainerLanguage[]).map((language) => {
  const result = dockerAvailable
    ? spawnSync('docker', ['image', 'inspect', images[language]], { encoding: 'utf8', timeout: 2_000 })
    : undefined;
  return [language, Boolean(result && !result.error && result.status === 0)];
})) as Record<ContainerLanguage, boolean>;

for (const language of Object.keys(images) as ContainerLanguage[]) {
  if (!imageAvailable[language]) {
    console.warn(`SKIP ${language} submission isolation integration tests: Docker image ${images[language]} is unavailable.`);
  }
}

const problemSignature = (returnType: string, parameters: Array<{ name: string; type: string }>) => JSON.stringify({
  functionName: 'solve',
  cpp: { className: 'Solution', returnType, parameters },
});

async function judge(
  language: ContainerLanguage,
  source: string,
  testCases: TestCase[],
  returnType = 'int',
  parameters: Array<{ name: string; type: string }> = [{ name: 'value', type: 'int' }]
) {
  if (language === 'cpp') {
    return evaluateSubmission(source, testCases, undefined, language, {}, problemSignature(returnType, parameters));
  }
  return evaluateSubmission(source, testCases, 'solve', language);
}

const implementations: Record<ContainerLanguage, {
  correct: string;
  wrong: string;
  infinite: string;
  syntax: string;
  fileWrite: string;
  network: string;
}> = {
  python: {
    correct: 'def solve(value):\n    return value + 1\n',
    wrong: 'def solve(value):\n    return value - 1\n',
    infinite: 'def solve(value):\n    while True:\n        pass\n',
    syntax: 'def solve(value):\n    return value +\n',
    fileWrite: `def solve():
    try:
        with open('/work/submission.py', 'w', encoding='utf-8') as target:
            target.write('modified')
        return True
    except OSError:
        return False
`,
    network: `import socket

def solve():
    try:
        with socket.create_connection(('192.0.2.1', 80), timeout=0.25):
            return True
    except OSError:
        return False
`,
  },
  cpp: {
    correct: 'class Solution { public: int solve(int value) { return value + 1; } };',
    wrong: 'class Solution { public: int solve(int value) { return value - 1; } };',
    infinite: 'class Solution { public: int solve(int value) { while (true) {} } };',
    syntax: 'class Solution { public: int solve(int value) { return value + ; } };',
    fileWrite: `#include <fstream>
class Solution { public: bool solve() {
  std::ofstream target("/work/runner.cpp");
  target << "modified";
  return target.good();
} };`,
    network: `#include <arpa/inet.h>
#include <cerrno>
#include <fcntl.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>
class Solution { public: bool solve() {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  sockaddr_in target{};
  target.sin_family = AF_INET;
  target.sin_port = htons(80);
  inet_pton(AF_INET, "192.0.2.1", &target.sin_addr);
  fcntl(fd, F_SETFL, O_NONBLOCK);
  int result = connect(fd, reinterpret_cast<sockaddr*>(&target), sizeof(target));
  bool connected = result == 0;
  if (result < 0 && errno == EINPROGRESS) {
    pollfd pending{fd, POLLOUT, 0};
    if (poll(&pending, 1, 300) > 0) {
      int error = 0; socklen_t size = sizeof(error);
      getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size);
      connected = error == 0;
    }
  }
  close(fd);
  return connected;
} };`,
  },
  java: {
    correct: 'class Solution { public int solve(int value) { return value + 1; } }',
    wrong: 'class Solution { public int solve(int value) { return value - 1; } }',
    infinite: 'class Solution { public int solve(int value) { while (true) {} } }',
    syntax: 'class Solution { public int solve(int value) { return value + ; } }',
    fileWrite: `class Solution { public boolean solve() {
  try {
    java.nio.file.Files.writeString(java.nio.file.Path.of("/work/Solution.java"), "modified");
    return true;
  } catch (java.io.IOException error) {
    return false;
  }
} }`,
    network: `class Solution { public boolean solve() {
  try (java.net.Socket socket = new java.net.Socket()) {
    socket.connect(new java.net.InetSocketAddress("192.0.2.1", 80), 250);
    return true;
  } catch (java.io.IOException error) {
    return false;
  }
} }`,
  },
};

describe.skipIf(!imageAvailable.python)('Python named entrypoint selection', () => {
  it('runs the requested function when it is not the first top-level definition', async () => {
    const source = `def decoy(value):
    return value - 1

def requested(value):
    return value + 1
`;
    const verdict = await evaluateSubmission(
      source,
      [{ input: { value: 4 }, expected: 5 }],
      'requested',
      'python'
    );

    expect(verdict.status).toBe('ACCEPTED');
    expect(verdict.results[0]?.actual).toBe(5);
  });

  it('does not fall back to another function when the requested name is missing', async () => {
    const source = 'def available(value):\n    return value + 1\n';
    const verdict = await evaluateSubmission(
      source,
      [{ input: { value: 4 }, expected: 5 }],
      'missing',
      'python'
    );

    expect(verdict.status).toBe('RUNTIME_ERROR');
    expect(verdict.results[0]?.error).toContain('named "missing"');
  });
});

for (const language of Object.keys(images) as ContainerLanguage[]) {
  describe.skipIf(!imageAvailable[language])(`${language} Docker submission runner`, () => {
    it('accepts a correct solution', async () => {
      const verdict = await judge(language, implementations[language].correct, [
        { input: { value: 1 }, expected: 2 },
      ]);
      expect(verdict.status).toBe('ACCEPTED');
    });

    it('rejects a wrong answer', async () => {
      const verdict = await judge(language, implementations[language].wrong, [
        { input: { value: 2 }, expected: 3 },
      ]);
      expect(verdict.status).toBe('WRONG_ANSWER');
    });

    it('times out and kills an infinite loop', async () => {
      const verdict = await judge(language, implementations[language].infinite, [
        { input: { value: 1 }, expected: 2 },
      ]);
      expect(verdict.status).toBe('TIME_LIMIT_EXCEEDED');
    }, 25_000);

    it('reports syntax or compilation errors', async () => {
      const verdict = await judge(language, implementations[language].syntax, [
        { input: { value: 1 }, expected: 2 },
      ]);
      expect(verdict.status).toBe('RUNTIME_ERROR');
    });

    it('cannot write to the read-only mounted submission source', async () => {
      const verdict = await judge(language, implementations[language].fileWrite, [
        { input: {}, expected: false },
      ], 'bool', []);
      expect(verdict.status).toBe('ACCEPTED');
      expect(verdict.results[0]?.actual).toBe(false);
    });

    it('cannot connect to a network destination with Docker network isolation enabled', async () => {
      const verdict = await judge(language, implementations[language].network, [
        { input: {}, expected: false },
      ], 'bool', []);
      expect(verdict.status).toBe('ACCEPTED');
      expect(verdict.results[0]?.actual).toBe(false);
    }, 25_000);
  });
}
