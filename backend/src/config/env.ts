import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from .env file
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export interface AppConfig {
  PORT: number;
  NODE_ENV: string;
  CLIENT_ORIGIN: string;
  DATABASE_URL: string;
  JWT_SECRET: string;
  ALLOW_UNSANDBOXED_JS: boolean;
  PROTOTYPE_MODE: boolean;
}

export const env: AppConfig = {
  PORT: parseInt(process.env.PORT || '5001', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  DATABASE_URL: process.env.DATABASE_URL || '',
  JWT_SECRET: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'codearena-local-development-secret-change-me'),
  // Node child processes are not a security boundary. Never allow this runner in production.
  ALLOW_UNSANDBOXED_JS: process.env.NODE_ENV !== 'production' && process.env.ALLOW_UNSANDBOXED_JS !== 'false',
  PROTOTYPE_MODE: process.env.NODE_ENV !== 'production' && process.env.CODEARENA_PROTOTYPE === 'true',
};
