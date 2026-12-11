# Selector Maintenance Guide

When Telegram Web updates its DOM, inline download buttons or metadata extraction may break. All selectors are isolated to `src/adapters/webK.ts` and `src/adapters/webA.ts`.

## Quick Fix Workflow

1. Open `https://web.telegram.org/k/` (or `/a/`) in Chrome DevTools.
2. Inspect the broken media element (photo, video, round video, audio, voice message, document, or channel Shared Media panel).
3. Update only the matching selector or attribute lookup in:
   - `src/adapters/webK.ts` for `/k/`
   - `src/adapters/webA.ts` for `/a/`
4. Add or update a **sanitized** HTML snippet in `tests/fixtures/` (never include real chat text, usernames, phone numbers, avatars, or live file references).
5. Run `pnpm test` and `pnpm build` to verify unit and fixture checks pass.

## Expected Adapter Contract

Every adapter implements `TelegramAdapter` (`src/adapters/types.ts`):

- `findMediaItems(root)` — returns canonical top-level media elements.
- `getMediaInfo(item)` — extracts `peerId`, `mid`, `kind`, `filename`, `mimeType`, `sizeBytes`, `durationSec`, and `restricted`.
- `getStreamUrl(item)` — extracts the `blob:`, `data:`, or `/stream/` URL.
- `mountButton(item, button)` — injects the `.tgms-slot` wrapper safely without duplicating slots.
- `isRestrictedChat(root)` — returns `true` when saving/forwarding is restricted.
