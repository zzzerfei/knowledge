import { setTimeout as sleep } from 'node:timers/promises';

export class RetryExhaustedError extends Error {
  constructor(
    readonly cause: unknown,
    readonly attempts: number,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`消费失败，已尝试 ${attempts} 次：${reason}`);
    this.name = 'RetryExhaustedError';
  }
}

export type RetryOptions = {
  run: () => Promise<void>;
  /** 首次失败后的重试次数；总尝试次数 = maxRetries + 1 */
  maxRetries: number;
  /** 指数退避起点：base, 2×base, 4×base ... */
  backoffMs: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
};

/** 返回实际尝试次数；耗尽时抛 RetryExhaustedError，由调用方决定进 DLQ */
export async function runWithRetries(options: RetryOptions): Promise<number> {
  const attempts = Math.max(0, Math.floor(options.maxRetries)) + 1;
  const pause = options.sleep ?? ((ms: number) => sleep(ms));

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await options.run();
      return attempt;
    } catch (error) {
      if (attempt >= attempts) {
        throw new RetryExhaustedError(error, attempts);
      }
      const delayMs = options.backoffMs * 2 ** (attempt - 1);
      options.onRetry?.(error, attempt, delayMs);
      await pause(delayMs);
    }
  }

  throw new RetryExhaustedError(new Error('未执行'), attempts);
}
