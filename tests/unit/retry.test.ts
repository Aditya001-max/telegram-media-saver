import { describe, expect, it } from 'vitest';
import { HttpStatusError, withRetry } from '../../src/core/retry';

describe('withRetry', () => {
  it('retries transient network and 5xx errors and resolves on success', async () => {
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts++;
        if (attempts < 3) {
          throw new HttpStatusError(503, 'Service Unavailable');
        }
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, jitterRatio: 0 },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(3);
  });

  it('does not retry non-retryable 403 errors', async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new HttpStatusError(403, 'Forbidden');
        },
        { maxAttempts: 3, baseDelayMs: 1 },
      ),
    ).rejects.toThrow('Forbidden');

    expect(attempts).toBe(1);
  });

  it('aborts immediately when signal is aborted during backoff', async () => {
    const controller = new AbortController();
    let attempts = 0;

    const promise = withRetry(
      async () => {
        attempts++;
        setTimeout(() => controller.abort(), 5);
        throw new TypeError('Network failure');
      },
      { maxAttempts: 3, baseDelayMs: 200, signal: controller.signal },
    );

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempts).toBe(1);
  });
});
