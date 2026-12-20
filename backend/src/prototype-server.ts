// Make `npm run dev` useful for a fresh clone: this mode intentionally bypasses
// Prisma so the demo API starts even when the native Prisma engine is unavailable.
process.env.CODEARENA_PROTOTYPE = 'true';
require('./server');
