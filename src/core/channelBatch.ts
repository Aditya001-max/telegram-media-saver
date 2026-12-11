import type { MediaMetadata, TelegramAdapter } from '../adapters/types';
import { sleepWithSignal } from './retry';

export interface ChannelScanOptions {
  adapter: TelegramAdapter;
  root: ParentNode;
  monthFilter?: string;
  scrollDelayMs?: number;
  maxScrollSteps?: number;
  signal?: AbortSignal;
  onBatchDiscovered?: (items: Array<{ element: Element; meta: MediaMetadata }>) => void;
}

/**
 * Walks the channel info Media tab by scrolling its container with rate limiting
 * until no new items load or the user aborts.
 */
export async function scanChannelMedia(
  options: ChannelScanOptions,
): Promise<Array<{ element: Element; meta: MediaMetadata }>> {
  const { adapter, root, monthFilter, scrollDelayMs = 650, maxScrollSteps = 80, signal } = options;

  const discovered = new Map<string, { element: Element; meta: MediaMetadata }>();
  const scrollContainer = adapter.getChannelScrollContainer?.(root) ?? null;

  const collectVisible = () => {
    const tiles = adapter.findChannelMediaTiles?.(root) ?? [];
    const newlyFound: Array<{ element: Element; meta: MediaMetadata }> = [];

    for (const tile of tiles) {
      const meta = adapter.getMediaInfo(tile);
      if (meta.restricted) continue;
      if (monthFilter && meta.monthLabel && meta.monthLabel !== monthFilter) {
        continue;
      }
      if (!discovered.has(meta.id)) {
        const entry = { element: tile, meta };
        discovered.set(meta.id, entry);
        newlyFound.push(entry);
      }
    }

    if (newlyFound.length > 0) {
      options.onBatchDiscovered?.(newlyFound);
    }
  };

  collectVisible();
  if (!scrollContainer) {
    return Array.from(discovered.values());
  }

  let stagnantSteps = 0;
  let lastScrollTop = -1;

  for (let step = 0; step < maxScrollSteps; step++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const beforeCount = discovered.size;
    scrollContainer.scrollTop += Math.max(400, scrollContainer.clientHeight * 0.85);
    await sleepWithSignal(scrollDelayMs, signal);
    collectVisible();

    const moved = scrollContainer.scrollTop !== lastScrollTop;
    lastScrollTop = scrollContainer.scrollTop;
    if (!moved && discovered.size === beforeCount) {
      stagnantSteps++;
      if (stagnantSteps >= 2) break;
    } else {
      stagnantSteps = 0;
    }
  }

  return Array.from(discovered.values());
}
