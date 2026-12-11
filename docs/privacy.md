# Privacy Policy

**Effective Date:** December 11, 2026

Media Saver for Telegram Web is a free, open-source browser extension designed for local, private use.

## Data Collection

- **No telemetry or analytics:** The extension does not collect usage statistics, crash reports, identifiers, or browsing history.
- **No external servers:** The extension makes zero network requests to any third-party server. Media files are fetched solely from the active `https://web.telegram.org` session in your browser.
- **No remote code:** All JavaScript, CSS, and HTML run strictly from the packaged extension bundle.

## Local Storage

User preferences (filename template, concurrency limit, save prompt preference, and throttling delays) are stored exclusively on your device via `chrome.storage.local`.

## Permissions Used

| Permission                   | Purpose                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `storage`                    | Persist user preferences locally on the device                 |
| `https://web.telegram.org/*` | Inject inline download buttons and fetch media on Telegram Web |

## Contact

For privacy or security questions, open an issue in the GitHub repository or follow `SECURITY.md`.
