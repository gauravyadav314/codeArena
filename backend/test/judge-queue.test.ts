import { describe, expect, it } from 'vitest';
import { JudgeQueue, JudgeQueueFullError } from '../src/services/judge.queue';

describe('in-memory FIFO judge queue', () => {
  it('runs four jobs concurrently, queues fifty in FIFO order, and rejects the next job', async () => {
    const queue = new JudgeQueue(4, 50);
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });
    const started: number[] = [];
    const jobs = Array.from({ length: 54 }, (_, id) => queue.enqueue(async () => {
      started.push(id);
      await gate;
      return id;
    }));

    expect(queue.activeCount).toBe(4);
    expect(queue.pendingCount).toBe(50);
    await Promise.resolve();
    expect(started).toEqual([0, 1, 2, 3]);
    expect(() => queue.enqueue(() => 54)).toThrow(JudgeQueueFullError);

    releaseGate();
    const completed = await Promise.all(jobs);

    expect(completed).toEqual(Array.from({ length: 54 }, (_, id) => id));
    expect(started).toEqual(Array.from({ length: 54 }, (_, id) => id));
    expect(queue.activeCount).toBe(0);
    expect(queue.pendingCount).toBe(0);
  });

  it('propagates job errors and continues draining queued work', async () => {
    const queue = new JudgeQueue(1, 2);
    const failure = queue.enqueue(() => { throw new Error('runner failed'); });
    const next = queue.enqueue(() => 'next');

    await expect(failure).rejects.toThrow('runner failed');
    await expect(next).resolves.toBe('next');
    expect(queue.activeCount).toBe(0);
    expect(queue.pendingCount).toBe(0);
  });
});
