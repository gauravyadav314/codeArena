import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';
import { createApp } from '../src/app';
import { JudgeQueueFullError, judgeQueue } from '../src/services/judge.queue';

const queueMocks = vi.hoisted(() => ({ enqueue: vi.fn() }));
vi.mock('../src/services/judge.queue', () => ({
  judgeQueue: { enqueue: queueMocks.enqueue },
  JudgeQueueFullError: class JudgeQueueFullError extends Error {
    constructor() {
      super('The judge queue is full. Please retry shortly.');
      this.name = 'JudgeQueueFullError';
    }
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: {
    problem: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    match: {},
    submission: {},
    $transaction: vi.fn(),
  },
}));

const app = createApp();
const user = { id: 'player-1', username: 'alice' };
const problem = {
  id: 'problem-1',
  slug: 'two-sum',
  testCases: JSON.stringify([{ input: { nums: [2, 7], target: 9 }, expected: [0, 1] }]),
  unorderedArrays: false,
  floatTolerance: 0.000001,
  signature: JSON.stringify({ functionName: 'twoSum', cpp: { className: 'Solution', returnType: 'vector<int>', parameters: [] } }),
};
const cookie = `${AUTH_COOKIE_NAME}=${jwt.sign({ sub: user.id }, env.JWT_SECRET)}`;

describe('judge queue HTTP back-pressure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);
    vi.mocked(prisma.problem.findUnique).mockResolvedValue(problem as never);
    vi.mocked(judgeQueue.enqueue).mockImplementation(() => { throw new JudgeQueueFullError(); });
  });

  it('returns HTTP 429 with a retry hint when no queue capacity remains', async () => {
    const response = await request(app)
      .post('/api/problems/two-sum/run')
      .set('Cookie', cookie)
      .send({ code: 'function twoSum(nums, target) { return [0, 1]; }' });

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('1');
    expect(response.body).toEqual({
      success: false,
      message: 'The judge queue is full. Please retry shortly.',
    });
    expect(judgeQueue.enqueue).toHaveBeenCalledOnce();
  });
});
