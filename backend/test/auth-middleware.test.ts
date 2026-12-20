import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { AUTH_COOKIE_NAME, requireAuth } from '../src/middlewares/requireAuth';

vi.mock('../src/config/prisma', () => ({
  prisma: { user: { findUnique: vi.fn() } },
}));

function makeRequest(token?: string): Request {
  return { cookies: token ? { [AUTH_COOKIE_NAME]: token } : {} } as unknown as Request;
}

function makeResponse() {
  const response = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return response as unknown as Response & typeof response;
}

describe('requireAuth', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads the authenticated user from the verified JWT subject', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'user-1', username: 'alice', email: 'alice@example.com' } as never);
    const token = jwt.sign({ sub: 'user-1' }, env.JWT_SECRET);
    const request = makeRequest(token);
    const response = makeResponse();
    const next = vi.fn<NextFunction>();

    await requireAuth(request, response, next);

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, username: true, email: true },
    });
    expect(request.user).toEqual({ id: 'user-1', username: 'alice', email: 'alice@example.com' });
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejects requests without a valid authentication cookie', async () => {
    const request = makeRequest();
    const response = makeResponse();
    const next = vi.fn<NextFunction>();

    await requireAuth(request, response, next);

    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith({ success: false, message: 'Authentication required' });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});
