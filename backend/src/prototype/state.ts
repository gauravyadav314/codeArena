import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';

export type PrototypeProfile = {
  id: string;
  userId: string;
  leetcodeUsername: string | null;
  leetcodeRating: number;
  leetcodeSolved: number;
  leetcodeEasy: number;
  leetcodeMedium: number;
  leetcodeHard: number;
  codeforcesHandle: string | null;
  codeforcesRating: number;
  codeforcesRank: string | null;
  codeforcesMaxRating: number;
  codechefHandle: string | null;
  codechefRating: number;
  codechefStars: string | null;
  compositeScore: number;
  lastSyncedAt: Date | null;
};

export type PrototypeUser = {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  name: string | null;
  avatarUrl: string | null;
  bio: string | null;
  arenaRating: number;
  ratingTier: string;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  createdAt: Date;
  updatedAt: Date;
  profile: PrototypeProfile | null;
};

export type PrototypeTestCase = { input: unknown; expected: unknown };

export type PrototypeProblem = {
  id: string;
  title: string;
  slug: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  category: string;
  description: string;
  starterCode: string;
  signature: string;
  testCases: string;
  functionName: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  acceptanceRate: number;
  unorderedArrays: boolean;
  floatTolerance: number;
  createdAt: Date;
};

export type PrototypeSubmission = {
  id: string;
  matchId: string | null;
  userId: string;
  problemId: string;
  language: string;
  code: string;
  status: 'ACCEPTED' | 'WRONG_ANSWER' | 'TIME_LIMIT_EXCEEDED' | 'RUNTIME_ERROR';
  passedCount: number;
  totalCount: number;
  runtimeMs: number;
  submittedAt: Date;
};

export type PrototypeMatch = {
  id: string;
  code: string;
  player1Id: string;
  player2Id: string | null;
  problemId: string;
  status: 'WAITING' | 'IN_PROGRESS' | 'COMPLETED' | 'DRAW';
  winnerId: string | null;
  player1Score: number;
  player2Score: number;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number;
  createdAt: Date;
};

function problemSignature(functionName: string, returnType: string, parameters: Array<{ name: string; type: string }>) {
  return JSON.stringify({
    functionName,
    cpp: { className: 'Solution', functionName, returnType, parameters },
  });
}

const now = Date.now();
const dateDaysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000);
const emptyProfile = (userId: string): PrototypeProfile => ({
  id: randomUUID(),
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
});

const demoId = 'prototype-user-demo';
const hostId = 'prototype-user-alex';
const users: PrototypeUser[] = [
  {
    id: demoId,
    username: 'demo',
    email: 'demo@codearena.local',
    passwordHash: bcrypt.hashSync('demo1234', 10),
    name: 'Demo Player',
    avatarUrl: null,
    bio: 'Prototype account for trying CodeArena features.',
    arenaRating: 1200,
    ratingTier: 'Apprentice',
    wins: 0,
    losses: 0,
    draws: 0,
    streak: 0,
    createdAt: dateDaysAgo(10),
    updatedAt: dateDaysAgo(1),
    profile: emptyProfile(demoId),
  },
  {
    id: hostId,
    username: 'alex_codes',
    email: 'alex@prototype.local',
    passwordHash: '',
    name: 'Alex Morgan',
    avatarUrl: null,
    bio: 'Sample competitor in the in-memory prototype.',
    arenaRating: 1680,
    ratingTier: 'Expert',
    wins: 18,
    losses: 9,
    draws: 2,
    streak: 3,
    createdAt: dateDaysAgo(80),
    updatedAt: dateDaysAgo(2),
    profile: null,
  },
  {
    id: 'prototype-user-sam',
    username: 'sam_algorithms',
    email: 'sam@prototype.local',
    passwordHash: '',
    name: 'Sam Rivera',
    avatarUrl: null,
    bio: null,
    arenaRating: 1540,
    ratingTier: 'Specialist',
    wins: 11,
    losses: 8,
    draws: 1,
    streak: 1,
    createdAt: dateDaysAgo(55),
    updatedAt: dateDaysAgo(3),
    profile: null,
  },
  {
    id: 'prototype-user-jordan',
    username: 'jordan_dev',
    email: 'jordan@prototype.local',
    passwordHash: '',
    name: 'Jordan Lee',
    avatarUrl: null,
    bio: null,
    arenaRating: 1375,
    ratingTier: 'Apprentice',
    wins: 7,
    losses: 12,
    draws: 0,
    streak: 0,
    createdAt: dateDaysAgo(35),
    updatedAt: dateDaysAgo(4),
    profile: null,
  },
];

