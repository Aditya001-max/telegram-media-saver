# Phase 0 Research: Telegram Web K Media Serving & Reference Analysis

> **Status:** Initial source & architecture research completed from public repositories (`morethanwords/tweb`, `Neet-Nestor/Telegram-Media-Downloader`) and Chrome MV3 specifications.  
> **Next action:** Complete the [Live DevTools Verification Checklist](#6-live-devtools-verification-checklist) against an authenticated `https://web.telegram.org/k/` session and fill in the observed values below before starting Phase 2/4 implementation.

---

## 1. Reference Analysis

### 1.1 Closed-Source Reference (`telegramdownloadhelper`)

Observed UX & limitations documented in the build plan:

- **UX to adopt:** Inline `DOWNLOAD` / `DOWNLOAD AUDIO` button under media items with inline progress text, toolbar popup with detected media list, checkboxes, `Download Selected`, badge count, and later Channel Info batch controls (`Download all media` / `Download Month Content`).
- **Limitations to improve upon:**
  - Videos often require clicking play first before the stream URL appears in the DOM.
  - Switching chats breaks active downloads (likely because DOM references/observers are tied to the active chat view).
  - Buttons sometimes require a page refresh to appear (stale/unhandled `MutationObserver` mount transitions).
  - Closed source with no stated privacy policy or minimal-permission guarantees.

### 1.2 Open-Source Userscript Reference (`Neet-Nestor/Telegram-Media-Downloader`)

- **Repository:** `https://github.com/Neet-Nestor/Telegram-Media-Downloader` (main script: `src/tel_download.js`)
- **License:** **GNU General Public License v3.0 (GPLv3)**

> [!IMPORTANT]
> **License Compatibility Warning:**  
> Both `Neet-Nestor/Telegram-Media-Downloader` and Telegram Web K (`morethanwords/tweb`) are licensed under **GPLv3**. If _Media Saver for Telegram Web_ is released under **MIT** or **Apache 2.0**, **do not copy code** from either repository. Use this research solely as behavioral documentation and implement all extension code clean-room. (If GPLv3 code is reused, the entire extension must be licensed under GPLv3.)

> [!NOTE]
> **Scope Boundary Difference:**  
> `Neet-Nestor/Telegram-Media-Downloader` explicitly targets bypassing "Restrict Saving Content" (`noforwards`) in protected chats/channels. Per our project scope, bypassing content-saving restrictions is **permanently out of scope**. Our Web K adapter must detect restricted chats/media and avoid injecting active download actions (or clearly show that saving is restricted).

**How `Neet-Nestor` solves video/audio streaming (`tel_download_video` / `tel_download_audio`):**

1. Sends sequential `fetch(url, { method: "GET", headers: { Range: \`bytes=${_next_offset}-\` } })` requests (open-ended range, letting the server/service worker decide chunk size).
2. Validates HTTP status is `200` or `206`.
3. Validates `Content-Type` (e.g., `video/*`).
4. Parses `Content-Range` with `/^bytes (\d+)-(\d+)\/(\d+)$/` to extract `startOffset`, `endOffset`, and `totalSize`, checks for gaps, updates progress, and advances `_next_offset = endOffset + 1`.
5. Accumulates chunks in `_blobs` and creates a final `Blob` to trigger download.
   - **What we will do better in Phase 6:** Accumulating chunks in `_blobs` holds the full file in RAM (crashing tabs on 1 GB+ videos). We will stream chunks directly to disk via the File System Access API where supported, keeping Blob assembly only as a small-file/fallback path.

---

## 2. How Telegram Web K (`morethanwords/tweb`) Serves Media

Telegram Web K (`https://web.telegram.org/k/`) is an open-source SolidJS client (`morethanwords/tweb`) that **ships source maps in production builds**, allowing contributors to inspect `src/lib/serviceWorker/` and `src/components/` directly in Chrome DevTools Sources.

### 2.1 The 6 Phase 0 Questions

#### 1. Exact stream URL pattern and how to read it

- **Architecture:** Web K registers a Service Worker (`sw.ts` / `src/lib/serviceWorker/`) that intercepts virtual `/stream/...` requests (under `/k/stream/...` on `web.telegram.org/k/`).
- **URL structure:** The path after `stream/` carries a URI-encoded JSON payload describing the MTProto file location and metadata, with fields including:
  - `dcId` — Telegram Data Center ID (e.g., `1`, `2`, `5`)
  - `location` — MTProto file location object (e.g., `inputDocumentFileLocation` with `id`, `access_hash`, `file_reference`)
  - `size` — exact byte size
  - `mimeType` — MIME type (e.g., `video/mp4`, `audio/ogg`)
  - `fileName` — original filename
- **Images & small files:** Cached/decoded images and small media typically appear as `blob:https://web.telegram.org/...` URLs on `<img>`, `<audio>`, or `<video>` tags once loaded.
- **How to read it:** From the `<video>` or `<audio>` element's `src` (or `<source>` child) once Web K initializes the player/stream. Because Web K often lazy-initializes `<video>` until playback starts, clicking a video bubble or triggering preload may be required before the `src` appears in the DOM.
- **To verify live:** Confirm exact `/k/stream/` prefix, exact JSON schema in current production Web K, and whether `<video>` `src` is populated on hover/click/Media Viewer open.

#### 2. `Content-Range` and total size in responses

- **Partial responses (`206 Partial Content`):** The Web K Service Worker responds to `Range` requests with status `206`, `Accept-Ranges: bytes`, `Content-Length`, and `Content-Range: bytes <start>-<end>/<total>`.
- **Full responses (`200 OK`):** Small files or non-ranged requests may return `200 OK` without `Content-Range`, in which case total size comes from `Content-Length` (or the stream URL JSON `size` field / `Blob.size`).
- **Design takeaway for `downloader.ts`:**
  - Do not assume `Range: bytes=0-0` always returns a 1-byte `206` with `Content-Range`; handle both `206` (parse `Content-Range`) and `200` (single-shot response).
  - Also note the open-ended request strategy (`Range: bytes=${offset}-`), which avoids guessing chunk boundaries if the Service Worker aligns/clamps returned chunks itself.

#### 3. Maximum chunk size the worker accepts

- **MTProto protocol constraint:** Telegram's `upload.getFile` enforces a **1 MB (`1,048,576` bytes)** chunk alignment boundary:
  $$\lfloor \text{offset} / 1048576 \rfloor = \lfloor (\text{offset} + \text{limit} - 1) / 1048576 \rfloor$$
  Requests that cross a 1 MB boundary are invalid at the MTProto layer and must be split or aligned.
- **Standard chunk sizes in Web K:** `524288` bytes (512 KB) and `1048576` bytes (1 MB).
- **Design takeaway:**
  - Using `512 KB` (`524288`) or `1 MB` (`1048576`) aligned ranges—or sending open-ended `Range: bytes=${nextOffset}-` and advancing `nextOffset = end + 1` from the response's `Content-Range`—keeps every chunk aligned with Web K's Service Worker.
  - **To verify live:** Test `Range: bytes=0-0`, `bytes=0-524287`, `bytes=0-1048575`, `bytes=0-2097151`, and `bytes=0-` against a live stream URL to record the exact max chunk size Web K returns per request.

#### 4. Where filename, MIME type, duration, and message ID live

| Metadata           | Primary Source                                               | Fallback / DOM Source (to verify live)                                                                                     |
| ------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **Message ID**     | `data-mid` attribute on `.bubble`                            | Nearest ancestor `[data-mid]`                                                                                              |
| **Chat / Peer ID** | `data-peer-id` attribute on `.bubble` / chat container       | Active chat URL hash / header                                                                                              |
| **Filename**       | `fileName` inside decoded `/k/stream/` JSON                  | Document title DOM node (e.g., `.document-name`); synthesized from `peerId_mid_date.ext` when missing (photos/voice notes) |
| **MIME type**      | `mimeType` inside `/k/stream/` JSON or `Content-Type` header | `blob.type` for `blob:` URLs; DOM media type                                                                               |
| **File size**      | `size` inside `/k/stream/` JSON or `Content-Range` `/total`  | `Content-Length` header or DOM size label (e.g., `.document-size`)                                                         |
| **Duration**       | Media element `duration` once metadata loaded                | DOM timestamp/duration badge (e.g., `.video-time`, audio duration node)                                                    |

#### 5. How DOM nodes map to messages (for reliable button mounting)

- **Chat message list:** Messages are rendered as `.bubble` elements inside `.bubbles-group` / `.bubbles-inner`, tagged with `data-mid` (message ID) and `data-peer-id` (peer ID).
- **Media Viewer overlay:** Full-screen photo/video inspection renders inside a modal overlay (`#MediaViewer` / `.media-viewer-whole` variants).
- **Key edge cases to check live:**
  1. **Virtualization / DOM recycling:** Scrolling far up/down in Web K removes and re-inserts `.bubble` nodes. Tracking elements in a `WeakSet<Element>` prevents duplicate buttons on existing nodes, while `MutationObserver` re-attaches buttons when scrolled back into view.
  2. **Media albums (grouped messages):** Multiple photos/videos can appear inside a single `.bubble` (each item has its own `data-mid` or media container). Buttons must attach per media item, not just once per `.bubble`.
  3. **In-flight loading / placeholder state:** Media may first render as a blurred thumbnail before the full `blob:` or `stream/` URL is ready.
  4. **Restricted chats (`noforwards`):** Identify the exact DOM class/flag Web K applies when saving/forwarding is restricted so the adapter respects it.

#### 6. What happens to a stream URL when the user switches chats

- **DOM effect:** Switching chats unmounts the current chat's `.bubble` and `<video>`/`<audio>` elements from the DOM. Any logic that reads `videoEl.src` during the download loop will fail as soon as the user navigates away.
- **Service Worker effect:** Because the `/k/stream/<encoded-json>` URL is self-contained (`dcId`, `location`, `size`, `mimeType`, `fileName`), the Service Worker **can** continue serving `Range` requests for that URL even after the chat DOM unmounts—as long as:
  1. The `web.telegram.org/k/` tab and its Service Worker remain open,
  2. Our content script caches the captured `streamUrl` string in memory (keyed by `peerId:mid`) before starting the download rather than re-reading the DOM per chunk, and
  3. Telegram's MTProto `file_reference` inside `location` has not expired (if it expires during a long pause, re-opening the message/chat is required to refresh `file_reference`).
- **To verify live:** Start a console Range-fetch loop on a captured `/k/stream/` URL, switch chats mid-download, and confirm whether requests keep returning `206` cleanly or get throttled/aborted by Web K's download manager.

---

## 3. Critical Architectural Findings for Implementation

### 3.1 `showSaveFilePicker()` User Gesture Constraint in MV3 Content Scripts (Phases 6 & 7)

Chrome enforces **Transient User Activation** on `window.showSaveFilePicker()`. In an MV3 content script:

- Calling `await chrome.runtime.sendMessage(...)` or `await fetch(probe)` **before** `window.showSaveFilePicker()` consumes the user gesture and throws:
  `DOMException: Failed to execute 'showSaveFilePicker' on 'Window': Must be handling a user gesture to show a file picker.`
- **Required pattern for single-click large downloads:** Call `window.showSaveFilePicker({ suggestedName })` **immediately** inside the inline button click handler _before_ any `await fetch(...)` or `sendMessage(...)`.
- **Impact on Popup Batch Downloads (Phase 7):** When a user clicks `Download Selected` inside the extension **popup**, the popup click's user activation does **not** transfer to the content script via `chrome.runtime.sendMessage`. Options to handle Phase 7 batch streaming cleanly:
  1. Use `Blob` + `chrome.downloads` / `<a download>` for normal-sized files in batch mode, OR
  2. For 1 GB+ batch downloads, check `showDirectoryPicker()` (needs user gesture in the right context) or warn/prompt per-file, and test cross-context behavior early in Phase 6/7.

### 3.2 Same-Origin Fetch Constraint

`/k/stream/...` URLs are intercepted exclusively by `web.telegram.org`'s Service Worker. The MV3 extension background service worker **cannot** fetch `/k/stream/...` or `blob:https://web.telegram.org/...` URLs directly. All media chunk fetching must run inside the `web.telegram.org` content script (while the extension background worker acts strictly as coordinator for queue state, concurrency, and badge count).

---

## 4. Clean-Room Console Verification Snippet (Phase 0 Exit Gate)

Per Section 9 (_"Done when: you can manually fetch a full video by Range requests from the DevTools console"_), run this snippet in Chrome DevTools on `https://web.telegram.org/k/` while a video is playing/loaded:

```js
// 1. Inspect the active video element's src
const video = document.querySelector('video');
console.log('video.src =', video?.src);

// 2. Test a single Range probe and log headers
async function probeStream(url) {
  for (const range of ['bytes=0-0', 'bytes=0-524287', 'bytes=0-1048575', 'bytes=0-']) {
    const res = await fetch(url, { headers: { Range: range } });
    console.log(range, '->', res.status, {
      contentRange: res.headers.get('Content-Range'),
      contentLength: res.headers.get('Content-Length'),
      contentType: res.headers.get('Content-Type'),
      acceptRanges: res.headers.get('Accept-Ranges'),
    });
    await res.arrayBuffer();
  }
}

// 3. Fetch full video via open-ended Range requests (verify loop + chat-switch survival)
async function testFullRangeDownload(url) {
  let nextOffset = 0;
  let total = null;
  const chunks = [];

  while (total === null || nextOffset < total) {
    const res = await fetch(url, { headers: { Range: `bytes=${nextOffset}-` } });
    if (res.status !== 200 && res.status !== 206) {
      throw new Error(`Unexpected status: ${res.status}`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    chunks.push(buf);

    const cr = res.headers.get('Content-Range');
    if (cr) {
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(cr);
      if (!m) throw new Error(`Unexpected Content-Range: ${cr}`);
      const end = Number(m[2]);
      total = Number(m[3]);
      nextOffset = end + 1;
      console.log(`Chunk ${m[1]}-${end} / ${total} (${((nextOffset / total) * 100).toFixed(1)}%)`);
    } else {
      // 200 OK full response
      total = buf.byteLength;
      nextOffset = total;
      console.log(`Full 200 response: ${total} bytes`);
    }
  }
  console.log('Download complete, total bytes:', total, 'chunks:', chunks.length);
  return new Blob(chunks, { type: 'video/mp4' });
}
```

---

## 5. Sanitized Fixture Policy (For Phase 2+ Adapter Tests)

Never commit real chat content, usernames, phone numbers, avatars, or private URLs to `tests/` fixtures:

- Replace message text with placeholder strings (`"Sample message"`).
- Replace `data-peer-id`, `data-mid`, and `access_hash` / `file_reference` with synthetic values (`"1000001"`, `"42"`).
- Replace `src="blob:..."` and `/k/stream/...` payloads with dummy test strings.

---

## 6. Live DevTools Verification Checklist

Run these checks on `https://web.telegram.org/k/` and fill in the observed results:

- [ ] **Q1 (Stream URL):** Record exact URL pattern (`https://web.telegram.org/k/stream/...`) and JSON keys (`dcId`, `location`, `size`, `mimeType`, `fileName`, others?).
- [ ] **Q1b (Trigger behavior):** Confirm whether `<video>` `src` appears before clicking play, on hover, on click, or only inside Media Viewer.
- [ ] **Q2 (`Content-Range`):** Confirm exact `status` and `Content-Range` returned for `bytes=0-0` vs `bytes=0-` vs small (< 512 KB) videos.
- [ ] **Q3 (Max chunk size):** Record the exact byte size returned per `Range: bytes=0-` request and maximum accepted `Range: bytes=start-end` size before clamping/error.
- [ ] **Q4 (Metadata selectors):** Record exact live CSS selectors/attributes in Web K for:
  - [ ] Photo bubble
  - [ ] Video bubble (inline + video note)
  - [ ] Album / grouped media item
  - [ ] Audio track & voice message
  - [ ] Document attachment (filename + size)
  - [ ] Media Viewer modal
  - [ ] Restricted (`noforwards`) chat/channel indicator
- [ ] **Q5 (Message mapping):** Confirm `data-mid` / `data-peer-id` placement for single bubbles vs albums vs channel posts.
- [ ] **Q6 (Chat switch survival):** Run `testFullRangeDownload(video.src)`, switch to another chat mid-download, and record whether the loop completes with `206` responses or fails/stalls.
- [ ] **Phase 0 Exit Gate:** Confirm `testFullRangeDownload(video.src)` downloads a playable video from DevTools console.
