export const PAGE_FETCH_REQUEST_TYPE = 'TGMS_PAGE_FETCH_REQUEST';
export const PAGE_FETCH_RESPONSE_TYPE = 'TGMS_PAGE_FETCH_RESPONSE';

export interface PageFetchRequest {
  type: typeof PAGE_FETCH_REQUEST_TYPE;
  requestId: string;
  url: string;
  range?: string;
}

export interface PageFetchResponse {
  type: typeof PAGE_FETCH_RESPONSE_TYPE;
  requestId: string;
  ok: boolean;
  status?: number;
  headers?: Record<string, string>;
  buffer?: ArrayBuffer;
  error?: string;
}

function isAllowedFetchUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('blob:https://web.telegram.org/') || rawUrl.startsWith('data:')) {
    return true;
  }
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === 'https://web.telegram.org';
  } catch {
    return false;
  }
}

/**
 * Performs `fetch` inside the page's MAIN world via postMessage so requests to
 * `/k/stream/...` pass through Telegram Web's own Service Worker.
 * Falls back to direct `fetch` if the MAIN-world bridge is unavailable (e.g., unit tests).
 */
export function createPageAwareFetch(timeoutMs = 30_000): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (typeof window === 'undefined' || !isAllowedFetchUrl(url) || url.startsWith('data:')) {
      return fetch(input, init);
    }

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const headers = new Headers(init?.headers);
    const range = headers.get('Range') ?? undefined;

    return new Promise<Response>((resolve, reject) => {
      if (init?.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }

      let settled = false;
      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        init?.signal?.removeEventListener('abort', onAbort);
        clearTimeout(timer);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new TypeError('Timed out waiting for page stream response'));
      }, timeoutMs);

      const onMessage = (event: MessageEvent<unknown>) => {
        if (event.source !== window || !event.data || typeof event.data !== 'object') return;
        const data = event.data as Partial<PageFetchResponse>;
        if (data.type !== PAGE_FETCH_RESPONSE_TYPE || data.requestId !== requestId) return;

        settled = true;
        cleanup();

        if (!data.ok || data.status === undefined) {
          reject(new TypeError(data.error || 'Page fetch failed'));
          return;
        }

        const responseHeaders = new Headers(data.headers ?? {});
        resolve(
          new Response(data.buffer ?? new ArrayBuffer(0), {
            status: data.status,
            headers: responseHeaders,
          }),
        );
      };

      window.addEventListener('message', onMessage);
      init?.signal?.addEventListener('abort', onAbort, { once: true });

      const message: PageFetchRequest = {
        type: PAGE_FETCH_REQUEST_TYPE,
        requestId,
        url,
        range,
      };
      window.postMessage(message, window.location.origin);
    });
  };
}
