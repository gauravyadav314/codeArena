import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { prototypeApiRouter } from '../src/prototype/routes';

const app = express();
app.use(cookieParser());
app.use(express.json());
app.use('/api', prototypeApiRouter);

const trustedLocalRunnerAvailable = env.NODE_ENV !== 'production' && env.ALLOW_UNSANDBOXED_JS;

describe('Prisma-free prototype API', () => {
  it('serves health, public problems, and leaderboard data without exposing password or judge data', async () => {
    const [health, problems, users] = await Promise.all([
      request(app).get('/api/health'),
      request(app).get('/api/problems'),
      request(app).get('/api/users'),
    ]);

    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', environment: 'prototype', storage: 'in-memory' });
    expect(problems.status).toBe(200);
    expect(problems.body.count).toBeGreaterThanOrEqual(1);
    expect(problems.body.data[0]).not.toHaveProperty('testCases');
    expect(problems.body.data[0]).not.toHaveProperty('signature');
    expect(users.status).toBe(200);
    expect(users.body.data[0]).not.toHaveProperty('email');
    expect(users.body.data[0]).not.toHaveProperty('passwordHash');
  });

  it.skipIf(!trustedLocalRunnerAvailable)('restores a demo cookie session and judges a JavaScript solution', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').send({
      identifier: 'demo',
      password: 'demo1234',
    });

    expect(login.status).toBe(200);
    expect(login.headers['set-cookie']?.[0]).toContain('HttpOnly');

    const session = await agent.get('/api/auth/me');
    expect(session.status).toBe(200);
    expect(session.body.data).toMatchObject({ id: 'prototype-user-demo', username: 'demo' });

    const run = await agent.post('/api/problems/two-sum/run').send({
      language: 'javascript',
      code: `function twoSum(nums, target) {
        const seen = new Map();
        for (let i = 0; i < nums.length; i++) {
          const need = target - nums[i];
          if (seen.has(need)) return [seen.get(need), i];
          seen.set(nums[i], i);
        }
        return [];
      }`,
    });

    expect(run.status).toBe(200);
    expect(run.body.verdict).toMatchObject({ status: 'ACCEPTED', passedCount: 3, totalCount: 3 });
  });
});
