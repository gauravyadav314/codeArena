interface PendingJudgeJob<T> {
  execute: () => Promise<T> | T;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

export class JudgeQueueFullError extends Error {
  constructor() {
    super('The judge queue is full. Please retry shortly.');
    this.name = 'JudgeQueueFullError';
  }
}

export class JudgeQueue {
  private activeJobs = 0;
  private readonly pendingJobs: Array<PendingJudgeJob<unknown>> = [];

  constructor(
    readonly concurrencyLimit = 4,
    readonly maxPendingJobs = 50
  ) {
    if (!Number.isInteger(concurrencyLimit) || concurrencyLimit < 1) {
      throw new Error('Judge queue concurrency limit must be a positive integer.');
    }
    if (!Number.isInteger(maxPendingJobs) || maxPendingJobs < 0) {
      throw new Error('Judge queue capacity must be a non-negative integer.');
    }
  }

  get activeCount(): number {
    return this.activeJobs;
  }

  get pendingCount(): number {
    return this.pendingJobs.length;
  }

  enqueue<T>(execute: () => Promise<T> | T): Promise<T> {
    if (this.pendingJobs.length >= this.maxPendingJobs) {
      throw new JudgeQueueFullError();
    }

    return new Promise<T>((resolve, reject) => {
      this.pendingJobs.push({ execute, resolve, reject } as PendingJudgeJob<unknown>);
      this.drain();
    });
  }

  private drain(): void {
    while (this.activeJobs < this.concurrencyLimit && this.pendingJobs.length > 0) {
      const job = this.pendingJobs.shift();
      if (!job) return;
      this.activeJobs += 1;

      Promise.resolve()
        .then(job.execute)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.activeJobs -= 1;
          this.drain();
        });
    }
  }
}

export const judgeQueue = new JudgeQueue(4, 50);
