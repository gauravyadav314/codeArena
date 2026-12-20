import { randomBytes } from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { evaluateSubmission, TestCase } from '../services/judge.service';
import { JudgeQueueFullError, judgeQueue } from '../services/judge.queue';
import { matchPlayerSelect } from '../services/public-user';
import { publicProblemSelect, toPublicProblem, type PublicProblem } from '../services/public-problem';
import { requireAuth } from '../middlewares/requireAuth';
import { requireSandboxedLanguage } from '../middlewares/requireSandboxedLanguage';
import { validateRequest } from '../middlewares/validateRequest';
import {
  createMatchBodySchema,
  emptyObjectSchema,
  matchCodeParamsSchema,
  matchListQuerySchema,
  submitMatchBodySchema,
} from '../validation/requestSchemas';

const router = Router();

class MatchNotActiveError extends Error {
  constructor() {
    super('Match is no longer in progress.');
  }
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RANDOM_LENGTH = 12;
const ROOM_CODE_CREATE_ATTEMPTS = 5;

type MatchPlayerResponse = {
  id: string;
  username: string;
  name: string | null;
  avatarUrl: string | null;
  arenaRating: number;
  ratingTier: string;
};

type PublicMatchSubmission = {
  id: string;
  matchId: string | null;
  userId: string;
  problemId: string;
  language: string;
  status: string;
  passedCount: number;
  totalCount: number;
  runtimeMs: number;
  submittedAt: Date;
  user: Pick<MatchPlayerResponse, 'id' | 'username' | 'avatarUrl'>;
};

type PublicSubmissionSummary = Omit<PublicMatchSubmission, 'user'>;

type PublicMatchRecord = {
  id: string;
  code: string;
  player1Id: string;
  player1: MatchPlayerResponse | null;
  player2Id: string | null;
  player2: MatchPlayerResponse | null;
  problemId: string;
  problem: PublicProblem;
  status: string;
  winnerId: string | null;
  player1Score: number;
  player2Score: number;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number;
  createdAt: Date;
  submissions?: PublicMatchSubmission[];
};

const publicMatchSubmissionSelect = {
  id: true,
  matchId: true,
  userId: true,
  problemId: true,
  language: true,
  status: true,
  passedCount: true,
  totalCount: true,
  runtimeMs: true,
  submittedAt: true,
  user: { select: { id: true, username: true, avatarUrl: true } },
} as const;

function toPublicMatchPlayer(player: MatchPlayerResponse | null): MatchPlayerResponse | null {
  if (!player) return null;
  return {
    id: player.id,
    username: player.username,
    name: player.name,
    avatarUrl: player.avatarUrl,
    arenaRating: player.arenaRating,
    ratingTier: player.ratingTier,
  };
}

function toPublicMatchSubmission(submission: PublicMatchSubmission): PublicMatchSubmission {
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
    user: {
      id: submission.user.id,
      username: submission.user.username,
      avatarUrl: submission.user.avatarUrl,
    },
  };
}

function toPublicSubmissionSummary(submission: PublicSubmissionSummary): PublicSubmissionSummary {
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
  };
}

function toPublicMatch(match: PublicMatchRecord) {
  return {
    id: match.id,
    code: match.code,
    player1Id: match.player1Id,
    player1: toPublicMatchPlayer(match.player1),
    player2Id: match.player2Id,
    player2: toPublicMatchPlayer(match.player2),
    problemId: match.problemId,
    problem: toPublicProblem(match.problem),
    status: match.status,
    winnerId: match.winnerId,
    player1Score: match.player1Score,
    player2Score: match.player2Score,
    startedAt: match.startedAt,
    endedAt: match.endedAt,
    durationSeconds: match.durationSeconds,
    createdAt: match.createdAt,
    ...(match.submissions
      ? { submissions: match.submissions.map(toPublicMatchSubmission) }
      : {}),
  };
}

function generateRoomCode(): string {
  const bytes = randomBytes(ROOM_CODE_RANDOM_LENGTH);
  let suffix = '';
  for (const byte of bytes) suffix += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
  return `AR-${suffix}`;
}

function isCodeUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'P2002') {
    return false;
  }
  if (!('meta' in error) || typeof error.meta !== 'object' || error.meta === null || !('target' in error.meta)) {
    return true;
  }
  const target = error.meta.target;
  if (Array.isArray(target)) return target.includes('code');
  return typeof target === 'string' && target.toLowerCase().includes('code');
}

