import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import type { ClientFlavor, DetectedMediaItem, ExtensionMessage } from '../shared/protocol';

interface TabRegistryState {
  client?: ClientFlavor;
  items: Map<string, DetectedMediaItem>;
}

const tabRegistries = new Map<number, TabRegistryState>();

function getOrCreateRegistry(tabId: number): TabRegistryState {
  let state = tabRegistries.get(tabId);
  if (!state) {
    state = { items: new Map() };
    tabRegistries.set(tabId, state);
  }
  return state;
}

async function updateBadge(tabId: number): Promise<void> {
  const state = tabRegistries.get(tabId);
  const count = state?.items.size ?? 0;
  const text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
  await browser.action.setBadgeText({ tabId, text }).catch(() => undefined);
  if (count > 0) {
    await browser.action
      .setBadgeBackgroundColor({ tabId, color: '#0f766e' })
      .catch(() => undefined);
  }
}

function serializeTabState(tabId: number): ExtensionMessage {
  const state = tabRegistries.get(tabId);
  return {
    type: 'TAB_STATE',
    tabId,
    client: state?.client,
    items: state ? Array.from(state.items.values()) : [],
  };
}

function broadcastState(tabId: number): void {
  void browser.runtime.sendMessage(serializeTabState(tabId)).catch(() => {
    // Popup is often closed; ignoring receiving-end errors is expected.
  });
}

async function resolveTargetTabId(explicitTabId?: number): Promise<number | undefined> {
  if (explicitTabId !== undefined) return explicitTabId;
  const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
  return activeTab?.id;
}

export default defineBackground(() => {
  browser.tabs.onRemoved.addListener((tabId) => {
    tabRegistries.delete(tabId);
  });

  browser.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    const message = rawMessage as ExtensionMessage;

    if (message.type === 'DETECTED_ITEMS') {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return false;
      const registry = getOrCreateRegistry(tabId);
      registry.client = message.client;
      const incomingIds = new Set(message.items.map((item) => item.id));
      if (message.replace) {
        for (const [id, existing] of registry.items.entries()) {
          if (
            !incomingIds.has(id) &&
            existing.status !== 'queued' &&
            existing.status !== 'downloading'
          ) {
            registry.items.delete(id);
          }
        }
      }
      for (const item of message.items) {
        const existing = registry.items.get(item.id);
        // Preserve active download progress/status while refreshing metadata.
        registry.items.set(
          item.id,
          existing && existing.status !== 'idle'
            ? {
                ...item,
                status: existing.status,
                progress: existing.progress,
                error: existing.error,
              }
            : item,
        );
      }
      void updateBadge(tabId);
      broadcastState(tabId);
      return false;
    }

    if (message.type === 'PROGRESS' || message.type === 'DONE' || message.type === 'ERROR') {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) {
        const registry = getOrCreateRegistry(tabId);
        const current = registry.items.get(message.itemId);
        if (current) {
          if (message.type === 'PROGRESS') {
            current.status = 'downloading';
            current.progress = message.progress;
            current.sizeBytes = message.total ?? current.sizeBytes;
            current.error = undefined;
          } else if (message.type === 'DONE') {
            current.status = 'completed';
            current.progress = 1;
            current.filename = message.filename;
            current.sizeBytes = message.bytes || current.sizeBytes;
            current.error = undefined;
          } else {
            current.status = 'error';
            current.error = message.error;
          }
          broadcastState(tabId);
        }
      }
      return false;
    }

    if (message.type === 'GET_TAB_STATE') {
      sendResponse(serializeTabState(message.tabId));
      return true;
    }

    if (message.type === 'CLEAR_COMPLETED') {
      const registry = tabRegistries.get(message.tabId);
      if (registry) {
        for (const [id, item] of registry.items.entries()) {
          if (item.status === 'completed' || item.status === 'cancelled') {
            registry.items.delete(id);
          }
        }
        void updateBadge(message.tabId);
        broadcastState(message.tabId);
      }
      sendResponse(serializeTabState(message.tabId));
      return true;
    }

    if (
      message.type === 'START_DOWNLOAD' ||
      message.type === 'CANCEL' ||
      message.type === 'RETRY'
    ) {
      void resolveTargetTabId(message.tabId).then(async (tabId) => {
        if (tabId === undefined) return;
        const registry = getOrCreateRegistry(tabId);

        if (message.type === 'START_DOWNLOAD') {
          for (const itemId of message.itemIds) {
            const item = registry.items.get(itemId);
            if (item && !item.restricted) {
              item.status = 'queued';
              item.progress = 0;
              item.error = undefined;
            }
          }
        } else if (message.type === 'CANCEL') {
          const item = registry.items.get(message.itemId);
          if (item) {
            item.status = 'cancelled';
          }
        } else if (message.type === 'RETRY') {
          const item = registry.items.get(message.itemId);
          if (item && !item.restricted) {
            item.status = 'queued';
            item.progress = 0;
            item.error = undefined;
          }
        }

        broadcastState(tabId);
        await browser.tabs.sendMessage(tabId, message).catch(() => undefined);
      });
      return false;
    }

    return false;
  });
});
