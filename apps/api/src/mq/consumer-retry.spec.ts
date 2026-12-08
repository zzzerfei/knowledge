import { RetryExhaustedError, runWithRetries } from './consumer-retry';

describe('runWithRetries', () => {
  it('首次成功只执行一次', async () => {
    const run = jest.fn().mockResolvedValue(undefined);

    await expect(
      runWithRetries({
        run,
        maxRetries: 3,
        backoffMs: 10,
        sleep: async () => undefined,
      }),
    ).resolves.toBe(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('失败后按指数退避重试并成功', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(undefined);
    const sleeps: number[] = [];

    await expect(
      runWithRetries({
        run,
        maxRetries: 3,
        backoffMs: 10,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).resolves.toBe(2);
    expect(run).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([10]);
  });

  it('重试耗尽抛 RetryExhaustedError 并保留尝试次数', async () => {
    const run = jest.fn().mockRejectedValue(new Error('boom'));
    const sleeps: number[] = [];

    await expect(
      runWithRetries({
        run,
        maxRetries: 3,
        backoffMs: 10,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).rejects.toEqual(expect.any(RetryExhaustedError));

    await expect(
      runWithRetries({
        run,
        maxRetries: 3,
        backoffMs: 10,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).rejects.toMatchObject({ attempts: 4, cause: expect.any(Error) });
    expect(run).toHaveBeenCalledTimes(8);
    expect(sleeps).toEqual([10, 20, 40, 10, 20, 40]);
  });

  it('maxRetries=0 时只尝试一次', async () => {
    const run = jest.fn().mockRejectedValue(new Error('boom'));

    await expect(
      runWithRetries({ run, maxRetries: 0, backoffMs: 10 }),
    ).rejects.toMatchObject({ attempts: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });
});
