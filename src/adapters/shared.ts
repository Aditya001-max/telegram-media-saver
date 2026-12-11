import type { ClientFlavor, MediaKind } from '../shared/protocol';

export interface StreamPayloadMetadata {
  fileName?: string;
  mimeType?: string;
  size?: number;
}

/**
 * Decodes metadata JSON embedded in Telegram Web stream URLs (e.g. `/k/stream/{...}`).
 */
export function parseStreamPayload(url: string | null | undefined): StreamPayloadMetadata | null {
  if (!url) return null;
  const marker = '/stream/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;

  const encoded = url
    .slice(idx + marker.length)
    .split('?')[0]
    ?.split('#')[0];
  if (!encoded) return null;

  try {
    const decoded = decodeURIComponent(encoded);
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    return {
      fileName: typeof parsed.fileName === 'string' ? parsed.fileName : undefined,
      mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : undefined,
      size:
        typeof parsed.size === 'number' && Number.isFinite(parsed.size) ? parsed.size : undefined,
    };
  } catch {
    return null;
  }
}

/** Parses human-readable size strings such as `14.2 MB` or `512 KB` into approximate bytes. */
export function parseHumanSize(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const match = /([\d.]+)\s*(B|KB|KiB|MB|MiB|GB|GiB)\b/i.exec(raw);
  if (!match) return undefined;
  const value = Number(match[1]);
  const unit = match[2]?.toUpperCase();
  if (!Number.isFinite(value) || !unit) return undefined;

  const multipliers: Record<string, number> = {
    B: 1,
    KB: 1024,
    KIB: 1024,
    MB: 1024 ** 2,
    MIB: 1024 ** 2,
    GB: 1024 ** 3,
    GIB: 1024 ** 3,
  };
  const mult = multipliers[unit];
  return mult ? Math.round(value * mult) : undefined;
}

/** Parses `mm:ss` or `hh:mm:ss` duration labels into total seconds. */
export function parseDurationLabel(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const match = /\b(?:(\d+):)?(\d{1,2}):(\d{2})\b/.exec(raw.trim());
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  return hours * 3600 + mins * 60 + secs;
}

/** Builds a deterministic, collision-resistant ID for a detected media item inside a bubble. */
export function buildMediaId(
  client: ClientFlavor,
  peerId: string,
  mid: string,
  item: Element,
  kind: MediaKind,
): string {
  const bubble = item.closest('[data-mid], [data-message-id]');
  if (!bubble) {
    return `${client}:${peerId}:${mid}:${kind}:0`;
  }
  const siblings = Array.from(
    bubble.querySelectorAll('video, audio, img, .media-photo, .media-video, .document-container'),
  );
  const index = Math.max(0, siblings.indexOf(item));
  return `${client}:${peerId}:${mid}:${kind}:${index}`;
}

/** Extracts the active `src` or download anchor URL from an element or nested media tag. */
export function extractMediaElementSrc(item: Element, kind?: MediaKind): string | null {
  let selector: string;
  if (kind === 'video') {
    selector = 'video';
  } else if (kind === 'audio' || kind === 'voice') {
    selector = 'audio';
  } else if (kind === 'photo') {
    selector =
      'img:not(.thumbnail):not(.emoji):not(.avatar-photo), img:not(.emoji):not(.avatar-photo)';
  } else if (kind === 'document') {
    selector = 'video, audio';
  } else {
    selector = 'video, audio, img:not(.emoji):not(.avatar-photo)';
  }

  const direct = item.matches(selector) ? item : item.querySelector(selector);
  if (direct) {
    const attrSrc = direct.getAttribute('src');
    if (attrSrc && !attrSrc.startsWith('data:image/gif')) {
      return resolveMaybeRelativeUrl(attrSrc, item.ownerDocument);
    }

    const currentSrc = (direct as HTMLMediaElement).currentSrc;
    if (currentSrc) {
      return resolveMaybeRelativeUrl(currentSrc, item.ownerDocument);
    }

    const sourceChild = direct.querySelector('source[src]');
    const sourceSrc = sourceChild?.getAttribute('src');
    if (sourceSrc) {
      return resolveMaybeRelativeUrl(sourceSrc, item.ownerDocument);
    }
  }

  const link = item.querySelector('a[href*="/stream/"], a[href^="blob:"], a[download][href]');
  const href = link?.getAttribute('href');
  return href ? resolveMaybeRelativeUrl(href, item.ownerDocument) : null;
}

export function resolveMaybeRelativeUrl(raw: string, doc: Document): string {
  if (raw.startsWith('blob:') || raw.startsWith('data:') || /^https?:\/\//i.test(raw)) {
    return raw;
  }
  let base =
    doc.baseURI && doc.baseURI !== 'about:blank' ? doc.baseURI : 'https://web.telegram.org/';
  try {
    const parsedBase = new URL(base);
    if ((parsedBase.pathname === '/a' || parsedBase.pathname === '/k') && !raw.startsWith('/')) {
      parsedBase.pathname = `${parsedBase.pathname}/`;
      base = parsedBase.toString();
    }
    return new URL(raw, base).toString();
  } catch {
    return raw;
  }
}

/** Mounts an extension button cleanly inside a dedicated wrapper without duplicating slots. */
export function mountInSlot(container: Element, button: HTMLElement): void {
  const existing = container.querySelector(':scope > .tgms-slot');
  if (existing) {
    existing.replaceChildren(button);
    return;
  }
  const slot = container.ownerDocument.createElement('div');
  slot.className = 'tgms-slot';
  slot.appendChild(button);
  container.appendChild(slot);
}

/** Filters candidate elements to exclude nested descendants already represented by a parent candidate. */
export function dedupeTopLevelCandidates(elements: Element[]): Element[] {
  const set = new Set(elements);
  return elements.filter((el) => {
    let parent = el.parentElement;
    while (parent) {
      if (set.has(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });
}
