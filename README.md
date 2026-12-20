# CodeArena

CodeArena is a competitive-programming practice app with problem judging, user profiles, and timed 1v1 rooms. The backend is an Express/TypeScript API with a Prisma/SQLite database-backed mode and a Prisma-free in-memory prototype mode; the frontend is a React/Vite app.

> **Security:** Authentication protects state-changing endpoints, but the JavaScript/TypeScript runner is a child process, not a sandbox. Do not expose it to untrusted submissions; see the judge isolation limits below.

## Repository layout

```text
.
├── backend/
│   ├── docker/                    # Dockerfiles and entrypoints for C++, Python, and Java
│   ├── prisma/
│   │   ├── migrations/            # SQLite schema and data migrations
│   │   ├── schema.prisma
│   │   └── seed.ts                # Sample users and problems, including Trees and Graphs
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.ts             # Environment configuration
│   │   │   └── prisma.ts          # Prisma Client instance
│   │   ├── middlewares/           # Authentication, validation, errors, and 404 handling
│   │   ├── routes/                # Auth, health, match, problem, and user endpoints
│   │   ├── prototype/              # Seeded Prisma-free prototype API state and routes
│   │   ├── services/
│   │   │   ├── judge.service.ts   # Language runners, Docker execution, comparison
│   │   │   ├── judge.queue.ts     # Process-local FIFO judge queue
│   │   │   └── rating.service.ts
│   │   ├── validation/            # Zod request schemas
│   │   ├── app.ts
│   │   └── server.ts
│   ├── test/                      # Vitest unit and integration tests
│   ├── .env.example
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/
    │   ├── services/api.ts
    │   ├── types/
    │   └── App.tsx
    ├── .env.example
    └── package.json
```

## Requirements

- Node.js 22 or newer and npm
- Docker Engine for C++, Python, and Java judging
- A Docker daemon accessible to the backend process

Java judging requires `javac` and `java` in the `codearena-java` image. Java and the Docker-backed isolation integration suites are skipped by `npm test` when the configured images or toolchain are unavailable; the tests print the reason.

## Local setup

### Quick start: working prototype

For a fresh clone, start the API without Prisma, native engine downloads, a database, or Docker:

```bash
cd backend
npm ci
npm run dev
```

In another terminal, start Vite:

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to the backend at `http://127.0.0.1:5001`. Sign in with username `demo` and password `demo1234`, or create an account. The prototype includes sample leaderboard users, four problems, cookie-backed authentication, ratings, room creation/joining, and JavaScript/TypeScript judging. Data is held in memory and resets when the API restarts. C++/Python/Java judging still requires the Docker images described below. Read [`backend/PROTOTYPE.md`](backend/PROTOTYPE.md) for feature and security limits.

### Database-backed backend

To run the Prisma/SQLite implementation instead, copy the backend example environment file, generate the Prisma client, apply migrations, seed the database, then use the database-mode dev script:

```bash
cd backend
npm ci
cp .env.example .env
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run dev:database
```

The API listens on `http://localhost:5001` by default. The Prisma schema currently uses SQLite, and the example database URL is `file:./dev.db` (relative to `backend/prisma/schema.prisma`). Changing to PostgreSQL requires changing the Prisma datasource and generating/applying migrations for that provider; a PostgreSQL URL alone is not sufficient.

### Build the judge images

Run these commands from the `backend` directory. The image tags must match the backend defaults or the corresponding image environment variables below.

```bash
docker build -t codearena-cpp:latest -f docker/cpp/Dockerfile docker/cpp
docker build -t codearena-python:latest -f docker/python/Dockerfile docker/python
docker build -t codearena-java:latest -f docker/java/Dockerfile docker/java
```

The backend uses local images only (`--pull=never`). If Docker or an image is missing, C++, Python, and Java submissions return `RUNTIME_ERROR`; the backend does not fall back to executing those languages on the host.

### 3. Frontend

In a second terminal:

```bash
cd frontend
npm ci
cp .env.example .env
npm run dev
```

Vite serves the app at `http://localhost:5173` by default and proxies same-origin `/api` requests to the backend at `http://127.0.0.1:5001`. For deployments where the API is hosted on a separate origin, set `VITE_API_BASE_URL`; production hosting must otherwise route `/api` to the backend. The proxy target can be changed with `VITE_DEV_API_PROXY_TARGET`. The browser uses relative URLs by default, so it does not try to reach the developer's `localhost`.

### 4. Build, lint, and test

```bash
cd backend
npm run build
npm run lint
npm test
```

The C++, Python, and Java integration tests require their Docker images. The Java integration tests also require a working `javac` in the configured image. Unit tests still run when those integration prerequisites are missing.

## Environment variables

### Backend (`backend/.env`)

| Variable | Default / example | Purpose |
|---|---|---|
| `PORT` | `5001` | HTTP port |
| `NODE_ENV` | `development` | Cookie settings and error behavior |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS origin; credentialed requests are enabled |
| `DATABASE_URL` | `file:./dev.db` | Prisma SQLite connection for the checked-in schema |
| `JWT_SECRET` | Set a long random value | JWT signing secret; required in production |
| `ALLOW_UNSANDBOXED_JS` | `true` in the local example | Enables the unsandboxed JavaScript/TypeScript runner only outside production; production always disables it |
| `CODEARENA_PROTOTYPE` | `false` in `.env.example`; `npm run dev` selects prototype mode | Uses the in-memory Prisma-free API. `npm run dev:database` selects Prisma-backed routes instead |
| `CODEARENA_CPP_IMAGE` | `codearena-cpp:latest` | C++ judge image tag |
| `CODEARENA_PYTHON_IMAGE` | `codearena-python:latest` | Python judge image tag |
| `CODEARENA_JAVA_IMAGE` | `codearena-java:latest` | Java judge image tag |

