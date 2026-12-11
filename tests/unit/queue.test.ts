import { describe, expect, it } from 'vitest';
import { DownloadQueue } from '../../src/core/queue';

describe('DownloadQueue', () => {
  it('enforces bounded concurrency and runs all queued tasks', async () => {
    let active = 0;
    let peak = 0;
    const completed: string[] = [];

    const queue = new DownloadQueue(2, {
      onComplete: (id) => completed.push(id),
    });

    await new Promise<void>((resolve) => {
      let idleChecks = 0;
      const q = new DownloadQueue(2, {
        onComplete: (id) => completed.push(id),
        onIdle: () => {
          idleChecks++;
          if (idleChecks > 0) resolve();
        },
      });

      for (let i = 1; i <= 5; i++) {
        q.enqueue({
          id: `item-${i}`,
          run: async () => {
            active++;
            peak = Math.max(peak, active);
            await new Promise((r) => setTimeout(r, 10));
            active--;
          },
        });
      }

      expect(q.getConcurrency()).toBe(2);
      expect(queue.getActiveCount()).toBe(0);
    });

    expect(peak).toBe(2);
    expect(completed).toEqual(['item-1', 'item-2', 'item-3', 'item-4', 'item-5']);
  });

  it('deduplicates active IDs and cancels pending and running tasks', async () => {
    const cancelled: string[] = [];
    const queue = new DownloadQueue(1, {
      onCancel: (id) => cancelled.push(id),
    });

    const acceptedFirst = queue.enqueue({
      id: 'a',
      run: async (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    const acceptedDup = queue.enqueue({ id: 'a', run: async () => undefined });
    const acceptedSecond = queue.enqueue({ id: 'b', run: async () => undefined });

    expect(acceptedFirst).toBe(true);
    expect(acceptedDup).toBe(false);
    expect(acceptedSecond).toBe(true);

    expect(queue.cancel('b')).toBe(true);
    expect(queue.cancel('a')).toBe(true);
    await new Promise((r) => setTimeout(r, 15));

    expect(cancelled).toContain('b');
    expect(cancelled).toContain('a');
  });
});
