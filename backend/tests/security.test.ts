import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';

const db = vi.hoisted(() => ({
  problem: { findUnique: vi.fn(), findMany: vi.fn() },
  match: { findUnique: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
}));
vi.mock('../src/config/prisma', () => ({ prisma: db }));
import { createApp } from '../src/app';

let server: Server;
let base: string;
beforeAll(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No listening address');
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

describe('security fail-closed behavior', () => {
  it.each(['/api/problems/example/run', '/api/matches/create', '/api/matches/abc/join', '/api/matches/abc/submit', '/api/users/sync-profile'])
  ('rejects unsafe mutation %s', async (path) => {
    const response = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false });
  });

  it('selects only public problem fields', async () => {
    db.problem.findUnique.mockResolvedValueOnce({ id: '1', title: 'Example' });
    const response = await fetch(`${base}/api/problems/example`);
    expect(response.status).toBe(200);
    const query = db.problem.findUnique.mock.calls.at(-1)?.[0];
    expect(query.select.testCases).toBeUndefined();
    expect(query.select.hiddenTests).toBeUndefined();
    expect(query.select.submissions).toBeUndefined();
    expect(JSON.stringify(await response.json())).not.toContain('hiddenTests');
  });

  it('does not select match submissions or problem tests', async () => {
    db.match.findUnique.mockResolvedValueOnce({ id: '1', problem: { id: '2' } });
    expect((await fetch(`${base}/api/matches/abc`)).status).toBe(200);
    const query = db.match.findUnique.mock.calls.at(-1)?.[0];
    expect(query.include.submissions).toBeUndefined();
    expect(query.include.problem.select.testCases).toBeUndefined();
  });

  it('does not select emails or submission code on public profiles', async () => {
    db.user.findUnique.mockResolvedValueOnce({ id: '1', username: 'example' });
    expect((await fetch(`${base}/api/users/example`)).status).toBe(200);
    const select = db.user.findUnique.mock.calls.at(-1)?.[0].select;
    expect(select.email).toBeUndefined();
    expect(select.submissions.select.code).toBeUndefined();
    expect(select.submissions.select.problem.select.testCases).toBeUndefined();
  });
});
