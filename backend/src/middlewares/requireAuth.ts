import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/prisma';

export const AUTH_COOKIE_NAME = 'codearena_token';

function rejectAuthentication(res: Response): void {
  res.status(401).json({ success: false, message: 'Authentication required' });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof token !== 'string' || token.length === 0 || env.JWT_SECRET.length === 0) {
    rejectAuthentication(res);
    return;
  }

  let subject: string | undefined;
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded !== 'string' && typeof decoded.sub === 'string') {
      subject = decoded.sub;
    }
  } catch {
    rejectAuthentication(res);
    return;
  }

  if (!subject) {
    rejectAuthentication(res);
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: subject },
      select: { id: true, username: true, email: true },
    });

    if (!user) {
      rejectAuthentication(res);
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
