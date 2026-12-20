import { z } from 'zod';

export const emptyObjectSchema = z.object({}).strict();

export const languageSchema = z.enum([
  'javascript', 'js', 'typescript', 'ts', 'python', 'py', 'cpp', 'c++', 'java',
]);

export const matchCodeParamsSchema = z.object({
  code: z.string().min(8).max(64).regex(/^[A-Za-z0-9-]+$/, 'Room code may contain only letters, numbers, and hyphens.'),
}).strict();

export const matchListQuerySchema = z.object({
  status: z.enum(['All', 'WAITING', 'IN_PROGRESS', 'COMPLETED', 'DRAW']).optional(),
}).strict();

export const createMatchBodySchema = z.object({
  problemId: z.string().trim().min(1).max(100).optional(),
  durationSeconds: z.number().int().min(60).max(3600).optional(),
}).strict();

export const submitMatchBodySchema = z.object({
  codeContent: z.string().min(1).max(200_000),
  language: languageSchema.optional(),
}).strict();

export const problemListQuerySchema = z.object({
  difficulty: z.enum(['All', 'Easy', 'Medium', 'Hard']).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  search: z.string().max(200).optional(),
}).strict();

export const problemSlugParamsSchema = z.object({
  slug: z.string().min(1).max(120).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
}).strict();

export const runProblemBodySchema = z.object({
  code: z.string().min(1).max(200_000),
  language: languageSchema.optional(),
}).strict();

export const usernameParamsSchema = z.object({
  username: z.string().min(1).max(64).regex(/^[A-Za-z0-9_]+$/),
}).strict();

export const registerBodySchema = z.object({
  username: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_]+$/),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
}).strict();

export const loginBodySchema = z.object({
  identifier: z.string().trim().min(1).max(254).optional(),
  username: z.string().trim().min(1).max(64).optional(),
  password: z.string().min(1).max(128),
}).strict().superRefine((value, context) => {
  if (!value.identifier && !value.username) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['identifier'],
      message: 'Username or email is required.',
    });
  }
});

const profileHandleSchema = z.string().trim().max(100).optional();
const ratingSchema = z.number().int().min(0).max(1_000_000).optional();

export const syncProfileBodySchema = z.object({
  leetcodeUsername: profileHandleSchema,
  codeforcesHandle: profileHandleSchema,
  codechefHandle: profileHandleSchema,
  leetcodeRating: ratingSchema,
  leetcodeSolved: z.number().int().min(0).max(10_000_000).optional(),
  codeforcesRating: ratingSchema,
  codechefRating: ratingSchema,
}).strict();
