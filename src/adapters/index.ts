import type { TelegramAdapter } from './types';
import { webAAdapter } from './webA';
import { webKAdapter } from './webK';

const ADAPTERS: TelegramAdapter[] = [webKAdapter, webAAdapter];

/** Selects the matching Telegram Web adapter (Web K or Web A) for the active document/URL. */
export function resolveAdapter(doc: Document, url: URL): TelegramAdapter | null {
  for (const adapter of ADAPTERS) {
    if (adapter.matches(doc, url)) {
      return adapter;
    }
  }
  return null;
}

export { webKAdapter, webAAdapter };
export type { MediaMetadata, TelegramAdapter } from './types';
