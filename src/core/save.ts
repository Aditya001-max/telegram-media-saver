export class SaveCancelledError extends Error {
  constructor() {
    super('User cancelled the save dialog');
    this.name = 'SaveCancelledError';
  }
}

export interface SaveSink {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

/** Triggers a standard browser download from a Blob without leaving stale object URLs. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Defer revocation so the browser has time to initiate the file read.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Buffers chunks in memory and saves via Blob URL when streaming to disk is unavailable. */
export class MemoryBlobSink implements SaveSink {
  private readonly chunks: Uint8Array<ArrayBuffer>[] = [];
  private readonly mimeType: string;
  private readonly filename: string;
  private readonly onSave: (blob: Blob, filename: string) => void;
  private closed = false;

  constructor(
    filename: string,
    mimeType = 'application/octet-stream',
    onSave: (blob: Blob, filename: string) => void = triggerBlobDownload,
  ) {
    this.filename = filename;
    this.mimeType = mimeType;
    this.onSave = onSave;
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (this.closed) {
      throw new Error('Cannot write to closed MemoryBlobSink');
    }
    const copy = new Uint8Array(new ArrayBuffer(chunk.byteLength));
    copy.set(chunk);
    this.chunks.push(copy);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const blob = new Blob(this.chunks, { type: this.mimeType });
    this.chunks.length = 0;
    this.onSave(blob, this.filename);
  }

  async abort(): Promise<void> {
    this.closed = true;
    this.chunks.length = 0;
  }
}

export interface WritableFileLike {
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface FileHandleLike {
  createWritable(): Promise<WritableFileLike>;
}

/** Streams chunks straight to disk through the File System Access API so tab RAM stays flat. */
export class FileSystemSink implements SaveSink {
  private readonly writable: WritableFileLike;
  private closed = false;

  private constructor(writable: WritableFileLike) {
    this.writable = writable;
  }

  static async fromHandle(handle: FileHandleLike): Promise<FileSystemSink> {
    const writable = await handle.createWritable();
    return new FileSystemSink(writable);
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (this.closed) return;
    const copy = new Uint8Array(new ArrayBuffer(chunk.byteLength));
    copy.set(chunk);
    await this.writable.write(copy);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.writable.close();
  }

  async abort(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (typeof this.writable.abort === 'function') {
      await this.writable.abort();
    } else {
      await this.writable.close();
    }
  }
}

interface PickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileHandleLike>;
}

/**
 * Attempts to open the native save picker immediately inside a user gesture.
 * Returns null if unsupported or if transient user activation is unavailable.
 * Throws SaveCancelledError when the user explicitly dismisses the dialog.
 */
export async function tryAcquireSaveFileHandle(
  suggestedName: string,
): Promise<FileHandleLike | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (typeof picker !== 'function') return null;

  try {
    return await picker.call(window, { suggestedName });
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === 'AbortError') {
        throw new SaveCancelledError();
      }
      // SecurityError happens when called without transient user activation (e.g. batch from popup).
      if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        return null;
      }
    }
    return null;
  }
}
