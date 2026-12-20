import { randomBytes } from 'node:crypto';
import { Router, type CookieOptions, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { requireSandboxedLanguage } from '../middlewares/requireSandboxedLanguage';
import { validateRequest } from '../middlewares/validateRequest';
import { calculateCompositeScore, getRatingTier } from '../services/rating.service';
import { evaluateSubmission, type TestCase } from '../services/judge.service';
import { JudgeQueueFullError, judgeQueue } from '../services/judge.queue';
import {
  createMatchBodySchema,
  emptyObjectSchema,
  loginBodySchema,
  matchCodeParamsSchema,
  matchListQuerySchema,
  problemListQuerySchema,
  problemSlugParamsSchema,
  registerBodySchema,
  runProblemBodySchema,
  submitMatchBodySchema,
  syncProfileBodySchema,
  usernameParamsSchema,
} from '../validation/requestSchemas';
import {
  createPrototypeId,
  demoAccount,
  prototypeState,
  type PrototypeMatch,
  type PrototypeProfile,
  type PrototypeProblem,
  type PrototypeSubmission,
  type PrototypeUser,
} from './state';

const AUTH_COOKIE_NAME = 'codearena_token';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TTL = '7d';
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const router = Router();

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/api',
  maxAge: SESSION_TTL_MS,
};

function issueAuthCookie(res: Response, userId: string): void {
  if (!env.JWT_SECRET) throw new Error('JWT_SECRET is required for prototype authentication.');
  const token = jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: SESSION_TTL });
  res.cookie(AUTH_COOKIE_NAME, token, cookieOptions);
}

function authenticatedPrototypeUser(req: Request): PrototypeUser | null {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof token !== 'string' || !token || !env.JWT_SECRET) return null;

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string') return null;
    return prototypeState.users.find((user) => user.id === decoded.sub) ?? null;
  } catch {
    return null;
  }
}

function requirePrototypeAuth(req: Request, res: Response, next: NextFunction): void {
  const user = authenticatedPrototypeUser(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  req.user = { id: user.id, username: user.username, email: user.email };
  res.locals.prototypeUser = user;
  next();
}

function getSignedInUser(res: Response): PrototypeUser {
  return res.locals.prototypeUser as PrototypeUser;
}

function publicIdentity(user: PrototypeUser) {
  return { id: user.id, username: user.username, email: user.email };
}

function publicProfile(user: PrototypeUser) {
  return user.profile ? { ...user.profile } : null;
}

function publicUser(user: PrototypeUser, withSubmissions = false) {
  const result = {
    id: user.id,
    username: user.username,
    name: user.name,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    arenaRating: user.arenaRating,
    ratingTier: user.ratingTier,
    wins: user.wins,
    losses: user.losses,
    draws: user.draws,
    streak: user.streak,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    profile: publicProfile(user),
  };

  if (!withSubmissions) return result;
  return {
    ...result,
    submissions: prototypeState.submissions
      .filter((submission) => submission.userId === user.id)
      .filter((submission) => !submission.matchId || prototypeState.matches.find((match) => match.id === submission.matchId)?.status === 'COMPLETED')
      .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime())
      .slice(0, 10)
      .map(publicSubmission),
  };
}

function publicProblem(problem: PrototypeProblem) {
  return {
    id: problem.id,
    title: problem.title,
    slug: problem.slug,
    difficulty: problem.difficulty,
    category: problem.category,
    description: problem.description,
    starterCode: problem.starterCode,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitMb: problem.memoryLimitMb,
    acceptanceRate: problem.acceptanceRate,
    createdAt: problem.createdAt,
    _count: {
      submissions: prototypeState.submissions.filter((submission) => submission.problemId === problem.id).length,
    },
  };
}

function matchPlayer(userId: string | null) {
  if (!userId) return null;
  const user = prototypeState.users.find((candidate) => candidate.id === userId);
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    avatarUrl: user.avatarUrl,
    arenaRating: user.arenaRating,
    ratingTier: user.ratingTier,
  };
}

function publicSubmission(submission: PrototypeSubmission) {
  const user = prototypeState.users.find((candidate) => candidate.id === submission.userId);
  const problem = prototypeState.problems.find((candidate) => candidate.id === submission.problemId);
  return {
    id: submission.id,
    matchId: submission.matchId,
    userId: submission.userId,
    problemId: submission.problemId,
    language: submission.language,
    status: submission.status,
    passedCount: submission.passedCount,
    totalCount: submission.totalCount,
    runtimeMs: submission.runtimeMs,
    submittedAt: submission.submittedAt,
    user: user ? { id: user.id, username: user.username, avatarUrl: user.avatarUrl } : undefined,
    problem: problem ? publicProblem(problem) : undefined,
  };
}