const problems: PrototypeProblem[] = [
  {
    id: 'prototype-problem-two-sum',
    title: 'Two Sum',
    slug: 'two-sum',
    difficulty: 'Easy',
    category: 'Arrays & Hashing',
    description: 'Given an array of integers nums and an integer target, return the indices of the two numbers that add up to target. Assume exactly one solution exists.',
    starterCode: 'function twoSum(nums, target) {\n  // Write your solution here\n}',
    signature: problemSignature('twoSum', 'vector<int>', [
      { name: 'nums', type: 'vector<int>' },
      { name: 'target', type: 'int' },
    ]),
    functionName: 'twoSum',
    testCases: JSON.stringify([
      { input: { nums: [2, 7, 11, 15], target: 9 }, expected: [0, 1] },
      { input: { nums: [3, 2, 4], target: 6 }, expected: [1, 2] },
      { input: { nums: [3, 3], target: 6 }, expected: [0, 1] },
    ]),
    timeLimitMs: 1500,
    memoryLimitMb: 128,
    acceptanceRate: 63.4,
    unorderedArrays: true,
    floatTolerance: 0.000001,
    createdAt: dateDaysAgo(20),
  },
  {
    id: 'prototype-problem-valid-parentheses',
    title: 'Valid Parentheses',
    slug: 'valid-parentheses',
    difficulty: 'Easy',
    category: 'Stack',
    description: 'Given a string s containing brackets, determine whether every opening bracket is closed by the correct type in the correct order.',
    starterCode: 'function isValid(s) {\n  // Write your solution here\n}',
    signature: problemSignature('isValid', 'bool', [{ name: 's', type: 'string' }]),
    functionName: 'isValid',
    testCases: JSON.stringify([
      { input: { s: '()[]{}' }, expected: true },
      { input: { s: '(]' }, expected: false },
      { input: { s: '{[]}' }, expected: true },
    ]),
    timeLimitMs: 1500,
    memoryLimitMb: 128,
    acceptanceRate: 71.2,
    unorderedArrays: false,
    floatTolerance: 0.000001,
    createdAt: dateDaysAgo(16),
  },
  {
    id: 'prototype-problem-longest-substring',
    title: 'Longest Substring Without Repeating Characters',
    slug: 'longest-substring-without-repeating-characters',
    difficulty: 'Medium',
    category: 'Sliding Window',
    description: 'Given a string s, find the length of the longest substring without repeating characters.',
    starterCode: 'function lengthOfLongestSubstring(s) {\n  // Write your solution here\n}',
    signature: problemSignature('lengthOfLongestSubstring', 'int', [{ name: 's', type: 'string' }]),
    functionName: 'lengthOfLongestSubstring',
    testCases: JSON.stringify([
      { input: { s: 'abcabcbb' }, expected: 3 },
      { input: { s: 'bbbbb' }, expected: 1 },
      { input: { s: 'pwwkew' }, expected: 3 },
    ]),
    timeLimitMs: 1500,
    memoryLimitMb: 128,
    acceptanceRate: 48.7,
    unorderedArrays: false,
    floatTolerance: 0.000001,
    createdAt: dateDaysAgo(12),
  },
  {
    id: 'prototype-problem-binary-search',
    title: 'Binary Search',
    slug: 'binary-search',
    difficulty: 'Easy',
    category: 'Binary Search',
    description: 'Given a sorted array of distinct integers and a target, return its index or -1 when it is not present.',
    starterCode: 'function search(nums, target) {\n  // Write your solution here\n}',
    signature: problemSignature('search', 'int', [
      { name: 'nums', type: 'vector<int>' },
      { name: 'target', type: 'int' },
    ]),
    functionName: 'search',
    testCases: JSON.stringify([
      { input: { nums: [-1, 0, 3, 5, 9, 12], target: 9 }, expected: 4 },
      { input: { nums: [-1, 0, 3, 5, 9, 12], target: 2 }, expected: -1 },
    ]),
    timeLimitMs: 1500,
    memoryLimitMb: 128,
    acceptanceRate: 60.8,
    unorderedArrays: false,
    floatTolerance: 0.000001,
    createdAt: dateDaysAgo(9),
  },
];

const matches: PrototypeMatch[] = [
  {
    id: 'prototype-match-room',
    code: 'AR-PROTOTYPE1',
    player1Id: hostId,
    player2Id: null,
    problemId: problems[0].id,
    status: 'WAITING',
    winnerId: null,
    player1Score: 0,
    player2Score: 0,
    startedAt: null,
    endedAt: null,
    durationSeconds: 900,
    createdAt: dateDaysAgo(0),
  },
];

export const prototypeState = {
  users,
  problems,
  matches,
  submissions: [] as PrototypeSubmission[],
};

export function createPrototypeId(): string {
  return randomUUID();
}

export function demoAccount(): { username: string; email: string; password: string } {
  return { username: 'demo', email: 'demo@codearena.local', password: 'demo1234' };
}
