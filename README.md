# Media Saver for Telegram Web

An auditable, minimal-permission, zero-telemetry browser extension for saving photos, audio, voice messages, documents, and large videos from Telegram Web.

> **Disclaimer:** This project is unofficial and is not affiliated with, endorsed by, or connected to Telegram. Users are responsible for respecting copyright and Telegram's Terms of Service. Saving content from chats with **Restrict Saving Content** enabled is intentionally unsupported.

## Features

- **One-click inline downloads:** Injects `DOWNLOAD` / `DOWNLOAD AUDIO` buttons directly on media items in Web K (`/k`) and Web A (`/a`).
- **Large-file disk streaming:** Streams chunked `Range` downloads directly to disk via the File System Access API (`showSaveFilePicker`) when triggered from inline buttons, keeping tab memory flat on 1 GB+ videos, with an automatic Blob fallback.
- **Progress, cancel, and retry:** Live percentage indicator, instant `AbortController` cancellation, and exponential backoff retry on transient errors.
- **Batch popup:** View detected media for the current tab, filter by type, select items, and run bounded-concurrency downloads (`1–5` parallel).
- **Channel Shared Media controls:** `Download all media` and `Download month` helpers with a `Stop` button and scroll rate limiting.
- **Customizable filenames:** Sanitized templates using `{chat}`, `{peerId}`, `{mid}`, `{date}`, `{time}`, `{name}`, `{type}`, and `{ext}`.

## Permissions

| Permission                   | Why it is needed                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `storage`                    | Save your filename template, concurrency, and download preferences locally via `chrome.storage.local` |
| `https://web.telegram.org/*` | Detect media elements and fetch media chunks from the same origin as Telegram Web                     |

Zero analytics, zero ads, zero remote code, and zero network requests to any server other than `web.telegram.org`.

## Installation (Unpacked)

1. Install dependencies and build:
   ```bash
   pnpm install
   pnpm build
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `.output/chrome-mv3`.
3. For Firefox, run `pnpm build:firefox` and load `.output/firefox-mv3/manifest.json` via `about:debugging`.

## Development

```bash
pnpm dev           # Watch mode (Chrome)
pnpm dev:firefox   # Watch mode (Firefox)
pnpm typecheck     # TypeScript check
pnpm lint          # ESLint
pnpm test          # Unit + sanitized adapter fixture tests
pnpm test:e2e      # Playwright E2E against mocked Web K page
pnpm zip           # Release zip for Chrome Web Store
pnpm zip:firefox   # Release zip for Firefox Add-ons
```

## Documentation

- [Phase 0 Research & DevTools Checklist](docs/research.md)
- [Architecture](docs/architecture.md)
- [Selector Maintenance Guide](docs/selectors.md)
- [Privacy Policy](docs/privacy.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)

## License

[MIT](LICENSE)