function publicMatch(match: PrototypeMatch) {
  const problem = prototypeState.problems.find((candidate) => candidate.id === match.problemId);
  const submissions = prototypeState.submissions
    .filter((submission) => submission.matchId === match.id)
    .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime());

  return {
    ...match,
    player1: matchPlayer(match.player1Id),
    player2: matchPlayer(match.player2Id),
    problem: problem ? publicProblem(problem) : null,
    submissions: match.status === 'COMPLETED' ? submissions.map(publicSubmission) : [],
    _count: { submissions: submissions.length },
  };
}

function findProblem(slug: string): PrototypeProblem | undefined {
  return prototypeState.problems.find((problem) => problem.slug === slug);
}

function createRoomCode(): string {
  const bytes = randomBytes(12);
  let suffix = '';
  for (const byte of bytes) suffix += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
  return `AR-${suffix}`;
}

function newProfile(userId: string): PrototypeProfile {
  return {
    id: createPrototypeId(),
    userId,
    leetcodeUsername: null,
    leetcodeRating: 0,
    leetcodeSolved: 0,
    leetcodeEasy: 0,
    leetcodeMedium: 0,
    leetcodeHard: 0,
    codeforcesHandle: null,
    codeforcesRating: 0,
    codeforcesRank: null,
    codeforcesMaxRating: 0,
    codechefHandle: null,
    codechefRating: 0,
    codechefStars: null,
    compositeScore: 1200,
    lastSyncedAt: null,
  };
}

router.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: 'prototype',
    storage: 'in-memory',
  });
});

router.post('/auth/register', validateRequest({ body: registerBodySchema, query: emptyObjectSchema }), async (req: Request, res: Response) => {
  const { username, email, password } = req.body as { username: string; email: string; password: string };
  const normalizedEmail = email.toLowerCase();
  const usernameExists = prototypeState.users.some((user) => user.username.toLowerCase() === username.toLowerCase());
  const emailExists = prototypeState.users.some((user) => user.email.toLowerCase() === normalizedEmail);
  if (usernameExists || emailExists) {
    res.status(409).json({ success: false, message: 'Username or email is already registered.' });
    return;
  }

  const now = new Date();
  const user: PrototypeUser = {
    id: createPrototypeId(),
    username,
    email: normalizedEmail,
    passwordHash: await bcrypt.hash(password, 10),
    name: null,
    avatarUrl: null,
    bio: null,
    arenaRating: 1200,
    ratingTier: 'Apprentice',
    wins: 0,
    losses: 0,
    draws: 0,
    streak: 0,
    createdAt: now,
    updatedAt: now,
    profile: null,
  };
  prototypeState.users.push(user);
  issueAuthCookie(res, user.id);
  res.status(201).json({ success: true, message: 'Prototype account created', data: publicIdentity(user) });
});

router.post('/auth/login', validateRequest({ body: loginBodySchema, query: emptyObjectSchema }), async (req: Request, res: Response) => {
  const { identifier, username, password } = req.body as { identifier?: string; username?: string; password: string };
  const loginId = (identifier || username || '').trim();
  const user = prototypeState.users.find((candidate) => (
    loginId.includes('@')
      ? candidate.email.toLowerCase() === loginId.toLowerCase()
      : candidate.username.toLowerCase() === loginId.toLowerCase()
  ));
  const matches = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !matches) {
    res.status(401).json({ success: false, message: 'Invalid credentials.' });
    return;
  }

  issueAuthCookie(res, user.id);
  res.status(200).json({ success: true, message: 'Signed in', data: publicIdentity(user) });
});

router.get('/auth/me', requirePrototypeAuth, (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: publicIdentity(getSignedInUser(res)) });
});

router.post('/auth/logout', validateRequest({ body: emptyObjectSchema, query: emptyObjectSchema }), (_req: Request, res: Response) => {
  res.clearCookie(AUTH_COOKIE_NAME, cookieOptions);
  res.status(200).json({ success: true, message: 'Signed out' });
});

router.get('/users', validateRequest({ query: emptyObjectSchema }), (_req: Request, res: Response) => {
  const users = prototypeState.users
    .slice()
    .sort((left, right) => right.arenaRating - left.arenaRating)
    .slice(0, 50)
    .map((user) => publicUser(user));
  res.status(200).json({ success: true, count: users.length, data: users });
});

router.get('/users/:username', validateRequest({ params: usernameParamsSchema, query: emptyObjectSchema }), (req: Request, res: Response) => {
  const { username } = req.params;
  const user = prototypeState.users.find((candidate) => candidate.username.toLowerCase() === username.toLowerCase());
  if (!user) {
    res.status(404).json({ success: false, message: `User '${username}' not found` });
    return;
  }
  res.status(200).json({ success: true, data: publicUser(user, true) });
});

