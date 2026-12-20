import express, { Application } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { prototypeApiRouter } from './prototype/routes';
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
  app.use(cookieParser());
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));

  // Root health check & API router
  app.use('/health', healthRoutes);
  if (env.PROTOTYPE_MODE) {
    app.use('/api', prototypeApiRouter);
  } else {
    // Load the regular routers only on a database-backed API request. Keeping
    // this asynchronous also lets Vitest mock Prisma while the prototype starts
    // without a generated Prisma client.
    app.use('/api', async (req, res, next) => {
      try {
        const { apiRouter } = await import('./routes');
        apiRouter(req, res, next);
      } catch (error) {
        next(error);
      }
    });
  }

  // 404 Not Found Middleware
  app.use(notFoundHandler);

  // Global Error Handler Middleware
  app.use(errorHandler);

  return app;
};

export const app = createApp();
