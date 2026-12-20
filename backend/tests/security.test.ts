import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const db = vi.hoisted(() => ({
  problem: { findUnique: vi.fn(), findMany: vi.fn() },
  match: { findUnique: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
}));
vi.mock('../src/config/prisma', () => ({ prisma: db }));

import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';

const app = createApp();

describe('security boundaries', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['/api/problems/example/run', { code: 'function solve() { return 1; }' }],
    ['/api/matches/create', {}],
    ['/api/matches/AR-ABCDEFGH/join', {}],
    ['/api/matches/AR-ABCDEFGH/submit', { codeContent: 'function solve() { return 1; }' }],
    ['/api/users/sync-profile', {}],
  ])('requires a verified session for POST %s', async (path, body) => {
    const response = await request(app).post(path).send(body);
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ success: false });
  });

  it('fails closed for authenticated JavaScript execution when the host runner is disabled', async () => {
    const previous = env.ALLOW_UNSANDBOXED_JS;
    env.ALLOW_UNSANDBOXED_JS = false;
    db.user.findUnique.mockResolvedValueOnce({ id: 'user-1', username: 'alice', email: 'alice@example.com' } as never);
    const cookie = `${AUTH_COOKIE_NAME}=${jwt.sign({ sub: 'user-1' }, env.JWT_SECRET)}`;

    try {
      const response = await request(app)
        .post('/api/problems/example/run')
        .set('Cookie', cookie)
        .send({ code: 'function solve() { return 1; }' });

      expect(response.status).toBe(503);
      expect(response.body.message).toContain('not sandboxed');
      expect(db.problem.findUnique).not.toHaveBeenCalled();
    } finally {
      env.ALLOW_UNSANDBOXED_JS = previous;
    }
  });

  it('returns only public problem fields and keeps test data private', async () => {
    db.problem.findUnique.mockResolvedValueOnce({
      id: 'problem-1',
      title: 'Example',
      slug: 'example',
      difficulty: 'Easy',
      category: 'Arrays',
      description: 'Example problem',
      starterCode: 'function solve() {}',
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      acceptanceRate: 50,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      testCases: 'private test cases',
      signature: 'private signature',
    } as never);

    const response = await request(app).get('/api/problems/example');

    expect(response.status).toBe(200);
    const query = vi.mocked(prisma.problem.findUnique).mock.calls.at(-1)?.[0];
    expect(query?.select?.testCases).toBeUndefined();
    expect(query?.select?.signature).toBeUndefined();
    expect(query?.select?.submissions).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('private test cases');
    expect(JSON.stringify(response.body)).not.toContain('private signature');
  });

  it('excludes test cases, player email, and submission source from match details', async () => {
    db.match.findUnique.mockResolvedValueOnce({
      id: 'match-1',
      code: 'AR-ABCDEFGH',
      player1Id: 'user-1',
      player1: {
        id: 'user-1', username: 'alice', name: 'Alice', avatarUrl: null,
        arenaRating: 1200, ratingTier: 'Novice', email: 'private@example.com',
      },
      player2Id: null,
      player2: null,
      problemId: 'problem-1',
      problem: {
        id: 'problem-1', title: 'Example', slug: 'example', difficulty: 'Easy',
        category: 'Arrays', description: 'Example', starterCode: 'function solve() {}',
        timeLimitMs: 2000, memoryLimitMb: 256, acceptanceRate: 50,
        createdAt: new Date('2026-01-01T00:00:00.000Z'), testCases: 'private test cases',
      },
      status: 'COMPLETED',
      winnerId: 'user-1',
      player1Score: 100,
      player2Score: 0,
      startedAt: new Date('2026-01-01T00:00:00.000Z'),
      endedAt: new Date('2026-01-01T00:01:00.000Z'),
      durationSeconds: 900,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      submissions: [{
        id: 'submission-1', matchId: 'match-1', userId: 'user-1', problemId: 'problem-1',
        language: 'javascript', status: 'ACCEPTED', passedCount: 1, totalCount: 1,
        runtimeMs: 1, submittedAt: new Date('2026-01-01T00:01:00.000Z'),
        code: 'private submission source',
        user: { id: 'user-1', username: 'alice', avatarUrl: null, email: 'private@example.com' },
      }],
    } as never);

    const response = await request(app).get('/api/matches/AR-ABCDEFGH');

    expect(response.status).toBe(200);
    const query = vi.mocked(prisma.match.findUnique).mock.calls.at(-1)?.[0];
    expect(query?.include?.problem?.select?.testCases).toBeUndefined();
    expect(query?.include?.submissions?.select?.code).toBeUndefined();
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('private test cases');
    expect(serialized).not.toContain('private submission source');
    expect(serialized).not.toContain('private@example.com');
  });

  it('does not select email addresses, password hashes, or submission source on public profiles', async () => {
    db.user.findUnique.mockResolvedValueOnce({ id: 'user-1', username: 'example' } as never);

    const response = await request(app).get('/api/users/example');

    expect(response.status).toBe(200);
    const select = vi.mocked(prisma.user.findUnique).mock.calls.at(-1)?.[0]?.select;
    expect(select?.email).toBeUndefined();
    expect(select?.passwordHash).toBeUndefined();
    expect(select?.submissions?.select?.code).toBeUndefined();
    expect(select?.submissions?.select?.problem?.select?.testCases).toBeUndefined();
  });
});
