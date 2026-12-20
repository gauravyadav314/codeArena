import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/config/prisma';
import { createApp } from '../src/app';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    match: { findUnique: vi.fn() },
    user: {},
    problem: {},
    submission: {},
    $transaction: vi.fn(),
  },
}));

const app = createApp();
const submission = {
  id: 'submission-1',
  userId: 'player-2',
  code: 'function solve() { return "private opponent code"; }',
  status: 'WRONG_ANSWER',
  user: { id: 'player-2', username: 'bob' },
};

function matchWithStatus(status: string) {
  return {
    id: 'match-1',
    code: 'ROOM-12345678',
    status,
    player1: { id: 'player-1', username: 'alice' },
    player2: { id: 'player-2', username: 'bob' },
    problem: { id: 'problem-1', title: 'Example' },
    submissions: [submission],
  };
}

describe('match submission visibility', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['WAITING', 'IN_PROGRESS'])('hides all match submissions while status is %s', async (status) => {
    vi.mocked(prisma.match.findUnique).mockResolvedValue(matchWithStatus(status) as never);

    const response = await request(app).get('/api/matches/ROOM-12345678');

    expect(response.status).toBe(200);
    expect(response.body.data.submissions).toEqual([]);
    expect(JSON.stringify(response.body)).not.toContain(submission.code);
  });

  it('reveals submissions after the match is completed', async () => {
    vi.mocked(prisma.match.findUnique).mockResolvedValue(matchWithStatus('COMPLETED') as never);

    const response = await request(app).get('/api/matches/ROOM-12345678');

    expect(response.status).toBe(200);
    expect(response.body.data.submissions).toHaveLength(1);
    expect(response.body.data.submissions[0]).not.toHaveProperty('code');
    expect(JSON.stringify(response.body)).not.toContain(submission.code);
  });
});
