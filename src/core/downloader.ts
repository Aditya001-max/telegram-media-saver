import { HttpStatusError, sleepWithSignal, withRetry } from './retry';
import { FileSystemSink, MemoryBlobSink, type FileHandleLike, type SaveSink } from './save';

export interface DownloadProgress {
  loaded: number;
  total?: number;
  progress: number;
}

export interface DownloadOptions {
  url: string;
  filename: string;
  mimeType?: string;
  expectedSize?: number;
  /**
   * When set, uses bounded `Range: bytes=start-end` requests.
   * When omitted, uses open-ended `Range: bytes=offset-` so Telegram's SW chooses aligned chunk size.
   */
  chunkSizeBytes?: number;
  chunkDelayMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
  fileHandle?: FileHandleLike | null;
  createSink?: (mimeType: string) => Promise<SaveSink>;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface DownloadResult {
  bytes: number;
  mimeType: string;
  streamedToDisk: boolean;
}

export interface ParsedContentRange {
  start: number;
  end: number;
  total?: number;
}

const CONTENT_RANGE_REGEX = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i;

/** Parses an HTTP Content-Range header value such as `bytes 0-524287/1048576`. */
export function parseContentRange(header: string | null): ParsedContentRange | null {
  if (!header) return null;
  const match = CONTENT_RANGE_REGEX.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const totalRaw = match[3];
  const total = totalRaw === '*' ? undefined : Number(totalRaw);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  return { start, end, total };
}

function isDirectBlobOrDataUrl(url: string): boolean {
  return url.startsWith('blob:') || url.startsWith('data:');
}

/**
 * Downloads media from either a `blob:`/`data:` URL or a Range-capable stream URL.
 * Writes directly into a FileSystemSink when a file handle is supplied, falling back to MemoryBlobSink.
 */
export async function downloadMedia(options: DownloadOptions): Promise<DownloadResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? 3;
  let resolvedMime = options.mimeType || 'application/octet-stream';
  let sink: SaveSink | null = null;
  let streamedToDisk = false;

  const ensureSink = async (mimeType: string): Promise<SaveSink> => {
    if (sink) return sink;
    if (options.createSink) {
      sink = await options.createSink(mimeType);
      return sink;
    }
    if (options.fileHandle) {
      streamedToDisk = true;
      sink = await FileSystemSink.fromHandle(options.fileHandle);
      return sink;
    }
    sink = new MemoryBlobSink(options.filename, mimeType);
    return sink;
  };

