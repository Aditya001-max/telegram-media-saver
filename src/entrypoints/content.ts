import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { resolveAdapter, type MediaMetadata, type TelegramAdapter } from '../adapters';
import { parseStreamPayload } from '../adapters/shared';
import { scanChannelMedia } from '../core/channelBatch';
import { downloadMedia } from '../core/downloader';
import { formatMediaFilename } from '../core/filename';
import { createPageAwareFetch } from '../core/pageFetchBridge';
import { DownloadQueue } from '../core/queue';
import { SaveCancelledError, tryAcquireSaveFileHandle, type FileHandleLike } from '../core/save';
import type { DetectedMediaItem, DownloadStatus, ExtensionMessage } from '../shared/protocol';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  subscribeSettings,
  type ExtensionSettings,
} from '../shared/settings';
import { createMediaButton, type ButtonController } from '../ui/button';
import { createChannelControlsBar, type ChannelBarController } from '../ui/channelControls';
import '../ui/styles.css';

interface TrackedItem {
  element: Element;
  meta: MediaMetadata;
  cachedUrl: string | null;
  button: ButtonController;
  status: DownloadStatus;
  progress: number;
  error?: string;
}

export default defineContentScript({
  matches: ['https://web.telegram.org/*'],
  runAt: 'document_idle',

  async main(ctx) {
    const adapter = resolveAdapter(document, new URL(window.location.href));
    if (!adapter) {
      return;
    }

    let settings: ExtensionSettings = await loadSettings().catch(() => DEFAULT_SETTINGS);
    const seenElements = new WeakSet<Element>();
    const itemsById = new Map<string, TrackedItem>();
    const usedFilenames = new Set<string>();
    const pendingHandles = new Map<string, FileHandleLike | null>();
    const pageFetch = createPageAwareFetch();
    let channelScanAbort: AbortController | null = null;
    let channelBar: ChannelBarController | null = null;

    const sendRuntimeMessage = (msg: ExtensionMessage): void => {
      void browser.runtime.sendMessage(msg).catch(() => undefined);
    };

    const updateItemState = (
      itemId: string,
      status: DownloadStatus,
      progress: number,
      error?: string,
    ): void => {
      const tracked = itemsById.get(itemId);
      if (!tracked) return;
      tracked.status = status;
      tracked.progress = progress;
      tracked.error = error;
      tracked.button.setState(status, progress, error);
    };

    const queue = new DownloadQueue(settings.concurrency, {
      onStart: (id) => {
        updateItemState(id, 'downloading', 0);
      },
      onComplete: (id) => {
        updateItemState(id, 'completed', 1);
      },
      onCancel: (id) => {
        pendingHandles.delete(id);
        updateItemState(id, 'cancelled', 0);
      },
      onError: (id, err) => {
        pendingHandles.delete(id);
        const msg = err instanceof Error ? err.message : 'Download failed';
        console.error('[Media Saver] Download error for', id, msg, err);
        updateItemState(id, 'error', 0, msg);
        sendRuntimeMessage({ type: 'ERROR', itemId: id, error: msg });
      },
    });

    const enqueueDownload = (itemId: string, preacquiredHandle?: FileHandleLike | null): void => {
      const tracked = itemsById.get(itemId);
      if (!tracked) return;
      if (tracked.meta.restricted) {
        updateItemState(itemId, 'restricted', 0);
        return;
      }
      if (preacquiredHandle !== undefined) {
        pendingHandles.set(itemId, preacquiredHandle);
      }

      updateItemState(itemId, 'queued', 0);
      queue.enqueue({
        id: itemId,
        run: async (signal) => {
          let targetUrl = tracked.cachedUrl || adapter.getStreamUrl(tracked.element);
          if (!targetUrl && adapter.requestPreload) {
            targetUrl = await adapter.requestPreload(tracked.element);
          }
          if (!targetUrl) {
            if (
              tracked.meta.kind === 'document' &&
              adapter.triggerNativeDownload?.(tracked.element)
            ) {
              sendRuntimeMessage({
                type: 'DONE',
                itemId,
                filename: tracked.meta.filename,
                bytes: tracked.meta.sizeBytes ?? 0,
              });
              return;
            }
            throw new Error(
              'Media stream is not loaded yet. Click Play on the video briefly, then click Retry.',
            );
          }
          tracked.cachedUrl = targetUrl;

          const streamMeta = parseStreamPayload(targetUrl);
          if (streamMeta?.fileName) tracked.meta.filename = streamMeta.fileName;
          if (streamMeta?.mimeType) tracked.meta.mimeType = streamMeta.mimeType;
          if (streamMeta?.size !== undefined) tracked.meta.sizeBytes = streamMeta.size;

          const filename = formatMediaFilename(
            {
              originalName: tracked.meta.filename,
              chatTitle: tracked.meta.chatTitle,
              peerId: tracked.meta.peerId,
              mid: tracked.meta.mid,
              kind: tracked.meta.kind,
              mimeType: tracked.meta.mimeType,
            },
            settings.filenameTemplate,
            usedFilenames,
          );

          const fileHandle = pendingHandles.get(itemId) ?? null;
          pendingHandles.delete(itemId);

          const result = await downloadMedia({
            url: targetUrl,
            filename,
            mimeType: tracked.meta.mimeType,
            expectedSize: tracked.meta.sizeBytes,
            chunkDelayMs: settings.chunkDelayMs,
            signal,
            fileHandle,
            fetchImpl: pageFetch,
            onProgress: ({ loaded, total, progress }) => {
              updateItemState(itemId, 'downloading', progress);
              sendRuntimeMessage({
                type: 'PROGRESS',
                itemId,
                loaded,
                total,
                progress,
              });
            },
          });

          sendRuntimeMessage({
            type: 'DONE',
            itemId,
            filename,
            bytes: result.bytes,
          });
        },
      });
    };

    const handleDirectButtonClick = async (itemId: string): Promise<void> => {
      const tracked = itemsById.get(itemId);
      if (!tracked || tracked.meta.restricted) return;

      const suggestedName = formatMediaFilename(
        {
          originalName: tracked.meta.filename,
          chatTitle: tracked.meta.chatTitle,
          peerId: tracked.meta.peerId,
          mid: tracked.meta.mid,
          kind: tracked.meta.kind,
          mimeType: tracked.meta.mimeType,
        },
        settings.filenameTemplate,
      );

      // Only open the native File System Access picker when a stream URL is already ready
      // and file size exceeds the disk-streaming threshold, avoiding 0-byte placeholders.
      const readyUrl = tracked.cachedUrl || adapter.getStreamUrl(tracked.element);
      const thresholdBytes = settings.streamThresholdMb * 1024 * 1024;
      const shouldUsePicker =
        Boolean(readyUrl) &&
        settings.askWhereToSave &&
        tracked.meta.sizeBytes !== undefined &&
        tracked.meta.sizeBytes >= thresholdBytes;

      let handle: FileHandleLike | null = null;
      if (shouldUsePicker) {
        try {
          handle = await tryAcquireSaveFileHandle(suggestedName);
        } catch (error) {
          if (error instanceof SaveCancelledError) {
            return;
          }
        }
      }

      enqueueDownload(itemId, handle);
    };

    const registerMediaElement = (el: Element, activeAdapter: TelegramAdapter): boolean => {
      if (seenElements.has(el)) return false;
      seenElements.add(el);

      const meta = activeAdapter.getMediaInfo(el);
      const cachedUrl = activeAdapter.getStreamUrl(el);
      const existing = itemsById.get(meta.id);

      const button = createMediaButton(document, {
        kind: meta.kind,
        filename: meta.filename,
        restricted: meta.restricted,
        onAction: () => void handleDirectButtonClick(meta.id),
        onCancel: () => queue.cancel(meta.id),
      });

      if (existing) {
        button.setState(existing.status, existing.progress, existing.error);
      }

      itemsById.set(meta.id, {
        element: el,
        meta,
        cachedUrl: cachedUrl || existing?.cachedUrl || null,
        button,
        status: meta.restricted ? 'restricted' : (existing?.status ?? 'idle'),
        progress: existing?.progress ?? 0,
        error: existing?.error,
      });

      activeAdapter.mountButton(el, button.root);
      return true;
    };

    const syncChannelControls = (): void => {
      const header = adapter.findChannelInfoHeader?.(document);
      if (!header) return;
      if (header.nextElementSibling?.getAttribute('data-tgms-channel-bar') === 'true') {
        return;
      }

      const months = Array.from(
        new Set(
          Array.from(itemsById.values())
            .map((entry) => entry.meta.monthLabel)
            .filter((label): label is string => Boolean(label)),
        ),
      );

      channelBar = createChannelControlsBar(document, {
        months,
        onDownloadAll: () => void runChannelBatch(),
        onDownloadMonth: (month) => void runChannelBatch(month || undefined),
        onStop: () => channelScanAbort?.abort(),
      });
      header.insertAdjacentElement('afterend', channelBar.root);
    };

    const runChannelBatch = async (monthFilter?: string): Promise<void> => {
      if (adapter.isRestrictedChat(document)) {
        channelBar?.setRunning(false, 'Restricted chat');
        return;
      }

      channelScanAbort?.abort();
      channelScanAbort = new AbortController();
      channelBar?.setRunning(true, 'Scanning media...');

      try {
        const found = await scanChannelMedia({
          adapter,
          root: document,
          monthFilter,
          scrollDelayMs: settings.batchScrollDelayMs,
          signal: channelScanAbort.signal,
          onBatchDiscovered: (batch) => {
            for (const entry of batch) {
              registerMediaElement(entry.element, adapter);
            }
            publishDetectedItems();
            channelBar?.setRunning(true, `Found ${itemsById.size} items...`);
          },
        });

        for (const entry of found) {
          enqueueDownload(entry.meta.id);
        }
        channelBar?.setRunning(false, `Queued ${found.length} items`);
      } catch (error) {
        const aborted =
          (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError';
        channelBar?.setRunning(false, aborted ? 'Stopped' : 'Scan failed');
      }
    };

    const publishDetectedItems = (): void => {
      const items: DetectedMediaItem[] = Array.from(itemsById.values()).map((entry) => ({
        id: entry.meta.id,
        client: entry.meta.client,
        peerId: entry.meta.peerId,
        mid: entry.meta.mid,
        kind: entry.meta.kind,
        filename: entry.meta.filename,
        mimeType: entry.meta.mimeType,
        sizeBytes: entry.meta.sizeBytes,
        durationSec: entry.meta.durationSec,
        hasStreamUrl: Boolean(entry.cachedUrl || adapter.getStreamUrl(entry.element)),
        restricted: entry.meta.restricted,
        status: entry.status,
        progress: entry.progress,
        error: entry.error,
      }));

      sendRuntimeMessage({
        type: 'DETECTED_ITEMS',
        client: adapter.client,
        items,
        replace: true,
      });
    };

    const scanDocument = (): void => {
      let changed = false;

      // Prune items from unmounted chats unless actively queued or downloading.
      for (const [id, entry] of itemsById.entries()) {
        if (
          !entry.element.isConnected &&
          entry.status !== 'queued' &&
          entry.status !== 'downloading'
        ) {
          itemsById.delete(id);
          changed = true;
        } else if (entry.element.isConnected && !entry.cachedUrl) {
          const freshUrl = adapter.getStreamUrl(entry.element);
          if (freshUrl) {
            entry.cachedUrl = freshUrl;
            const streamMeta = parseStreamPayload(freshUrl);
            if (streamMeta?.fileName) entry.meta.filename = streamMeta.fileName;
            if (streamMeta?.mimeType) entry.meta.mimeType = streamMeta.mimeType;
            if (streamMeta?.size !== undefined) entry.meta.sizeBytes = streamMeta.size;
            changed = true;
          }
        }
      }

      for (const el of adapter.findMediaItems(document)) {
        if (registerMediaElement(el, adapter)) {
          changed = true;
        }
      }
      syncChannelControls();
      if (changed) {
        publishDetectedItems();
      }
    };

    let scanTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleScan = (): void => {
      if (scanTimer !== null) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        scanDocument();
      }, 150);
    };

    const onNavigation = () => scheduleScan();
    window.addEventListener('hashchange', onNavigation);
    window.addEventListener('popstate', onNavigation);

    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.body, { childList: true, subtree: true });

    const unsubscribeSettings = subscribeSettings((next) => {
      settings = next;
      queue.setConcurrency(next.concurrency);
    });

    const onMessage = (rawMessage: unknown): void => {
      const msg = rawMessage as ExtensionMessage;
      if (msg.type === 'START_DOWNLOAD') {
        for (const id of msg.itemIds) {
          enqueueDownload(id);
        }
      } else if (msg.type === 'CANCEL') {
        queue.cancel(msg.itemId);
      } else if (msg.type === 'RETRY') {
        enqueueDownload(msg.itemId);
      } else if (msg.type === 'SCAN_PAGE') {
        scanDocument();
        publishDetectedItems();
      }
    };

    browser.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      observer.disconnect();
      window.removeEventListener('hashchange', onNavigation);
      window.removeEventListener('popstate', onNavigation);
      if (scanTimer !== null) clearTimeout(scanTimer);
      channelScanAbort?.abort();
      queue.cancelAll();
      unsubscribeSettings();
      browser.runtime.onMessage.removeListener(onMessage);
    });

    scanDocument();
  },
});
