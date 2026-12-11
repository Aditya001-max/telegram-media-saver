# Architecture

## Overview

Media Saver for Telegram Web is a Manifest V3 browser extension built with WXT, TypeScript, and Preact.

```text
Telegram Web DOM
  └─▶ MutationObserver (src/entrypoints/content.ts)
        └─▶ Client Adapter (src/adapters/webK.ts | webA.ts)
              ├─▶ Inline Button UI (src/ui/button.ts)
              ├─▶ Background Coordinator (src/entrypoints/background.ts)
              │     ├─▶ Per-Tab Item Registry + Badge
              │     └─▶ Popup UI (src/entrypoints/popup/App.tsx)
              └─▶ Download Queue + Downloader (src/core/queue.ts, downloader.ts)
                    ├─▶ FileSystemSink (showSaveFilePicker -> disk)
                    └─▶ MemoryBlobSink (Blob URL fallback)
```

## Key Design Constraints

1. **Same-origin streaming:** Telegram Web's `/stream/...` endpoints are served by Telegram's own Service Worker on `https://web.telegram.org`. All media fetches therefore run inside the content script, never in the extension background worker.
2. **Ephemeral background worker:** `src/entrypoints/background.ts` only holds transient per-tab detected item metadata, relays `START_DOWNLOAD` / `CANCEL` / `RETRY` commands, and updates the toolbar badge.
3. **Selector isolation:** All Telegram DOM selectors are encapsulated behind `TelegramAdapter` in `src/adapters/`. Core modules (`downloader`, `queue`, `filename`, `retry`, `save`) have zero Telegram-specific DOM dependencies.
4. **Chat-switch resilience:** Before starting a download, the content script caches the captured `streamUrl` in memory so `Range` fetches continue even if the user navigates to another chat and unmounts the message bubble.
5. **No restriction bypassing:** Adapters inspect chat/message restriction markers (`no-forwards`, `is-protected`) and disable downloading when saving is restricted.
