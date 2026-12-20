export const publicProblemSelect = {
  id: true,
  title: true,
  slug: true,
  difficulty: true,
  category: true,
  description: true,
  starterCode: true,
  timeLimitMs: true,
  memoryLimitMb: true,
  acceptanceRate: true,
  createdAt: true,
} as const;

export type PublicProblem = {
  id: string;
  title: string;
  slug: string;
  difficulty: string;
  category: string;
  description: string;
  starterCode: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  acceptanceRate: number;
  createdAt: Date;
};

/** Project problem records at response boundaries so internal judge metadata cannot leak. */
export function toPublicProblem(problem: PublicProblem): PublicProblem {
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
  };
}
