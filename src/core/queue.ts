export interface QueueTask {
  id: string;
  run: (signal: AbortSignal) => Promise<void>;
}

export interface QueueCallbacks {
  onStart?: (id: string) => void;
  onComplete?: (id: string) => void;
  onError?: (id: string, error: unknown) => void;
  onCancel?: (id: string) => void;
  onIdle?: () => void;
}

interface InternalEntry {
  task: QueueTask;
  controller: AbortController;
  state: 'pending' | 'running';
}

/** Bounded-concurrency FIFO task queue with per-task cancellation. */
export class DownloadQueue {
  private concurrency: number;
  private readonly callbacks: QueueCallbacks;
  private readonly pending: InternalEntry[] = [];
  private readonly active = new Map<string, InternalEntry>();

  constructor(concurrency = 2, callbacks: QueueCallbacks = {}) {
    this.concurrency = Math.min(5, Math.max(1, Math.round(concurrency)));
    this.callbacks = callbacks;
  }

  setConcurrency(next: number): void {
    this.concurrency = Math.min(5, Math.max(1, Math.round(next)));
    this.drain();
  }

  getConcurrency(): number {
    return this.concurrency;
  }

  getActiveCount(): number {
    return this.active.size;
  }

  getPendingCount(): number {
    return this.pending.length;
  }

  has(id: string): boolean {
    return this.active.has(id) || this.pending.some((entry) => entry.task.id === id);
  }

  /** Adds a task if not already pending or running; returns true if accepted. */
  enqueue(task: QueueTask): boolean {
    if (this.has(task.id)) {
      return false;
    }
    this.pending.push({
      task,
      controller: new AbortController(),
      state: 'pending',
    });
    this.drain();
    return true;
  }

  /** Cancels a queued or active task. Returns true if the task existed. */
  cancel(id: string): boolean {
    const pendingIdx = this.pending.findIndex((entry) => entry.task.id === id);
    if (pendingIdx !== -1) {
      const [removed] = this.pending.splice(pendingIdx, 1);
      removed?.controller.abort();
      this.callbacks.onCancel?.(id);
      if (this.active.size === 0 && this.pending.length === 0) {
        this.callbacks.onIdle?.();
      }
      return true;
    }

    const activeEntry = this.active.get(id);
    if (activeEntry) {
      activeEntry.controller.abort();
      return true;
    }

    return false;
  }

  /** Cancels all pending and running tasks. */
  cancelAll(): void {
    while (this.pending.length > 0) {
      const entry = this.pending.shift();
      if (entry) {
        entry.controller.abort();
        this.callbacks.onCancel?.(entry.task.id);
      }
    }
    for (const entry of this.active.values()) {
      entry.controller.abort();
    }
  }

  private drain(): void {
    while (this.active.size < this.concurrency && this.pending.length > 0) {
      const entry = this.pending.shift();
      if (!entry) break;
      entry.state = 'running';
      this.active.set(entry.task.id, entry);
      void this.executeEntry(entry);
    }
  }

  private async executeEntry(entry: InternalEntry): Promise<void> {
    const { id, run } = entry.task;
    this.callbacks.onStart?.(id);

    try {
      await run(entry.controller.signal);
      if (entry.controller.signal.aborted) {
        this.callbacks.onCancel?.(id);
      } else {
        this.callbacks.onComplete?.(id);
      }
    } catch (error) {
      if (
        entry.controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError') ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        this.callbacks.onCancel?.(id);
      } else {
        this.callbacks.onError?.(id, error);
      }
    } finally {
      this.active.delete(id);
      this.drain();
      if (this.active.size === 0 && this.pending.length === 0) {
        this.callbacks.onIdle?.();
      }
    }
  }
}
