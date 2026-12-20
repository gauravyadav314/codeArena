import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

const UNSANDBOXED_LANGUAGES = new Set(['javascript', 'js', 'typescript', 'ts']);

export function requireSandboxedLanguage(req: Request, res: Response, next: NextFunction): void {
  const requestedLanguage = req.body?.language;
  const language = typeof requestedLanguage === 'string'
    ? requestedLanguage.toLowerCase()
    : 'javascript';

  if (UNSANDBOXED_LANGUAGES.has(language) && !env.ALLOW_UNSANDBOXED_JS) {
    res.status(503).json({
      success: false,
      message: 'JavaScript and TypeScript execution is disabled because this runner is not sandboxed.',
    });
    return;
  }

  next();
}