Generate a production JWT secret with, for example, `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The development fallback is only for local use. Production authentication will not issue a token if `JWT_SECRET` is empty.

### Frontend (`frontend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | same-origin (unset) | Optional separate API origin; otherwise the app calls `/api` on its own origin |
| `VITE_DEV_API_PROXY_TARGET` | `http://127.0.0.1:5001` | Backend target for the Vite development proxy (server-side only) |

## Authentication and API

Registration and login use bcrypt password hashes and issue the `codearena_token` JWT in an httpOnly cookie scoped to `/api`. Cookies are `Secure` in production; the API uses credentialed CORS. The frontend supports account registration, login, logout, and session restoration through `/api/auth/me`. Protected match creation/join/submission, profile synchronization, and problem-run routes identify the user from the verified cookie, not from a username in the request body.

The API validates request bodies, queries, and route parameters with Zod. Invalid input returns HTTP `400` with field errors. Judge queue saturation returns HTTP `429` and a `Retry-After` hint. In production, JavaScript and TypeScript submissions are rejected with HTTP `503` because their child-process runner is not isolated; only enable that runner in trusted local development.

| Method | Endpoint | Authentication | Purpose |
|---|---|---:|---|
| `GET` | `/api/health` | No | Health and runtime information |
| `POST` | `/api/auth/register` | No | Create an account and set the auth cookie |
| `POST` | `/api/auth/login` | No | Log in with username/email and password |
| `GET` | `/api/auth/me` | Yes | Restore the current cookie-backed session |
| `POST` | `/api/auth/logout` | Yes | Clear the auth cookie |
| `GET` | `/api/users` | No | Leaderboard |
| `GET` | `/api/users/:username` | No | User profile and visible submission history |
| `POST` | `/api/users/sync-profile` | Yes | Update profile handles and ratings |
| `GET` | `/api/problems` | No | List/filter problems |
| `GET` | `/api/problems/:slug` | No | Public problem details and starter code; test-case payloads are excluded |
| `POST` | `/api/problems/:slug/run` | Yes | Run code against problem tests |
| `GET` | `/api/matches` | No | List rooms |
| `GET` | `/api/matches/:code` | No | Match details and completed submission summaries (never source code) |
| `POST` | `/api/matches/create` | Yes | Create a waiting room |
| `POST` | `/api/matches/:code/join` | Yes | Join a waiting room as the authenticated user |
| `POST` | `/api/matches/:code/submit` | Yes | Submit code as a match participant |

The frontend sends cookies for authenticated requests and restores the signed-in user from the httpOnly session cookie. Protected actions require a valid auth cookie. Cross-site deployments that use cookies should add an explicit CSRF defense before exposing state-changing routes; this project does not currently implement CSRF tokens.

## Judge execution and isolation limits

### C++, Python, and Java

Each run uses a Docker container with no network, a read-only root filesystem, a read-only bind mount for source files, a 64 MiB `/tmp` tmpfs, 256 MiB memory, 0.5 CPU, a 64-process limit, all Linux capabilities dropped, `no-new-privileges`, and UID/GID `65534:65534`. The runner scripts impose a three-second execution timeout; the backend also has an external 20-second Docker-process timeout and kills the container when that timeout expires. C++ harnesses are generated from each problem's `signature` metadata. The supported C++ signature types are intentionally limited to the types handled by that generator.

These Docker settings are defense-in-depth, not a claim of a hardened hostile-code sandbox: the containers share the host kernel and rely on the Docker daemon and its default security policy. Do not expose a Docker socket or run the backend with broader host privileges than necessary.

### JavaScript and TypeScript

JavaScript and TypeScript run in a separate Node child process per test case, with a 1.5-second timeout and a 2 MiB output cap. This is **not a security sandbox**. The child process inherits host filesystem and network access; tests demonstrate access to a host executable path and a loopback service. Do not use this runner for untrusted public submissions where filesystem/network isolation is required.

### Queue and comparison

The judge queue is process-local FIFO: up to four active jobs and 50 waiting jobs. A full waiting queue returns `429`; queue state is not shared across multiple backend processes and is lost on restart. Comparisons recurse through nested arrays/objects, use a configurable per-problem float tolerance, and optionally treat arrays as unordered multisets.

## Notes on the current app

- Seed data contains sample problems in Trees and Graphs as well as arrays/string categories.
- Match join and accepted-match completion use conditional database updates so a waiting room is claimed once and only the first accepted submission can award winner stats.
- Active-match submissions are omitted from match and profile views. Public profiles expose practice and completed-match submission summaries, without source code; problem details do not return submissions or test-case payloads.
- The schema currently stores one test-case set, and judge verdicts include per-case inputs and expected values. Add a public/hidden test split before using this judge for contests where test data must remain secret.
- Optional SSE match events are not implemented; the UI refreshes/polls for match updates.
