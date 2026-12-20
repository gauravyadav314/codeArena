import express, { Application } from 'express';
import cors from 'cors';
import { env } from './config/env';
import { apiRouter } from './routes';
import { healthRoutes } from './routes/health.routes';
import { notFoundHandler } from './middlewares/notFoundHandler';
import { errorHandler } from './middlewares/errorHandler';

export const createApp = (): Application => {
  const app = express();

  // Basic security and parsing middleware
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));

  // These routes trust caller-provided identities or execute code without
  // isolation. Fail closed until authenticated, sandboxed replacements exist.
  const unavailable: express.RequestHandler = (_req, res) => {
    res.status(503).json({ success: false, message: 'Temporarily unavailable pending security upgrades' });
  };
  app.post('/api/problems/:slug/run', unavailable);
  app.post('/api/matches/create', unavailable);
  app.post('/api/matches/:code/join', unavailable);
  app.post('/api/matches/:code/submit', unavailable);
  app.post('/api/users/sync-profile', unavailable);

  // Root health check & API router
  app.use('/health', healthRoutes);
  app.use('/api', apiRouter);

  // 404 Not Found Middleware
  app.use(notFoundHandler);

  // Global Error Handler Middleware
  app.use(errorHandler);

  return app;
};

export const app = createApp();