// GET /api/matches - List all matches
router.get('/', validateRequest({ query: matchListQuerySchema }), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { status } = res.locals.validatedQuery;
    const where: any = {};
    if (status && typeof status === 'string' && status !== 'All') {
      where.status = status;
    }

    const matches = await prisma.match.findMany({
      where,
      include: {
        player1: { select: matchPlayerSelect },
        player2: { select: matchPlayerSelect },
        problem: {
          select: { id: true, title: true, slug: true, difficulty: true, category: true },
        },
        _count: {
          select: { submissions: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    res.status(200).json({ success: true, count: matches.length, data: matches });
  } catch (error) {
    next(error);
  }
});

// GET /api/matches/:code - Get single match details
router.get('/:code', validateRequest({ params: matchCodeParamsSchema, query: emptyObjectSchema }), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { code } = req.params;
    const match = await prisma.match.findUnique({
      where: { code },
      include: {
        player1: { select: matchPlayerSelect },
        player2: { select: matchPlayerSelect },
        problem: { select: publicProblemSelect },
        submissions: {
          select: publicMatchSubmissionSelect,
          orderBy: { submittedAt: 'desc' },
        },
      },
    });

    if (!match) {
      res.status(404).json({ success: false, message: `Match '${code}' not found` });
      return;
    }

    const responseMatch = toPublicMatch({
      ...match,
      submissions: match.status === 'COMPLETED' ? match.submissions : [],
    });
    res.status(200).json({ success: true, data: responseMatch });
  } catch (error) {
    next(error);
  }
});

// POST /api/matches/create - Create a new 1v1 match room
router.post('/create', validateRequest({ body: createMatchBodySchema, query: emptyObjectSchema }), requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { problemId } = req.body ?? {};
    const host = req.user;

    if (!host) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const requestedDuration = req.body?.durationSeconds;
    if (
      requestedDuration !== undefined &&
      (!Number.isInteger(requestedDuration) || requestedDuration < 60 || requestedDuration > 3600)
    ) {
      res.status(400).json({ success: false, message: 'durationSeconds must be an integer from 60 through 3600.' });
      return;
    }
    const duration = requestedDuration === undefined ? 900 : requestedDuration;

    // Find problem or pick first one
    const problem = problemId
      ? await prisma.problem.findUnique({ where: { id: problemId } })
      : await prisma.problem.findFirst();

    if (!problem) {
      res.status(400).json({ success: false, message: 'No problem available to start match' });
      return;
    }

    for (let attempt = 0; attempt < ROOM_CODE_CREATE_ATTEMPTS; attempt += 1) {
      try {
        const match = await prisma.match.create({
          data: {
            code: generateRoomCode(),
            player1Id: host.id,
            problemId: problem.id,
            status: 'WAITING',
            durationSeconds: duration,
          },
          include: {
            player1: { select: matchPlayerSelect },
            player2: { select: matchPlayerSelect },
            problem: { select: publicProblemSelect },
          },
        });

        res.status(201).json({ success: true, message: 'Arena room created', data: toPublicMatch(match) });
        return;
      } catch (error) {
        if (!isCodeUniqueConflict(error)) throw error;
        if (attempt === ROOM_CODE_CREATE_ATTEMPTS - 1) {
          res.status(503).json({ success: false, message: 'Unable to allocate a unique room code. Please try again.' });
          return;
        }
      }
    }
  } catch (error) {
    next(error);
  }
});

