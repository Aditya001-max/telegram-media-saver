# Contributing

Thank you for helping improve Media Saver for Telegram Web!

## Setup

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

## Guidelines

1. **Keep selectors isolated:** Put Telegram Web DOM queries only inside `src/adapters/webK.ts` or `src/adapters/webA.ts`.
2. **Never commit real chat data:** All fixtures in `tests/fixtures/` must be synthetic and sanitized.
3. **Preserve scope & privacy:** Do not add telemetry, remote code, external network calls, or features that bypass `Restrict Saving Content`.
4. **License hygiene:** Do not copy code from GPLv3 repositories (`morethanwords/tweb`, `Neet-Nestor/Telegram-Media-Downloader`). Write clean-room code documented by behavior.
5. **Commit style:** Use concise imperative commits (e.g., `fix(webK): update video duration selector`).
