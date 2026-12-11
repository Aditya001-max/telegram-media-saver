import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  PAGE_FETCH_REQUEST_TYPE,
  PAGE_FETCH_RESPONSE_TYPE,
  type PageFetchRequest,
  type PageFetchResponse,
} from '../core/pageFetchBridge';

function isSafeTelegramUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('blob:https://web.telegram.org/')) return true;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === 'https://web.telegram.org';
  } catch {
    return false;
  }
}

export default defineContentScript({
  matches: ['https://web.telegram.org/*'],
  runAt: 'document_start',
  world: 'MAIN',

  main() {
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return;
      const req = reqOrNull(event.data);
      if (!req) return;

      void handleFetch(req);
    });
  },
});

function reqOrNull(raw: object): PageFetchRequest | null {
  const candidate = raw as Partial<PageFetchRequest>;
  if (
    candidate.type !== PAGE_FETCH_REQUEST_TYPE ||
    typeof candidate.requestId !== 'string' ||
    typeof candidate.url !== 'string'
  ) {
    return null;
  }
  return candidate as PageFetchRequest;
}

async function handleFetch(req: PageFetchRequest): Promise<void> {
  if (!isSafeTelegramUrl(req.url)) {
    postReply({
      type: PAGE_FETCH_RESPONSE_TYPE,
      requestId: req.requestId,
      ok: false,
      error: 'Blocked non-Telegram URL in page fetch bridge',
    });
    return;
  }

  try {
    const headers: Record<string, string> = {};
    if (req.range) {
      headers.Range = req.range;
    }

    let currentUrl = req.url;
    let res: Response | null = null;
    for (let hop = 0; hop < 5; hop++) {
      res = await window.fetch(currentUrl, {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        redirect: 'follow',
      });

      if (res.status >= 300 && res.status < 400 && res.headers.get('Location')) {
        const nextUrl = new URL(res.headers.get('Location')!, currentUrl).toString();
        if (!isSafeTelegramUrl(nextUrl)) {
          break;
        }
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    if (!res) {
      throw new Error('No response from page fetch');
    }

    const buffer = await res.arrayBuffer();
    const outHeaders: Record<string, string> = {};
    for (const key of [
      'Content-Type',
      'Content-Range',
      'Content-Length',
      'Accept-Ranges',
      'Location',
    ]) {
      const value = res.headers.get(key);
      if (value) outHeaders[key] = value;
    }

    postReply(
      {
        type: PAGE_FETCH_RESPONSE_TYPE,
        requestId: req.requestId,
        ok: true,
        status: res.status,
        headers: outHeaders,
        buffer,
      },
      [buffer],
    );
  } catch (error) {
    postReply({
      type: PAGE_FETCH_RESPONSE_TYPE,
      requestId: req.requestId,
      ok: false,
      error: error instanceof Error ? error.message : 'Unknown page fetch error',
    });
  }
}

function postReply(payload: PageFetchResponse, transfer: Transferable[] = []): void {
  window.postMessage(payload, window.location.origin, transfer);
}
