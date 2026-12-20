# CodeArena frontend

The frontend is a React and TypeScript app built with Vite. For the full repository setup, API, authentication, and judge documentation, see the root [`README.md`](../README.md).

## Development

```bash
npm ci
cp .env.example .env
npm run dev
```

The Vite dev server proxies same-origin `/api` requests to `http://127.0.0.1:5001` by default. Set `VITE_DEV_API_PROXY_TARGET` when the backend uses a different local address. The browser uses relative API paths by default; set `VITE_API_BASE_URL` only when a deployed API is served from a separate origin.

## Verification

```bash
npm run build
npm run lint
```
