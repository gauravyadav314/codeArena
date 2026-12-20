# Prisma-free local prototype

The `CODEARENA_PROTOTYPE=true` backend mode starts the existing Express server and exposes a small, runnable in-memory implementation of the frontend's `/api` contract. It deliberately does not import Prisma routes or require a generated Prisma engine, a database, Docker, or compiler images.

## Start the full stack

In one terminal:

```sh
cd backend
CODEARENA_PROTOTYPE=true JWT_SECRET=local-prototype-secret npm run dev
```

In another terminal:

```sh
cd frontend
npm run dev
```

Open the Vite URL on port 5173. The existing Vite `/api` proxy forwards to port 5001. For a different backend URL, set `VITE_DEV_API_PROXY_TARGET` before starting Vite.

## Demo features

- Demo account: username `demo`, password `demo1234` (also `demo@codearena.local`).
- Create additional accounts; sign-in state uses the same HTTP-only JWT cookie contract as the regular API.
- Browse a seeded leaderboard and four practice problems, inspect public profiles, edit manually entered platform profile ratings, and see recent accepted submissions.
- Create a match room, join a room using a second account/session, and submit a solution. The JavaScript/TypeScript evaluator works for local trusted prototype code. C++/Python/Java submissions still use the existing Docker runner and require their configured images.
- Readiness endpoint: `GET /api/health`.

The prototype stores state only in process memory. All user accounts, ratings, rooms, and submission history are cleared when the backend restarts. It is a local demo, not a persistence, security-isolation, or production substitute. JavaScript/TypeScript submissions execute in host child processes, so only run code you trust. Do not expose this mode to an untrusted network. Production mode continues to disable the unsandboxed JavaScript/TypeScript judge.
