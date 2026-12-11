import type { MediaKind } from '../shared/protocol';
import {
  buildMediaId,
  dedupeTopLevelCandidates,
  extractMediaElementSrc,
  mountInSlot,
  parseDurationLabel,
  parseHumanSize,
  parseStreamPayload,
  resolveMaybeRelativeUrl,
} from './shared';
import type { MediaMetadata, TelegramAdapter } from './types';

const WEBA_MEDIA_SELECTOR = [
  '.Message .media-inner',
  '.Message .Audio',
  '.Message .File',
  '.Message .RoundVideo',
  '.Message .VideoPlayer',
  '[data-message-id] .media-inner',
  '[data-message-id] .File',
  '[data-message-id] .Audio',
  '[data-message-id] .VideoPlayer',
  '#MediaViewer .MediaViewerSlide--active',
  '#MediaViewer .MediaViewerSlide',
].join(', ');

const WEBA_RESTRICTED_SELECTOR = '.no-forwards, .is-protected, [data-is-protected="true"]';

function inferWebAKind(item: Element, streamMime?: string): MediaKind {
  if (streamMime) {
    if (streamMime.startsWith('video/')) return 'video';
    if (streamMime.startsWith('audio/')) {
      return item.closest('.Audio.is-voice, .voice-message') ? 'voice' : 'audio';
    }
    if (streamMime.startsWith('image/')) return 'photo';
  }
  if (item.matches('.Audio') || item.querySelector('audio')) {
    return item.matches('.is-voice') ? 'voice' : 'audio';
  }
  if (item.matches('.File') || item.querySelector('.file-title')) {
    return 'document';
  }
  if (item.matches('.VideoPlayer, .RoundVideo') || item.querySelector('video, .video-duration')) {
    return 'video';
  }
  return 'photo';
}

function defaultMimeForKind(kind: MediaKind): string {
  switch (kind) {
    case 'photo':
      return 'image/jpeg';
    case 'video':
      return 'video/mp4';
    case 'audio':
      return 'audio/mpeg';
    case 'voice':
      return 'audio/ogg';
    case 'document':
      return 'application/octet-stream';
  }
}

