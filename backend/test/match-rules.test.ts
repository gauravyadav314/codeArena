import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';
import { createApp } from '../src/app';
import { evaluateSubmission } from '../src/services/judge.service';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    match: { findUnique: vi.fn(), updateMany: vi.fn() },
    submission: { create: vi.fn() },
    user: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('../src/services/judge.service', () => ({
  evaluateSubmission: vi.fn(),
}));

const app = createApp();
const activeMatch = {
  id: 'match-1',
  code: 'ROOM-12345678',
  player1Id: 'player-1',
  player2Id: 'player-2',
  problemId: 'problem-1',
  status: 'IN_PROGRESS',
  player1Score: 0,
  player2Score: 0,
  problem: { id: 'problem-1', testCases: JSON.stringify([{ input: { value: 1 }, expected: 1 }]) },
  player1: { id: 'player-1', username: 'alice' },
  player2: { id: 'player-2', username: 'bob' },
};

function cookieFor(userId: string): string {
  return `${AUTH_COOKIE_NAME}=${jwt.sign({ sub: userId }, env.JWT_SECRET)}`;
}

describe('match participation and atomic completion rules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects the host joining their own waiting room', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'player-1', username: 'alice' } as never);
    vi.mocked(prisma.match.findUnique).mockResolvedValue({
      ...activeMatch,
      status: 'WAITING',
      player2Id: null,
      player2: null,
    } as never);

    const response = await request(app)
      .post('/api/matches/ROOM-12345678/join')
      .set('Cookie', cookieFor('player-1'))
      .send({});

    expect(response.status).toBe(409);
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it('rejects rooms that are not waiting', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'player-3', username: 'carol' } as never);
    vi.mocked(prisma.match.findUnique).mockResolvedValue({
      ...activeMatch,
      status: 'IN_PROGRESS',
    } as never);

    const response = await request(app)
      .post('/api/matches/ROOM-12345678/join')
      .set('Cookie', cookieFor('player-3'))
      .send({});

    expect(response.status).toBe(409);
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it('returns 403 when a nonparticipant submits code', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'outsider', username: 'outsider' } as never);
    vi.mocked(prisma.match.findUnique).mockResolvedValue(activeMatch as never);

    const response = await request(app)
      .post('/api/matches/ROOM-12345678/submit')
      .set('Cookie', cookieFor('outsider'))
      .send({ codeContent: 'function solution(value) { return value; }' });

    expect(response.status).toBe(403);
    expect(evaluateSubmission).not.toHaveBeenCalled();
    expect(prisma.submission.create).not.toHaveBeenCalled();
  });

  it('returns 409 when the match is not in progress', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'player-1', username: 'alice' } as never);
    vi.mocked(prisma.match.findUnique).mockResolvedValue({ ...activeMatch, status: 'COMPLETED' } as never);

    const response = await request(app)
      .post('/api/matches/ROOM-12345678/submit')
      .set('Cookie', cookieFor('player-1'))
      .send({ codeContent: 'function solution(value) { return value; }' });

    expect(response.status).toBe(409);
    expect(evaluateSubmission).not.toHaveBeenCalled();
  });

  it('awards only one winner when two accepted submissions race', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'player-1', username: 'alice' } as never);
    vi.mocked(prisma.match.findUnique).mockResolvedValue(activeMatch as never);
    vi.mocked(evaluateSubmission).mockResolvedValue({
      status: 'ACCEPTED',
      passedCount: 1,
      totalCount: 1,
      runtimeMs: 1,
      results: [],
      message: 'All test cases passed!',
    });

    let status = 'IN_PROGRESS';
    let submissionId = 0;
    let statusReads = 0;
    let releaseStatusReads!: () => void;
    const statusReadGate = new Promise<void>((resolve) => { releaseStatusReads = resolve; });
    const transaction = {
      match: {
        findUnique: vi.fn(async (args: { select?: unknown }) => {
          if (args.select) {
            const observedStatus = status;
            statusReads += 1;
            if (statusReads === 2) releaseStatusReads();
            await statusReadGate;
            return { status: observedStatus };
          }
          return { ...activeMatch, status, winnerId: status === 'COMPLETED' ? 'player-1' : null };
        }),
        updateMany: vi.fn(async (args: { where: { status: string }; data: { status: string; winnerId: string } }) => {
          if (status !== args.where.status) return { count: 0 };
          status = args.data.status;
          return { count: 1 };
        }),
      },
      submission: {
        create: vi.fn(async (args: { data: Record<string, unknown> }) => ({ id: `submission-${++submissionId}`, ...args.data })),
      },
      user: { update: vi.fn(async () => ({ id: 'player-1' })) },
    };
    vi.mocked(prisma.$transaction).mockImplementation((async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction)
    ) as never);

    const postSubmission = () => request(app)
      .post('/api/matches/ROOM-12345678/submit')
      .set('Cookie', cookieFor('player-1'))
      .send({ codeContent: 'function solution(value) { return value; }' });

    const responses = await Promise.all([postSubmission(), postSubmission()]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(transaction.match.updateMany).toHaveBeenCalledTimes(2);
    expect(transaction.user.update).toHaveBeenCalledTimes(1);
    expect(transaction.match.updateMany.mock.calls.find((call) => call[0].data.status === 'COMPLETED')?.[0].data.winnerId)
      .toBe('player-1');
  });
});
