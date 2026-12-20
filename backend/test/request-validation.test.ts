import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/config/prisma';
import { createApp } from '../src/app';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    match: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    problem: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn() },
    user: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    submission: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const app = createApp();

describe('Zod request validation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects unsupported problem-list query values with field errors', async () => {
    const response = await request(app).get('/api/problems?difficulty=Impossible');

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'query.difficulty', message: expect.any(String) }),
    ]));
    expect(prisma.problem.findMany).not.toHaveBeenCalled();
  });

  it('rejects a malformed match duration before authentication or database access', async () => {
    const response = await request(app)
      .post('/api/matches/create')
      .send({ durationSeconds: 900.5 });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'body.durationSeconds', message: expect.any(String) }),
    ]));
    expect(prisma.match.create).not.toHaveBeenCalled();
  });

  it('rejects invalid problem-run bodies with field errors', async () => {
    const response = await request(app)
      .post('/api/problems/two-sum/run')
      .send({ language: 'brainfuck' });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'body.code', message: expect.any(String) }),
      expect.objectContaining({ field: 'body.language', message: expect.any(String) }),
    ]));
    expect(prisma.problem.findUnique).not.toHaveBeenCalled();
  });

  it('preserves the successful problem-list response shape', async () => {
    const problem = { id: 'problem-1', slug: 'two-sum', difficulty: 'Easy' };
    vi.mocked(prisma.problem.findMany).mockResolvedValue([problem] as never);

    const response = await request(app).get('/api/problems?difficulty=Easy');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, count: 1, data: [problem] });
    expect(prisma.problem.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { difficulty: 'Easy' },
    }));
  });
});