  try {
    if (isDirectBlobOrDataUrl(options.url)) {
      return await downloadDirect(options, fetchFn, ensureSink, maxRetries);
    }

    let nextOffset = 0;
    let totalSize = options.expectedSize;
    let done = false;

    while (!done) {
      if (options.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const rangeHeader =
        options.chunkSizeBytes && options.chunkSizeBytes > 0
          ? totalSize !== undefined
            ? `bytes=${nextOffset}-${Math.min(nextOffset + options.chunkSizeBytes, totalSize) - 1}`
            : `bytes=${nextOffset}-${nextOffset + options.chunkSizeBytes - 1}`
          : `bytes=${nextOffset}-`;

      const chunkResult = await withRetry(
        async () => {
          const response = await fetchFn(options.url, {
            method: 'GET',
            headers: { Range: rangeHeader },
            signal: options.signal,
          });

          if (response.status !== 200 && response.status !== 206) {
            if (response.status >= 300 && response.status < 400) {
              const loc = response.headers.get('Location') || 'unknown';
              throw new HttpStatusError(
                response.status,
                `Stream redirected (${response.status} -> ${loc}). Play the video in Telegram first, then retry.`,
              );
            }
            throw new HttpStatusError(
              response.status,
              `Stream request failed with status ${response.status}`,
            );
          }

          const contentType = response.headers.get('Content-Type')?.split(';')[0]?.trim();
          if (contentType === 'text/html') {
            throw new Error(
              'Stream URL returned an HTML page instead of media. Play the video briefly in Telegram and retry.',
            );
          }
          if (contentType) {
            resolvedMime = contentType;
          }

          const contentRange = parseContentRange(response.headers.get('Content-Range'));
          const contentLengthHeader = response.headers.get('Content-Length');
          const contentLength = contentLengthHeader ? Number(contentLengthHeader) : undefined;
          const bytes = new Uint8Array(await response.arrayBuffer());

          return {
            status: response.status,
            contentRange,
            contentLength,
            bytes,
          };
        },
        {
          maxAttempts: maxRetries,
          signal: options.signal,
        },
      );

      const activeSink = await ensureSink(resolvedMime);

      if (chunkResult.status === 200) {
        // Worker served the complete resource in one response.
        if (chunkResult.bytes.byteLength > 0) {
          await activeSink.write(chunkResult.bytes);
        }
        const finalTotal =
          chunkResult.bytes.byteLength || chunkResult.contentLength || totalSize || 0;
        nextOffset = finalTotal;
        totalSize = finalTotal;
        options.onProgress?.({
          loaded: nextOffset,
          total: totalSize,
          progress: 1,
        });
        done = true;
        break;
      }

      // 206 Partial Content
      if (chunkResult.contentRange) {
        const { start, end, total } = chunkResult.contentRange;
        if (start !== nextOffset) {
          throw new Error(
            `Byte gap detected in Content-Range: expected offset ${nextOffset}, got ${start}`,
          );
        }
        if (total !== undefined) {
          totalSize = total;
        }
        await activeSink.write(chunkResult.bytes);
        nextOffset = end + 1;
      } else {
        // Fallback when 206 omits Content-Range.
        if (chunkResult.bytes.byteLength === 0) {
          done = true;
          break;
        }
        await activeSink.write(chunkResult.bytes);
        nextOffset += chunkResult.bytes.byteLength;
        if (chunkResult.contentLength !== undefined && totalSize === undefined) {
          totalSize = nextOffset;
        }
      }

      const progress = totalSize && totalSize > 0 ? Math.min(1, nextOffset / totalSize) : 0;
      options.onProgress?.({
        loaded: nextOffset,
        total: totalSize,
        progress,
      });

      if (
        (totalSize !== undefined && nextOffset >= totalSize) ||
        chunkResult.bytes.byteLength === 0
      ) {
        done = true;
      } else if (options.chunkDelayMs && options.chunkDelayMs > 0) {
        await sleepWithSignal(options.chunkDelayMs, options.signal);
      }
    }

    if (nextOffset <= 0) {
      throw new Error('Media stream returned 0 bytes');
    }

    const finalSink = await ensureSink(resolvedMime);
    await finalSink.close();
    return {
      bytes: nextOffset,
      mimeType: resolvedMime,
      streamedToDisk,
    };
  } catch (error) {
    if (sink) {
      await (sink as SaveSink).abort().catch(() => undefined);
    }
    throw error;
  }
}

async function downloadDirect(
  options: DownloadOptions,
  fetchFn: typeof fetch,
  ensureSink: (mimeType: string) => Promise<SaveSink>,
  maxRetries: number,
): Promise<DownloadResult> {
  const response = await withRetry(
    async () => {
      const res = await fetchFn(options.url, { signal: options.signal });
      if (!res.ok) {
        throw new HttpStatusError(res.status, `Direct download failed (${res.status})`);
      }
      return res;
    },
    { maxAttempts: maxRetries, signal: options.signal },
  );

  const headerMime = response.headers.get('Content-Type')?.split(';')[0]?.trim();
  const mimeType = headerMime || options.mimeType || 'application/octet-stream';
  const lengthHeader = response.headers.get('Content-Length');
  const total = lengthHeader ? Number(lengthHeader) : options.expectedSize;
  const sink = await ensureSink(mimeType);

  let loaded = 0;
  if (response.body) {
    const reader = response.body.getReader();
    while (true) {
      if (options.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        await sink.write(value);
        loaded += value.byteLength;
        options.onProgress?.({
          loaded,
          total,
          progress: total && total > 0 ? Math.min(1, loaded / total) : 0,
        });
      }
    }
  } else {
    const bytes = new Uint8Array(await response.arrayBuffer());
    loaded = bytes.byteLength;
    await sink.write(bytes);
  }

  if (loaded <= 0) {
    throw new Error('Media stream returned 0 bytes');
  }

  options.onProgress?.({ loaded, total: total ?? loaded, progress: 1 });
  await sink.close();
  return {
    bytes: loaded,
    mimeType,
    streamedToDisk: Boolean(options.fileHandle),
  };
}