export const webAAdapter: TelegramAdapter = {
  client: 'webA',

  matches(doc: Document, url: URL): boolean {
    if (url.pathname.startsWith('/a')) return true;
    return Boolean(doc.querySelector('#MiddleColumn, .messages-container, #MediaViewer'));
  },

  isRestrictedChat(root: ParentNode): boolean {
    if (root.nodeType === 9) {
      const activeScope =
        root.querySelector('#MiddleColumn .MessageList.active') ??
        root.querySelector('#MiddleColumn');
      if (!activeScope) return false;
      return Boolean(
        activeScope.matches(WEBA_RESTRICTED_SELECTOR) ||
        activeScope.querySelector(WEBA_RESTRICTED_SELECTOR),
      );
    }
    return Boolean(root.querySelector(WEBA_RESTRICTED_SELECTOR));
  },

  findMediaItems(root: ParentNode): Element[] {
    const raw = Array.from(root.querySelectorAll(WEBA_MEDIA_SELECTOR)).filter((el) => {
      if (el.closest('.StickerView, .Avatar')) return false;
      return Boolean(
        el.querySelector('img, video, audio, .file-title, .title') || el.matches('.File, .Audio'),
      );
    });
    return dedupeTopLevelCandidates(raw);
  },

  getStreamUrl(item: Element): string | null {
    const kind = inferWebAKind(item);
    return extractMediaElementSrc(item, kind);
  },

  getMediaInfo(item: Element): MediaMetadata {
    const messageEl = item.closest('.Message, [data-message-id]');
    const mid =
      messageEl?.getAttribute('data-message-id') ||
      item.getAttribute('data-message-id') ||
      'unknown';
    const peerEl =
      item.closest('[data-peer-id]') ?? item.ownerDocument.querySelector('[data-peer-id]');
    const peerId = peerEl?.getAttribute('data-peer-id') || 'unknown';

    const streamUrl = this.getStreamUrl(item);
    const streamMeta = parseStreamPayload(streamUrl);
    const kind = inferWebAKind(item, streamMeta?.mimeType);
    const mimeType = streamMeta?.mimeType || defaultMimeForKind(kind);

    const fileTitle = item.querySelector('.file-title, .Audio .title')?.textContent?.trim();
    const filename = streamMeta?.fileName || fileTitle || `${kind}_${mid}`;

    const sizeText = item.querySelector('.file-subtitle, .Audio .meta')?.textContent;
    const sizeBytes = streamMeta?.size ?? parseHumanSize(sizeText);

    const durationText = item.querySelector('.video-duration, .Audio .duration')?.textContent;
    const mediaEl = item.querySelector('video, audio') as HTMLMediaElement | null;
    const durationSec =
      mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0
        ? Math.round(mediaEl.duration)
        : parseDurationLabel(durationText);

    const chatTitle = item.ownerDocument
      .querySelector('.ChatInfo .fullName, .MiddleHeader .fullName')
      ?.textContent?.trim();

    const restricted = Boolean(
      item.closest(WEBA_RESTRICTED_SELECTOR) || messageEl?.matches(WEBA_RESTRICTED_SELECTOR),
    );

    const monthLabel = item
      .closest('.MediaDateGroup, .shared-media-group')
      ?.querySelector('.date-header, .month-title')
      ?.textContent?.trim();

    return {
      id: buildMediaId('webA', peerId, mid, item, kind),
      client: 'webA',
      peerId,
      mid,
      kind,
      filename,
      mimeType,
      sizeBytes,
      durationSec,
      chatTitle,
      restricted,
      monthLabel,
    };
  },

  mountButton(item: Element, button: HTMLElement): void {
    const target = item.closest('.Message .message-content, .File, .Audio') ?? item;
    mountInSlot(target, button);
  },

  async requestPreload(item: Element): Promise<string | null> {
    const existing = this.getStreamUrl(item);
    if (existing) return existing;

    const kind = inferWebAKind(item);
    const doc = item.ownerDocument;
    const hadViewerOpen = Boolean(doc.querySelector('#MediaViewer'));
    const clickTarget =
      item.querySelector<HTMLElement>(
        '.video-play, .file-icon, .media-inner, .VideoPlayer, button:not(.tgms-btn):not(.tgms-cancel-btn), video, audio',
      ) ?? (item as HTMLElement);
    clickTarget.click();

    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const inlineUrl = this.getStreamUrl(item);
      if (inlineUrl) return inlineUrl;

      if (kind === 'video' || kind === 'document') {
        const viewerMedia = doc.querySelector<HTMLMediaElement>(
          '#MediaViewer .MediaViewerSlide--active video, #MediaViewer video, #MediaViewer .MediaViewerSlide--active audio',
        );
        const rawUrl =
          viewerMedia?.getAttribute('src') ||
          viewerMedia?.currentSrc ||
          viewerMedia?.querySelector('source[src]')?.getAttribute('src');
        if (rawUrl) {
          const resolved = resolveMaybeRelativeUrl(rawUrl, doc);
          if (!hadViewerOpen) {
            doc
              .querySelector<HTMLElement>(
                '#MediaViewer button[aria-label="Close"], #MediaViewer .MediaViewerActions button[title="Close"], #MediaViewer .icon-close',
              )
              ?.closest('button')
              ?.click();
          }
          return resolved;
        }
      }
    }

    return this.getStreamUrl(item);
  },

  triggerNativeDownload(item: Element): boolean {
    const clickable =
      item.querySelector<HTMLElement>('.file-icon, .File, .action-button, button:not(.tgms-btn)') ??
      (item.matches('.File') ? (item as HTMLElement) : null);
    if (!clickable) return false;
    clickable.click();
    return true;
  },

  findChannelInfoHeader(root: ParentNode): Element | null {
    return root.querySelector('.SharedMedia .tabs, .RightColumn .shared-media-header');
  },

  getChannelScrollContainer(root: ParentNode): HTMLElement | null {
    return root.querySelector<HTMLElement>(
      '.RightColumn .custom-scroll, .SharedMedia .custom-scroll',
    );
  },

  findChannelMediaTiles(root: ParentNode): Element[] {
    return Array.from(
      root.querySelectorAll('.SharedMedia .MediaItem, .SharedMedia .File, .SharedMedia .Audio'),
    );
  },
};
