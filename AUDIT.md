# Repository audit (before implementation)

## Confirmed

- The repository contains separate `backend/` (Express, TypeScript, Prisma) and `frontend/` (React 19, Vite) npm packages. There is no runner service, Socket.IO, Docker configuration, CI workflow, migration directory, or test suite.
- Prisma's active datasource is SQLite. The PostgreSQL block is commented out; the backend example environment instead supplies a PostgreSQL URL. The seed deletes existing records and creates sample users, problems and matches.
- The backend exposes health, users, problems and matches REST routes. Match creation, joining, profile updates and submission accept caller-supplied identities without authentication. Joining starts a match immediately. There is no authoritative deadline, recovery, Elo settlement or realtime transport.
- The judge uses Node's `vm` for JavaScript and also executes other language tooling on the host. Its C++/Java paths contain simulated successes rather than reliable test execution. This is not a secure isolation boundary; do not expose this service to untrusted users.
- Problem details expose `testCases` and recent submission records; match details include the entire problem and submissions, including source code. There is no public/hidden test separation.
- The frontend has actual ArenaBattleView, ProblemsView, LeaderboardView, ProfileView, TelemetryView, Navbar, HealthProbeCard and StackMatrix components. It selects a user from the leaderboard rather than authenticating, uses REST, and displays a local timer. `App.tsx` still includes a health probe and architecture scaffolding.
- `git ls-files | grep env` lists only the two `.env.example` files and `backend/src/config/env.ts`; no actual `.env` secret file is tracked. The root ignore already excludes `.env` and some local variants, but not every `.env.*` file.

## README discrepancies

- The tree contains a developer-specific absolute path and references `backend/src/services/prisma.ts` and `codeRunner.ts`; actual files are `backend/src/config/prisma.ts` and `backend/src/services/judge.service.ts`.
- The claimed real-time duel, safe sandbox and Elo rating behavior are not implemented. The database is SQLite, not a selectable PostgreSQL/SQLite configuration without changing the schema. The frontend documentation describes an initial portal despite including more views.

## Baseline checks

- Backend `npm ci` and `npm run build` succeeded. `npm run prisma:generate` failed because the Prisma binary download host `binaries.prisma.sh` is inaccessible in this environment; a successful build alone does not verify a usable generated client.
- Frontend `npm ci`, `npm run build`, and `npm run lint` succeeded; lint reported nine existing warnings.
- Both packages lack an `npm test` script, so `npm test` fails in each. Neither package has a separate typecheck script; their builds run TypeScript.
- `npm ci` reported dependency vulnerabilities (backend: one moderate and one high; frontend: one critical). They were not investigated in this audit.
