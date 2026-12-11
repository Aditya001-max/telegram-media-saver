import { describe, expect, it } from 'vitest';
import { downloadMedia, parseContentRange } from '../../src/core/downloader';
import type { FileHandleLike, SaveSink } from '../../src/core/save';

describe('downloader', () => {
  it('parses valid and wildcard Content-Range headers', () => {
    expect(parseContentRange('bytes 0-524287/1048576')).toEqual({
      start: 0,
      end: 524287,
      total: 1048576,
    });
    expect(parseContentRange('bytes 10-19/*')).toEqual({
      start: 10,
      end: 19,
      total: undefined,
    });
    expect(parseContentRange('invalid')).toBeNull();
  });

  it('downloads chunked 206 streams with retry and writes to FileSystemSink without buffering', async () => {
    const payload = new Uint8Array(1000);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = i % 251;
    }

    let transientFailureInjected = false;
    const seenRanges: string[] = [];

    const mockFetch: typeof fetch = async (_input, init) => {
      const range = new Headers(init?.headers).get('Range') ?? '';
      seenRanges.push(range);

      if (range === 'bytes=400-' && !transientFailureInjected) {
        transientFailureInjected = true;
        return new Response('temporary overload', { status: 503 });
      }

      const start = Number(/^bytes=(\d+)-/.exec(range)?.[1] ?? 0);
      const end = Math.min(start + 399, payload.length - 1);
      const slice = payload.slice(start, end + 1);

      return new Response(slice, {
        status: 206,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Range': `bytes ${start}-${end}/${payload.length}`,
          'Content-Length': String(slice.byteLength),
        },
      });
    };

    const writtenChunks: Uint8Array[] = [];
    let closed = false;
    const mockFileHandle: FileHandleLike = {
      async createWritable() {
        return {
          async write(data) {
            writtenChunks.push(new Uint8Array(data));
          },
          async close() {
            closed = true;
          },
          async abort() {
            closed = false;
          },
        };
      },
    };

    const progressEvents: number[] = [];
    const result = await downloadMedia({
      url: 'https://web.telegram.org/k/stream/%7B%22size%22%3A1000%7D',
      filename: 'test.mp4',
      fetchImpl: mockFetch,
      fileHandle: mockFileHandle,
      maxRetries: 3,
      onProgress: (p) => progressEvents.push(p.progress),
    });

    expect(closed).toBe(true);
    expect(result).toEqual({
      bytes: 1000,
      mimeType: 'video/mp4',
      streamedToDisk: true,
    });
    expect(seenRanges).toEqual(['bytes=0-', 'bytes=400-', 'bytes=400-', 'bytes=800-']);
    expect(progressEvents).toEqual([0.4, 0.8, 1]);

    const reassembled = new Uint8Array(1000);
    let offset = 0;
    for (const chunk of writtenChunks) {
      reassembled.set(chunk, offset);
      offset += chunk.byteLength;
    }
    expect(reassembled).toEqual(payload);
  });

  it('handles 200 OK full responses and aborts cleanly on cancellation', async () => {
    const written: Uint8Array[] = [];
    const sink: SaveSink = {
      async write(c) {
        written.push(c);
      },
      async close() {},
      async abort() {
        written.length = 0;
      },
    };

    const fullResFetch: typeof fetch = async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' },
      });

    const result = await downloadMedia({
      url: 'https://web.telegram.org/k/stream/small',
      filename: 'small.mp4',
      fetchImpl: fullResFetch,
      createSink: async () => sink,
    });

    expect(result.bytes).toBe(4);
    expect(Array.from(written[0]!)).toEqual([1, 2, 3, 4]);

    const controller = new AbortController();
    controller.abort();
    await expect(
      downloadMedia({
        url: 'blob:https://web.telegram.org/abc',
        filename: 'pic.jpg',
        signal: controller.signal,
        createSink: async () => sink,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const emptyFetch: typeof fetch = async () =>
      new Response(new Uint8Array(0), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': '0' },
      });
    let emptyClosed = false;
    const emptySink: SaveSink = {
      async write() {},
      async close() {
        emptyClosed = true;
      },
      async abort() {},
    };
    await expect(
      downloadMedia({
        url: 'https://web.telegram.org/k/stream/empty',
        filename: 'empty.mp4',
        fetchImpl: emptyFetch,
        createSink: async () => emptySink,
      }),
    ).rejects.toThrow('Media stream returned 0 bytes');
    expect(emptyClosed).toBe(false);

    const htmlFetch: typeof fetch = async () =>
      new Response('<html><body>Telegram</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    await expect(
      downloadMedia({
        url: 'https://web.telegram.org/a/progressive/missing',
        filename: 'missing.mp4',
        fetchImpl: htmlFetch,
        createSink: async () => emptySink,
      }),
    ).rejects.toThrow('HTML page instead of media');
  });
});
