/** Fields safe to expose through public profile and leaderboard endpoints. */
export const publicUserSelect = {
  id: true,
  username: true,
  name: true,
  avatarUrl: true,
  bio: true,
  arenaRating: true,
  ratingTier: true,
  wins: true,
  losses: true,
  draws: true,
  streak: true,
  createdAt: true,
  updatedAt: true,
  profile: true,
} as const;

/** Small identity shape used when embedding players in public match responses. */
export const matchPlayerSelect = {
  id: true,
  username: true,
  name: true,
  avatarUrl: true,
  arenaRating: true,
  ratingTier: true,
} as const;