router.post('/users/sync-profile', validateRequest({ body: syncProfileBodySchema, query: emptyObjectSchema }), requirePrototypeAuth, (req: Request, res: Response) => {
  const user = getSignedInUser(res);
  const body = req.body as {
    leetcodeUsername?: string;
    codeforcesHandle?: string;
    codechefHandle?: string;
    leetcodeRating?: number;
    leetcodeSolved?: number;
    codeforcesRating?: number;
    codechefRating?: number;
  };
  const profile = user.profile ?? newProfile(user.id);
  profile.leetcodeUsername = body.leetcodeUsername ?? profile.leetcodeUsername;
  profile.leetcodeRating = body.leetcodeRating ?? profile.leetcodeRating;
  profile.leetcodeSolved = body.leetcodeSolved ?? profile.leetcodeSolved;
  profile.codeforcesHandle = body.codeforcesHandle ?? profile.codeforcesHandle;
  profile.codeforcesRating = body.codeforcesRating ?? profile.codeforcesRating;
  profile.codechefHandle = body.codechefHandle ?? profile.codechefHandle;
  profile.codechefRating = body.codechefRating ?? profile.codechefRating;
  profile.compositeScore = calculateCompositeScore(
    profile.leetcodeRating,
    profile.codeforcesRating,
    profile.codechefRating,
  );
  profile.lastSyncedAt = new Date();
  user.profile = profile;
  user.arenaRating = profile.compositeScore;
  user.ratingTier = getRatingTier(profile.compositeScore);
  user.updatedAt = new Date();

  res.status(200).json({
    success: true,
    message: 'Prototype profile updated. Platform values are stored only in memory.',
    data: publicUser(user),
  });
});

router.get('/problems', validateRequest({ query: problemListQuerySchema }), (req: Request, res: Response) => {
  const query = res.locals.validatedQuery as { difficulty?: string; category?: string; search?: string };
  const search = query.search?.toLowerCase();
  const problems = prototypeState.problems
    .filter((problem) => !query.difficulty || query.difficulty === 'All' || problem.difficulty === query.difficulty)
    .filter((problem) => !query.category || query.category === 'All' || problem.category === query.category)
    .filter((problem) => !search || `${problem.title} ${problem.description}`.toLowerCase().includes(search))
    .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
    .map(publicProblem);
  res.status(200).json({ success: true, count: problems.length, data: problems });
});

router.get('/problems/:slug', validateRequest({ params: problemSlugParamsSchema, query: emptyObjectSchema }), (req: Request, res: Response) => {
  const problem = findProblem(req.params.slug);
  if (!problem) {
    res.status(404).json({ success: false, message: `Problem '${req.params.slug}' not found` });
    return;
  }
  res.status(200).json({ success: true, data: publicProblem(problem) });
});

