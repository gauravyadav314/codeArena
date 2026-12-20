import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';
import { matchPlayerSelect } from '../src/services/public-user';
import { prisma } from '../src/config/prisma';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    user: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    match: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    problem: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn() },
    submission: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const app = createApp();
const authCookie = () => {
  const token = jwt.sign({ sub: 'user-1' }, env.JWT_SECRET);
  return `${AUTH_COOKIE_NAME}=${token}`;
};

describe('public user data selection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not select email or password hashes for leaderboard responses', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([{
      id: 'user-1',
      username: 'alice',
      name: 'Alice',
      avatarUrl: null,
      bio: null,
      arenaRating: 1200,
      ratingTier: 'Novice',
      wins: 0,
      losses: 0,
      draws: 0,
      streak: 0,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      profile: null,
    }] as never);

    const response = await request(app).get('/api/users');

    expect(response.status).toBe(200);
    const selection = vi.mocked(prisma.user.findMany).mock.calls[0]?.[0]?.select;
    expect(selection).toBeDefined();
    expect(selection).not.toHaveProperty('email');
    expect(selection).not.toHaveProperty('passwordHash');
  });

  it('keeps public profile responses on the safe field allowlist', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      username: 'alice',
      name: 'Alice',
      avatarUrl: null,
      bio: null,
      arenaRating: 1200,
      ratingTier: 'Novice',
      wins: 0,
      losses: 0,
      draws: 0,
      streak: 0,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      profile: null,
      submissions: [],
    } as never);

    const response = await request(app).get('/api/users/alice');

    expect(response.status).toBe(200);
    const selection = vi.mocked(prisma.user.findUnique).mock.calls[0]?.[0]?.select;
    expect(selection).toBeDefined();
    expect(selection).not.toHaveProperty('email');
    expect(selection).not.toHaveProperty('passwordHash');
    expect(selection.profile).toBe(true);
    expect(selection.submissions).toBeDefined();
    expect(selection.submissions.select).not.toHaveProperty('code');
    expect(selection.submissions.select.problem.select).not.toHaveProperty('testCases');
  });

  it('uses the safe field allowlist for profile sync responses', async () => {
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: 'user-1', username: 'alice' } as never)
      .mockResolvedValueOnce({ id: 'user-1', username: 'alice', profile: null } as never);
    vi.mocked(prisma.user.update).mockResolvedValue({
      id: 'user-1',
      username: 'alice',
      profile: null,
    } as never);

    const response = await request(app)
      .post('/api/users/sync-profile')
      .set('Cookie', authCookie())
      .send({});

    expect(response.status).toBe(200);
    const profileReadSelection = vi.mocked(prisma.user.findUnique).mock.calls[1]?.[0]?.select;
    expect(profileReadSelection).toEqual({ id: true, profile: true });
    const selection = vi.mocked(prisma.user.update).mock.calls[0]?.[0]?.select;
    expect(selection).toBeDefined();
    expect(selection).not.toHaveProperty('email');
    expect(selection).not.toHaveProperty('passwordHash');
  });

  it('selects only safe player fields in newly created match responses', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'user-1', username: 'alice' } as never);
    vi.mocked(prisma.problem.findFirst).mockResolvedValue({ id: 'problem-1' } as never);
    vi.mocked(prisma.match.create).mockResolvedValue({
      id: 'match-1',
      code: 'AR-ABCDEFGHIJKL',
      player1: { id: 'user-1', username: 'alice' },
      problem: { id: 'problem-1' },
    } as never);

    const response = await request(app)
      .post('/api/matches/create')
      .set('Cookie', authCookie())
      .send({});

    expect(response.status).toBe(201);
    const include = vi.mocked(prisma.match.create).mock.calls[0]?.[0]?.include;
    expect(include?.player1).toEqual({ select: matchPlayerSelect });
    expect(matchPlayerSelect).not.toHaveProperty('email');
    expect(matchPlayerSelect).not.toHaveProperty('passwordHash');
  });
});
