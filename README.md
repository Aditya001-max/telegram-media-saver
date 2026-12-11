# Media Saver for Telegram Web

> **An auditable, minimal-permission, zero-telemetry open-source browser extension for saving photos, audio, voice messages, documents, and large videos from Telegram Web.**

[![License: MIT](https://img.shields.io/badge/License-MIT-0f766e.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)](wxt.config.ts)
[![Built with TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](tsconfig.json)
[![Zero Telemetry](https://img.shields.io/badge/Telemetry-Zero-15803d.svg)](docs/privacy.md)

> [!IMPORTANT]
> **Unofficial Tool & Scope Disclaimer:** Media Saver for Telegram Web is an independent, unofficial open-source project and is **not** affiliated with, endorsed by, or connected to Telegram. Users are solely responsible for respecting copyright laws and Telegram's Terms of Service. Bypassing **Restrict Saving Content** (`no-forwards` / protected chats) is permanently unsupported.

---

## Table of Contents

- [Why Media Saver?](#why-media-saver)
- [Features](#features)
- [Permissions & Privacy](#permissions--privacy)
- [Installation](#installation)
- [Usage Guide](#usage-guide)
- [Filename Templates](#filename-templates)
- [Architecture & Repository Layout](#architecture--repository-layout)
- [Development & Testing](#development--testing)
- [Scope & Non-Goals](#scope--non-goals)
- [Troubleshooting & FAQ](#troubleshooting--faq)
- [Contributing, Security & License](#contributing-security--license)

---

## Why Media Saver?

Closed-source downloaders run inside pages that hold your private messages, making it impossible to verify whether they collect chat metadata or phone home. **Media Saver for Telegram Web** is built around three principles:

1. **Verifiable & minimal permissions:** Requests only `storage` and host access to `https://web.telegram.org/*`. Makes **zero** network requests to any server other than Telegram Web.
2. **Built for 1 GB+ videos:** Telegram Web streams videos through its own Service Worker using HTTP `Range` (`206 Partial Content`) requests. Instead of buffering an entire video in browser RAM, Media Saver streams chunks straight to disk via the File System Access API (`showSaveFilePicker`) when triggered inline, falling back cleanly to a `Blob` download when needed.
3. **Resilient UX:** Caches captured stream URLs in memory so active downloads survive switching chats, deduplicates injected controls with a `WeakSet`, and isolates all Telegram-specific DOM selectors inside client adapters.

---

## Features

| Capability                     | Details                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Supported clients**          | Telegram Web K (`/k`) and Telegram Web A (`/a`) behind a shared adapter interface                                                                                                    |
| **Supported media**            | Photos, videos (including round video notes), audio tracks, voice messages, and documents                                                                                            |
| **Inline controls**            | Injects `DOWNLOAD` / `DOWNLOAD AUDIO` buttons with a live percentage progress bar, `×` Cancel, and `Retry`                                                                           |
| **Large-file disk streaming**  | Streams `Range` chunks directly to disk via `FileSystemWritableFileStream` to keep tab memory flat                                                                                   |
| **Popup batch downloader**     | Lists detected media for the active tab, filters by type (`All`, `video`, `audio`, `photo`, `document`), shows toolbar badge count, and downloads selected items in parallel (`1–5`) |
| **Channel Shared Media batch** | Adds `Download all media`, `Download month`, and `Stop` controls in the channel Shared Media panel with rate-limited scrolling                                                       |
| **Chat-switch survival**       | Retains captured `/stream/` URLs in memory so active downloads continue if you navigate to another chat                                                                              |
| **Resilient retries**          | Exponential backoff retry on transient network, `408`, `429`, and `5xx` errors with `AbortController` cancellation                                                                   |
| **Filename customization**     | Token-based templates with cross-OS character sanitization and automatic duplicate numbering (`file (1).mp4`)                                                                        |
| **Restriction respect**        | Detects `no-forwards` / `is-protected` markers and marks items `RESTRICTED` rather than bypassing protections                                                                        |

---

## Permissions & Privacy

Every permission in [wxt.config.ts](wxt.config.ts) is documented below:

| Permission                   | Reason                                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `storage`                    | Persist user preferences (filename template, concurrency, save mode, chunk delays) locally via `chrome.storage.local` |
| `https://web.telegram.org/*` | Detect media nodes on Telegram Web and fetch media chunks from the same origin as Telegram's Service Worker           |

**Permissions intentionally NOT requested:** `tabs`, `activeTab`, `cookies`, `webRequest`, `downloads`, `<all_urls>`.

Read the full [Privacy Policy](docs/privacy.md).

---

## Installation

### Prerequisites (for building from source)

- [Node.js](https://nodejs.org/) `22+`
- [pnpm](https://pnpm.io/) `11+`

### Option 1: Load Unpacked in Google Chrome (Recommended for Development)

1. Clone the repository and build the Chrome MV3 bundle:
   ```bash
   git clone https://github.com/Aditya001-max/telegram-media-saver.git
   cd telegram-media-saver
   pnpm install
   pnpm build
   ```
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `.output/chrome-mv3` directory.
5. Click the Extensions puzzle icon in Chrome's toolbar and **Pin** **Media Saver for Telegram Web**.

### Option 2: Load in Firefox

1. Build the Firefox bundle:
   ```bash
   pnpm build:firefox
   ```
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `.output/firefox-mv2/manifest.json`.

### Option 3: Build Store / Release Zips

```bash
pnpm zip          # -> .output/telegram-media-saver-1.0.0-chrome.zip
pnpm zip:firefox  # -> .output/telegram-media-saver-1.0.0-firefox.zip + sources.zip
```

---

## Usage Guide

1. Open [Telegram Web K](https://web.telegram.org/k/) or [Telegram Web A](https://web.telegram.org/a/) and sign in.
2. **Single-item download:**
   - Click **DOWNLOAD** (or **DOWNLOAD AUDIO**) under any photo, video, audio track, voice message, or document.
   - If a video hasn't exposed its `/stream/` URL yet, play the video briefly so Telegram's player initializes the stream, then click **DOWNLOAD**.
   - Media Saver fetches the chunks and writes a standard playable file (`.mp4`, `.jpg`, `.mp3`, `.ogg`, `.pdf`, etc.).
3. **Save behavior (Direct-to-disk vs. Downloads folder):**
   - By default, **Ask where to save large files** is enabled for videos and files above your configured threshold (`50 MB` default), opening Chrome's native Save dialog right on click so chunks stream straight to disk.
   - To save immediately to Chrome's default `Downloads` folder without a prompt, open **Settings** (from the popup header) and uncheck **Ask where to save large files**.
4. **Batch download from the popup:**
   - Click the **Media Saver** toolbar icon to view all detected media on the active tab.
   - Filter by media kind, select items (or click **Select All**), and click **Download Selected**.
5. **Channel Shared Media batch download:**
   - Open a channel's info panel → **Media** tab to use **Download all media**, **Download month**, and **Stop**.

---

## Filename Templates

Configure your filename template in the extension **Options** page (`{date}_{mid}_{name}` by default).

| Token      | Meaning                                                     | Example Value         |
| ---------- | ----------------------------------------------------------- | --------------------- |
| `{chat}`   | Sanitized chat or channel title                             | `Open Source Updates` |
| `{peerId}` | Telegram peer/chat ID                                       | `10012345`            |
| `{mid}`    | Telegram message ID                                         | `482`                 |
| `{date}`   | Local date (`YYYY-MM-DD`)                                   | `2026-12-11`          |
| `{time}`   | Local time (`HH-MM-SS`)                                     | `10-30-00`            |
| `{name}`   | Original filename stem (or `<kind>_<mid>`)                  | `demo_clip`           |
| `{type}`   | Media kind (`photo`, `video`, `audio`, `voice`, `document`) | `video`               |
| `{ext}`    | Resolved extension from filename or MIME type               | `mp4`                 |

All filenames are automatically sanitized for Windows, macOS, and Linux (`<>:"/\|?*`, control characters, and reserved Windows names like `CON` / `NUL`), always preserve a file extension, and append `(1)`, `(2)`, … on collisions.

---

## Architecture & Repository Layout

Telegram Web's `/stream/...` endpoints are served by Telegram's own Service Worker on `https://web.telegram.org`. Because extension background service workers cannot fetch same-origin Telegram Service Worker URLs or hold long-lived downloads reliably in MV3, **all chunk fetching runs inside the content script**, while the background worker acts strictly as a coordinator.

```text
Telegram Web DOM
  └─▶ MutationObserver (src/entrypoints/content.ts)
        └─▶ Client Adapter (src/adapters/webK.ts | webA.ts)
              ├─▶ Inline Button UI (src/ui/button.ts)
              ├─▶ Background Coordinator (src/entrypoints/background.ts)
              │     ├─▶ Per-Tab Item Registry + Toolbar Badge
              │     └─▶ Preact Popup UI (src/entrypoints/popup/App.tsx)
              └─▶ DownloadQueue + downloadMedia (src/core/queue.ts, downloader.ts)
                    ├─▶ FileSystemSink (showSaveFilePicker -> disk)
                    └─▶ MemoryBlobSink (Blob URL fallback)
```

```text
telegram-media-saver/
├── src/
│   ├── adapters/
│   │   ├── index.ts              # Client flavor detection (Web K / Web A)
│   │   ├── shared.ts             # Shared stream URL & DOM metadata parsers
│   │   ├── types.ts              # TelegramAdapter & MediaMetadata contracts
│   │   ├── webA.ts               # Web A (/a) selectors and adapter
│   │   └── webK.ts               # Web K (/k) selectors and adapter
│   ├── core/
│   │   ├── channelBatch.ts       # Rate-limited channel Shared Media scanner
│   │   ├── downloader.ts         # Range (206) / 200 / blob downloader
│   │   ├── filename.ts           # Template renderer & cross-OS sanitizer
│   │   ├── queue.ts              # Bounded-concurrency FIFO queue
│   │   ├── retry.ts              # Exponential backoff & abort-aware retry
│   │   └── save.ts               # FileSystemSink & MemoryBlobSink
│   ├── entrypoints/
│   │   ├── background.ts         # MV3 coordinator & badge updater
│   │   ├── content.ts            # Observer, queue orchestration, UI mounting
│   │   ├── options/              # Preact Settings page
│   │   └── popup/                # Preact Batch Selection popup
│   ├── shared/
│   │   ├── protocol.ts           # Typed runtime message protocol
│   │   └── settings.ts           # chrome.storage.local persistence & validation
│   └── ui/
│       ├── button.ts             # Inline download/cancel/retry widget
│       ├── channelControls.ts    # Channel Shared Media batch toolbar
│       └── styles.css            # Scoped .tgms-* styles
├── public/icon/                  # Extension icons (16, 32, 48, 128 px)
├── tests/
│   ├── unit/                     # Vitest unit & adapter fixture tests
│   ├── fixtures/                 # Sanitized synthetic Web K / Web A HTML fixtures
│   └── e2e/                      # Playwright Chrome MV3 end-to-end test
├── docs/
│   ├── architecture.md           # System design & constraints
│   ├── privacy.md                # Privacy policy & permission justification
│   ├── research.md               # Phase 0 Web K & reference analysis
│   └── selectors.md              # Guide for fixing selector breakage
├── .github/
│   ├── workflows/                # ci.yml (nightly + PR checks) & release.yml
│   └── ISSUE_TEMPLATE/           # Bug report & feature request forms
├── wxt.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── eslint.config.mjs
└── package.json
```

---

## Development & Testing

```bash
pnpm dev             # Start WXT dev watcher for Chrome
pnpm dev:firefox     # Start WXT dev watcher for Firefox
pnpm typecheck       # Run tsc --noEmit
pnpm lint            # Run ESLint across the repository
pnpm format          # Format files with Prettier
pnpm format:check    # Verify formatting without modifying files
pnpm test            # Run Vitest unit & sanitized adapter fixture tests
pnpm test:e2e        # Run Playwright Chrome MV3 E2E test against mocked Web K
pnpm build           # Production Chrome MV3 build (.output/chrome-mv3)
pnpm build:firefox   # Production Firefox build (.output/firefox-mv2)
```

### Verification Coverage

- **Unit & adapter tests (`pnpm test`):** Covers filename sanitization/templates, exponential-backoff retry/abort, bounded concurrency queue, `Content-Range` parsing + chunked `206` retries + `FileSystemSink` streaming, `chrome.storage.local` settings clamping via `fakeBrowser`, and Web K / Web A DOM adapters against sanitized HTML fixtures.
- **End-to-end test (`pnpm test:e2e`):** Launches Playwright Chromium with the unpacked `.output/chrome-mv3` extension loaded, toggles **Ask where to save large files** in `options.html`, intercepts `https://web.telegram.org/k/` with a mocked page + `206 Partial Content` Range video stream, clicks **DOWNLOAD**, verifies the saved file byte length, and checks `popup.html`.
- **CI:** [.github/workflows/ci.yml](.github/workflows/ci.yml) runs formatting, typecheck, lint, unit tests, Chrome & Firefox builds, and Playwright E2E on every push/PR and on a nightly cron schedule to catch regressions early.

---

## Scope & Non-Goals

Permanently **out of scope**:

- Bypassing **Restrict Saving Content** (`no-forwards`) on protected channels or chats
- Accessing chats or media the user cannot already view in Telegram Web
- User accounts, telemetry, analytics, ads, external servers, or remote code
- Telegram Desktop or mobile native apps

---

## Troubleshooting & FAQ

- **A video says the media stream isn't loaded yet:**
  Telegram Web K often delays attaching the `/k/stream/...` URL to `<video>` until playback begins. Click play on the video for a second, then click **DOWNLOAD**.
- **Chrome asks me where to save every video:**
  That is **Ask where to save large files** enabling direct-to-disk streaming so 1 GB+ videos don't fill RAM. You can disable it in **Settings** to auto-save to your `Downloads` folder.
- **Inline buttons stopped appearing after a Telegram Web update:**
  Telegram updates its DOM classes periodically. See [docs/selectors.md](docs/selectors.md) to update `src/adapters/webK.ts` or `src/adapters/webA.ts`, or open a report using the [Bug Report template](.github/ISSUE_TEMPLATE/bug_report.yml) _(never paste private messages or personal URLs)_.

---

## Contributing, Security & License

- Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.
- Please note the **clean-room rule** in [docs/research.md](docs/research.md): both `morethanwords/tweb` and `Neet-Nestor/Telegram-Media-Downloader` are GPLv3, so do not copy code from GPLv3 repositories into this MIT-licensed project.
- Report security issues privately via [SECURITY.md](SECURITY.md).
- Released under the [MIT License](LICENSE).
