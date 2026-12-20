import { Router, Request, Response } from 'express';
import { env } from '../config/env';
import { validateRequest } from '../middlewares/validateRequest';
import { emptyObjectSchema } from '../validation/requestSchemas';

const router = Router();

router.get('/', validateRequest({ query: emptyObjectSchema }), (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: env.NODE_ENV,
  });
});

export const healthRoutes = router;
