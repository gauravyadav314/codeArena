import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';
import { createApp } from '../src/app';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    match: { create: vi.fn() },
    problem: { findFirst: vi.fn(), findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    submission: {},
    $transaction: vi.fn(),
  },
}));

const app = createApp();
const roomCodePattern = /^AR-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/;
const uniqueCodeError = { code: 'P2002', meta: { target: ['code'] } };

function cookieFor(userId = 'player-1'): string {
  return `${AUTH_COOKIE_NAME}=${jwt.sign({ sub: userId }, env.JWT_SECRET)}`;
}

function mockAvailableProblem(): void {
  vi.mocked(prisma.problem.findFirst).mockResolvedValue({ id: 'problem-1' } as never);
}

function createdMatch(data: Record<string, unknown>) {
  return {
    id: 'match-1',
    ...data,
    player1: { id: 'player-1', username: 'alice', name: null, avatarUrl: null, arenaRating: 1200, ratingTier: 'Novice' },
    player2: null,
    problem: {
      id: 'problem-1', title: 'Two Sum', slug: 'two-sum', difficulty: 'Easy', category: 'Arrays',
      description: 'Example problem', starterCode: 'function twoSum() {}', timeLimitMs: 2000,
      memoryLimitMb: 256, acceptanceRate: 50, createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };
}

describe('room code generation and duration validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'player-1', username: 'alice' } as never);
    mockAvailableProblem();
    vi.mocked(prisma.match.create).mockImplementation((async (args: { data: Record<string, unknown> }) =>
      createdMatch(args.data)) as never);
  });

  it('generates a long code from an unambiguous alphabet and defaults the duration to 900 seconds', async () => {
    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', cookieFor())
      .send({});

    expect(response.status).toBe(201);
    expect(response.body.data.code).toMatch(roomCodePattern);
    expect(response.body.data.durationSeconds).toBe(900);
  });

  it.each([60, 3600])('accepts the duration boundary %i', async (durationSeconds) => {
    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', cookieFor())
      .send({ durationSeconds });

    expect(response.status).toBe(201);
    expect(response.body.data.durationSeconds).toBe(durationSeconds);
  });

  it.each([59, 3601, 900.5, '900', null])('rejects invalid duration %s', async (durationSeconds) => {
    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', cookieFor())
      .send({ durationSeconds });

    expect(response.status).toBe(400);
    expect(prisma.match.create).not.toHaveBeenCalled();
  });

  it('retries unique code collisions up to the fifth attempt', async () => {
    vi.mocked(prisma.match.create)
      .mockRejectedValueOnce(uniqueCodeError)
      .mockRejectedValueOnce(uniqueCodeError)
      .mockRejectedValueOnce(uniqueCodeError)
      .mockRejectedValueOnce(uniqueCodeError)
      .mockImplementationOnce((async (args: { data: Record<string, unknown> }) =>
        createdMatch(args.data)) as never);

    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', cookieFor())
      .send({ durationSeconds: 120 });

    expect(response.status).toBe(201);
    expect(prisma.match.create).toHaveBeenCalledTimes(5);
    const generatedCodes = vi.mocked(prisma.match.create).mock.calls.map(([args]) => args.data.code);
    expect(generatedCodes).toHaveLength(5);
    for (const code of generatedCodes) expect(code).toMatch(roomCodePattern);
    expect(new Set(generatedCodes).size).toBe(5);
    expect(response.body.data.durationSeconds).toBe(120);
  });

  it('returns 503 after five unique code collisions', async () => {
    vi.mocked(prisma.match.create).mockRejectedValue(uniqueCodeError);

    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', cookieFor())
      .send({});

    expect(response.status).toBe(503);
    expect(prisma.match.create).toHaveBeenCalledTimes(5);
  });
});