// POST /api/matches/:code/join - Join as Player 2
router.post('/:code/join', validateRequest({ params: matchCodeParamsSchema, body: emptyObjectSchema, query: emptyObjectSchema }), requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { code } = req.params;
    const player2 = req.user;

    if (!player2) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const match = await prisma.match.findUnique({ where: { code } });
    if (!match) {
      res.status(404).json({ success: false, message: 'Match not found' });
      return;
    }

    if (match.player1Id === player2.id) {
      res.status(409).json({ success: false, message: 'The host cannot join their own room as an opponent.' });
      return;
    }

    if (match.status !== 'WAITING') {
      res.status(409).json({ success: false, message: 'Only waiting rooms can be joined.' });
      return;
    }

    if (match.player2Id) {
      res.status(409).json({ success: false, message: 'Match already has 2 players' });
      return;
    }

    const claim = await prisma.match.updateMany({
      where: { code, status: 'WAITING', player2Id: null },
      data: {
        player2Id: player2.id,
        status: 'IN_PROGRESS',
        startedAt: new Date(),
      },
    });

    if (claim.count !== 1) {
      res.status(409).json({ success: false, message: 'This room is no longer available to join.' });
      return;
    }

    const updatedMatch = await prisma.match.findUnique({
      where: { code },
      include: {
        player1: { select: matchPlayerSelect },
        player2: { select: matchPlayerSelect },
        problem: { select: publicProblemSelect },
      },
    });

    if (!updatedMatch) {
      res.status(404).json({ success: false, message: 'Match not found' });
      return;
    }

    res.status(200).json({ success: true, message: 'Player joined match', data: toPublicMatch(updatedMatch) });
  } catch (error) {
    next(error);
  }
});

// POST /api/matches/:code/submit - Submit code and evaluate test cases
router.post('/:code/submit', validateRequest({ params: matchCodeParamsSchema, body: submitMatchBodySchema, query: emptyObjectSchema }), requireAuth, requireSandboxedLanguage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { code } = req.params;
    const { codeContent, language = 'javascript' } = req.body;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const match = await prisma.match.findUnique({
      where: { code },
      include: {
        problem: true,
        player1: { select: matchPlayerSelect },
        player2: { select: matchPlayerSelect },
      },
    });

    if (!match) {
      res.status(404).json({ success: false, message: 'Match not found' });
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

    let parsedTestCases: TestCase[] = [];
    try {
      parsedTestCases = JSON.parse(match.problem.testCases);
    } catch {
      parsedTestCases = [];
    }

    const verdict = await judgeQueue.enqueue(() => evaluateSubmission(codeContent, parsedTestCases, undefined, language, {
      unorderedArrays: match.problem.unorderedArrays,
      floatTolerance: match.problem.floatTolerance,
    }, match.problem.signature));
    const result = await prisma.$transaction(async (transaction: Prisma.TransactionClient) => {
      const currentMatch = await transaction.match.findUnique({
        where: { id: match.id },
        select: { status: true },
      });
      if (!currentMatch || currentMatch.status !== 'IN_PROGRESS') {
        throw new MatchNotActiveError();
      }

      const submission = await transaction.submission.create({
        data: {
          matchId: match.id,
          userId: user.id,
          problemId: match.problemId,
          language,
          code: codeContent,
          status: verdict.status,
          passedCount: verdict.passedCount,
          totalCount: verdict.totalCount,
          runtimeMs: verdict.runtimeMs,
        },
      });

      if (verdict.status !== 'ACCEPTED') {
        return { submission, match };
      }

      const isPlayer1 = match.player1Id === user.id;
      const scoreGain = Math.round(100 * (verdict.passedCount / Math.max(verdict.totalCount, 1)));
      const completion = await transaction.match.updateMany({
        where: { id: match.id, status: 'IN_PROGRESS' },
        data: {
          status: 'COMPLETED',
          winnerId: user.id,
          endedAt: new Date(),
          ...(isPlayer1 ? { player1Score: scoreGain } : { player2Score: scoreGain }),
        },
      });

      if (completion.count !== 1) {
        throw new MatchNotActiveError();
      }

      await transaction.user.update({
        where: { id: user.id },
        data: {
          wins: { increment: 1 },
          streak: { increment: 1 },
          arenaRating: { increment: 25 },
        },
      });

      const completedMatch = await transaction.match.findUnique({
        where: { id: match.id },
        include: {
          problem: true,
          player1: { select: matchPlayerSelect },
          player2: { select: matchPlayerSelect },
        },
      });
      if (!completedMatch) throw new MatchNotActiveError();
      return { submission, match: completedMatch };
    });

    res.status(200).json({
      success: true,
      verdict,
      submission: toPublicSubmissionSummary(result.submission),
      match: toPublicMatch(result.match),
    });
  } catch (error) {
    if (error instanceof MatchNotActiveError) {
      res.status(409).json({ success: false, message: 'Match is no longer in progress.' });
      return;
    }
    if (error instanceof JudgeQueueFullError) {
      res.set('Retry-After', '1').status(429).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

export const matchRoutes = router;
