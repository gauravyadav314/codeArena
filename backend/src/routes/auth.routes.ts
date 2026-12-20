import { Router, type CookieOptions, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { AUTH_COOKIE_NAME, requireAuth } from '../middlewares/requireAuth';
import { validateRequest } from '../middlewares/validateRequest';
import { emptyObjectSchema, loginBodySchema, registerBodySchema } from '../validation/requestSchemas';

const router = Router();
const AUTH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const AUTH_TOKEN_TTL = '7d';
const BCRYPT_ROUNDS = 12;

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/api',
  maxAge: AUTH_TOKEN_TTL_MS,
};

function issueAuthCookie(res: Response, userId: string): void {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be configured before authentication can be used.');
  }

  const token = jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: AUTH_TOKEN_TTL });
  res.cookie(AUTH_COOKIE_NAME, token, cookieOptions);
}

function publicUser(user: { id: string; username: string; email: string }) {
  return { id: user.id, username: user.username, email: user.email };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

router.get('/me', requireAuth, (req: Request, res: Response) => {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  res.status(200).json({ success: true, data: publicUser(req.user) });
});

router.post('/register', validateRequest({ body: registerBodySchema, query: emptyObjectSchema }), async (req: Request, res: Response, next: NextFunction) => {
  const { username, email, password } = req.body ?? {};
  if (
    typeof username !== 'string' || !/^[A-Za-z0-9_]{3,30}$/.test(username) ||
    typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== 'string' || password.length < 8 || password.length > 128
  ) {
    res.status(400).json({
      success: false,
      message: 'Provide a 3–30 character username, valid email, and password of 8–128 characters.',
    });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await prisma.user.create({
      data: {
        username,
        email: email.toLowerCase(),
        passwordHash,
      },
      select: { id: true, username: true, email: true },
    });

    issueAuthCookie(res, user.id);
    res.status(201).json({ success: true, message: 'Account created', data: publicUser(user) });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      res.status(409).json({ success: false, message: 'Username or email is already registered.' });
      return;
    }
    next(error);
  }
});

router.post('/login', validateRequest({ body: loginBodySchema, query: emptyObjectSchema }), async (req: Request, res: Response, next: NextFunction) => {
  const identifier = typeof req.body?.identifier === 'string'
    ? req.body.identifier.trim()
    : typeof req.body?.username === 'string'
      ? req.body.username.trim()
      : '';
  const { password } = req.body ?? {};

  if (!identifier || typeof password !== 'string' || password.length === 0) {
    res.status(400).json({ success: false, message: 'Username or email and password are required.' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: identifier.includes('@')
        ? { email: identifier.toLowerCase() }
        : { username: identifier },
      select: { id: true, username: true, email: true, passwordHash: true },
    });

    const passwordMatches = user?.passwordHash
      ? await bcrypt.compare(password, user.passwordHash)
      : false;
    if (!user || !passwordMatches) {
      res.status(401).json({ success: false, message: 'Invalid credentials.' });
      return;
    }

    issueAuthCookie(res, user.id);
    res.status(200).json({ success: true, message: 'Signed in', data: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', validateRequest({ body: emptyObjectSchema, query: emptyObjectSchema }), requireAuth, (_req: Request, res: Response) => {
  res.clearCookie(AUTH_COOKIE_NAME, cookieOptions);
  res.status(200).json({ success: true, message: 'Signed out' });
});

export const authRoutes = router;