router.post('/problems/:slug/run', validateRequest({ params: problemSlugParamsSchema, body: runProblemBodySchema, query: emptyObjectSchema }), requirePrototypeAuth, requireSandboxedLanguage, async (req: Request, res: Response, next: NextFunction) => {
  const problem = findProblem(req.params.slug);
  if (!problem) {
    res.status(404).json({ success: false, message: `Problem '${req.params.slug}' not found` });
    return;
  }

  try {
    const testCases = JSON.parse(problem.testCases) as TestCase[];
    const { code, language = 'javascript' } = req.body as { code: string; language?: string };
    const verdict = await judgeQueue.enqueue(() => evaluateSubmission(
      code,
      testCases,
      problem.functionName,
      language,
      { unorderedArrays: problem.unorderedArrays, floatTolerance: problem.floatTolerance },
      problem.signature,
    ));
    res.status(200).json({ success: true, verdict });
  } catch (error) {
    if (error instanceof JudgeQueueFullError) {
      res.set('Retry-After', '1').status(429).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.get('/matches', validateRequest({ query: matchListQuerySchema }), (req: Request, res: Response) => {
  const { status } = res.locals.validatedQuery as { status?: string };
  const matches = prototypeState.matches
    .filter((match) => !status || status === 'All' || match.status === status)
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .slice(0, 30)
    .map(publicMatch);
  res.status(200).json({ success: true, count: matches.length, data: matches });
});

router.get('/matches/:code', validateRequest({ params: matchCodeParamsSchema, query: emptyObjectSchema }), (req: Request, res: Response) => {
  const match = prototypeState.matches.find((candidate) => candidate.code === req.params.code);
  if (!match) {
    res.status(404).json({ success: false, message: `Match '${req.params.code}' not found` });
    return;
  }
  res.status(200).json({ success: true, data: publicMatch(match) });
});

router.post('/matches/create', validateRequest({ body: createMatchBodySchema, query: emptyObjectSchema }), requirePrototypeAuth, (req: Request, res: Response) => {
  const user = getSignedInUser(res);
  const body = req.body as { problemId?: string; durationSeconds?: number };
  const problem = body.problemId
    ? prototypeState.problems.find((candidate) => candidate.id === body.problemId)
    : prototypeState.problems[0];
  if (!problem) {
    res.status(400).json({ success: false, message: 'No problem available to start a match.' });
    return;
  }

  const match: PrototypeMatch = {
    id: createPrototypeId(),
    code: createRoomCode(),
    player1Id: user.id,
    player2Id: null,
    problemId: problem.id,
    status: 'WAITING',
    winnerId: null,
    player1Score: 0,
    player2Score: 0,
    startedAt: null,
    endedAt: null,
    durationSeconds: body.durationSeconds ?? 900,
    createdAt: new Date(),
  };
  prototypeState.matches.push(match);
  res.status(201).json({ success: true, message: 'Prototype arena room created', data: publicMatch(match) });
});

router.post('/matches/:code/join', validateRequest({ params: matchCodeParamsSchema, body: emptyObjectSchema, query: emptyObjectSchema }), requirePrototypeAuth, (req: Request, res: Response) => {
  const user = getSignedInUser(res);
  const match = prototypeState.matches.find((candidate) => candidate.code === req.params.code);
  if (!match) {
    res.status(404).json({ success: false, message: 'Match not found.' });
    return;
  }
  if (match.player1Id === user.id) {
    res.status(409).json({ success: false, message: 'The host cannot join their own room as an opponent.' });
    return;
  }
  if (match.status !== 'WAITING' || match.player2Id) {
    res.status(409).json({ success: false, message: 'Only an open waiting room can be joined.' });
    return;
  }

  match.player2Id = user.id;
  match.status = 'IN_PROGRESS';
  match.startedAt = new Date();
  res.status(200).json({ success: true, message: 'Joined prototype match', data: publicMatch(match) });
});

router.post('/matches/:code/submit', validateRequest({ params: matchCodeParamsSchema, body: submitMatchBodySchema, query: emptyObjectSchema }), requirePrototypeAuth, requireSandboxedLanguage, async (req: Request, res: Response, next: NextFunction) => {
  const user = getSignedInUser(res);
  const match = prototypeState.matches.find((candidate) => candidate.code === req.params.code);
  if (!match) {
    res.status(404).json({ success: false, message: 'Match not found.' });
    return;
  }
  if (match.player1Id !== user.id && match.player2Id !== user.id) {
    res.status(403).json({ success: false, message: 'Only match participants may submit code.' });
    return;
  }
  if (match.status !== 'IN_PROGRESS') {
    res.status(409).json({ success: false, message: 'Match is not in progress.' });
    return;
  }

  const problem = prototypeState.problems.find((candidate) => candidate.id === match.problemId);
  if (!problem) {
    res.status(404).json({ success: false, message: 'Match problem not found.' });
    return;
  }

  try {
    const { codeContent, language = 'javascript' } = req.body as { codeContent: string; language?: string };
    const testCases = JSON.parse(problem.testCases) as TestCase[];
    const verdict = await judgeQueue.enqueue(() => evaluateSubmission(
      codeContent,
      testCases,
      problem.functionName,
      language,
      { unorderedArrays: problem.unorderedArrays, floatTolerance: problem.floatTolerance },
      problem.signature,
    ));
    const submission: PrototypeSubmission = {
      id: createPrototypeId(),
      matchId: match.id,
      userId: user.id,
      problemId: problem.id,
      language,
      code: codeContent,
      status: verdict.status,
      passedCount: verdict.passedCount,
      totalCount: verdict.totalCount,
      runtimeMs: verdict.runtimeMs,
      submittedAt: new Date(),
    };
    prototypeState.submissions.push(submission);

    if (verdict.status === 'ACCEPTED') {
      match.status = 'COMPLETED';
      match.winnerId = user.id;
      match.endedAt = new Date();
      const score = Math.round(100 * (verdict.passedCount / Math.max(verdict.totalCount, 1)));
      if (user.id === match.player1Id) match.player1Score = score;
      else match.player2Score = score;
      user.wins += 1;
      user.streak += 1;
      user.arenaRating += 25;
      user.ratingTier = getRatingTier(user.arenaRating);
      user.updatedAt = new Date();
    }

    res.status(200).json({
      success: true,
      verdict,
      submission: publicSubmission(submission),
      match: publicMatch(match),
    });
  } catch (error) {
    if (error instanceof JudgeQueueFullError) {
      res.set('Retry-After', '1').status(429).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

export const prototypeApiRouter = router;
export { demoAccount };
