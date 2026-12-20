import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { AUTH_COOKIE_NAME } from '../src/middlewares/requireAuth';
import { prisma } from '../src/config/prisma';

vi.mock('../src/config/prisma', () => ({
  prisma: {
    user: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    match: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    problem: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn() },
    submission: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const app = createApp();

describe('GET /api/auth/me', () => {
  beforeEach(() => vi.clearAllMocks());

  it('restores the current account from its httpOnly auth cookie', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      username: 'alice',
      email: 'alice@example.com',
    } as never);
    const token = jwt.sign({ sub: 'user-1' }, env.JWT_SECRET);

    const response = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: { id: 'user-1', username: 'alice', email: 'alice@example.com' },
    });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, username: true, email: true },
    });
  });
});
