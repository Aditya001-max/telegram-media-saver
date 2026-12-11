import type { MediaKind } from '../shared/protocol';
import {
  buildMediaId,
  dedupeTopLevelCandidates,
  extractMediaElementSrc,
  mountInSlot,
  parseDurationLabel,
  parseHumanSize,
  parseStreamPayload,
} from './shared';
import type { MediaMetadata, TelegramAdapter } from './types';

const WEBK_MEDIA_SELECTOR = [
  '.bubble .attachment .media-container',
  '.bubble .attachment .media-photo',
  '.bubble .attachment .media-video',
  '.bubble .document-container',
  '.bubble .audio-element',
  '.bubble .round-video-wrapper',
  '.media-viewer-whole .media-viewer-aspecter',
].join(', ');

const WEBK_RESTRICTED_SELECTOR = '.no-forwards, [data-noforwards="true"], .cant-save-media';

function inferKind(item: Element, streamMime?: string): MediaKind {
  if (streamMime) {
    if (streamMime.startsWith('video/')) return 'video';
    if (streamMime.startsWith('audio/')) {
      return item.closest('.audio-voice, .voice-message') ? 'voice' : 'audio';
    }
    if (streamMime.startsWith('image/')) return 'photo';
  }
  if (item.matches('.audio-element')) {
    return item.matches('.audio-voice') || item.querySelector('.audio-voice') ? 'voice' : 'audio';
  }
  if (item.matches('.document-container') || item.querySelector('.document-name')) {
    return 'document';
  }
  if (item.querySelector('audio')) {
    return item.querySelector('.audio-voice') ? 'voice' : 'audio';
  }
  if (
    item.matches('.media-video, .round-video-wrapper') ||
    item.querySelector('video, .video-time')
  ) {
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

export const webKAdapter: TelegramAdapter = {
  client: 'webK',

  matches(doc: Document, url: URL): boolean {
    if (url.pathname.startsWith('/k')) return true;
    return Boolean(doc.querySelector('.bubbles-inner, #column-center, .media-viewer-whole'));
  },

  isRestrictedChat(root: ParentNode): boolean {
    if (root.nodeType === 9) {
      const activeChat = root.querySelector('.chat.active') ?? root.querySelector('#column-center');
      if (!activeChat) return false;
      return Boolean(
        activeChat.matches(WEBK_RESTRICTED_SELECTOR) ||
        activeChat.querySelector(WEBK_RESTRICTED_SELECTOR),
      );
    }
    return Boolean(root.querySelector(WEBK_RESTRICTED_SELECTOR));
  },

  findMediaItems(root: ParentNode): Element[] {
    const raw = Array.from(root.querySelectorAll(WEBK_MEDIA_SELECTOR)).filter((el) => {
      // Skip non-media stickers or tiny avatars.
      if (el.closest('.sticker-container, .avatar')) return false;
      return Boolean(
        el.querySelector('img, video, audio, .document-name, .audio-title') ||
        el.matches('.document-container, .audio-element'),
      );
    });
    return dedupeTopLevelCandidates(raw);
  },

  getStreamUrl(item: Element): string | null {
    const kind = inferKind(item);
    return extractMediaElementSrc(item, kind);
  },

  getMediaInfo(item: Element): MediaMetadata {
    const bubble = item.closest('.bubble, [data-mid]');
    const mid = bubble?.getAttribute('data-mid') || item.getAttribute('data-mid') || 'unknown';
    const peerEl =
      item.closest('[data-peer-id]') ?? item.ownerDocument.querySelector('[data-peer-id]');
    const peerId = peerEl?.getAttribute('data-peer-id') || 'unknown';

    const streamUrl = this.getStreamUrl(item);
    const streamMeta = parseStreamPayload(streamUrl);
    const kind = inferKind(item, streamMeta?.mimeType);
    const mimeType = streamMeta?.mimeType || defaultMimeForKind(kind);

    const docName = item.querySelector('.document-name, .audio-title')?.textContent?.trim();
    const filename = streamMeta?.fileName || docName || `${kind}_${mid}`;

    const sizeText = item.querySelector('.document-size, .audio-subtitle')?.textContent;
    const sizeBytes = streamMeta?.size ?? parseHumanSize(sizeText);

    const durationText = item.querySelector('.video-time, .audio-time')?.textContent;
    const videoEl = item.querySelector('video, audio') as HTMLMediaElement | null;
    const durationSec =
      videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0
        ? Math.round(videoEl.duration)
        : parseDurationLabel(durationText);

    const chatScope = item.closest('.chat');
    const chatTitle = (chatScope ?? item.ownerDocument)
      .querySelector('.chat-info .peer-title, .top .peer-title')
      ?.textContent?.trim();

    const restricted = Boolean(
      item.closest(WEBK_RESTRICTED_SELECTOR) || bubble?.matches(WEBK_RESTRICTED_SELECTOR),
    );

    const monthLabel = item
      .closest('.search-super-month')
      ?.querySelector('.search-super-month-title, .date-group-title')
      ?.textContent?.trim();

    return {
      id: buildMediaId('webK', peerId, mid, item, kind),
      client: 'webK',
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
    const bubble = item.closest('.bubble');
    const target =
      item.closest('.attachment, .document-container, .audio-element') ??
      bubble?.querySelector('.bubble-content') ??
      item;
    mountInSlot(target, button);
  },

  triggerNativeDownload(item: Element): boolean {
    const clickable =
      item.querySelector<HTMLElement>('.document-ico, .document-download, .btn-circle') ??
      (item.matches('.document-container') ? (item as HTMLElement) : null);
    if (!clickable) return false;
    clickable.click();
    return true;
  },

  async requestPreload(item: Element): Promise<string | null> {
    const existing = this.getStreamUrl(item);
    if (existing) return existing;

    const kind = inferKind(item);
    const doc = item.ownerDocument;
    const hadViewerOpen = Boolean(doc.querySelector('.media-viewer-whole'));
    const playable = item.querySelector<HTMLElement>(
      '.btn-circle.video-play, .video-play, .audio-play, .media-photo, .media-video, video, audio',
    );
    playable?.click();

    for (let attempt = 0; attempt < 16; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const inlineUrl = this.getStreamUrl(item);
      if (inlineUrl) return inlineUrl;

      if (kind === 'video') {
        const viewerVideo = doc.querySelector<HTMLVideoElement>('.media-viewer-whole video');
        const viewerUrl =
          viewerVideo?.getAttribute('src') ||
          viewerVideo?.currentSrc ||
          viewerVideo?.querySelector('source[src]')?.getAttribute('src');
        if (viewerUrl) {
          const resolved =
            viewerUrl.startsWith('http') || viewerUrl.startsWith('blob:')
              ? viewerUrl
              : new URL(viewerUrl, doc.baseURI || 'https://web.telegram.org/k/').toString();
          if (!hadViewerOpen) {
            doc
              .querySelector<HTMLElement>(
                '.media-viewer-whole .media-viewer-close, .media-viewer-whole .btn-icon.tgico-close',
              )
              ?.click();
          }
          return resolved;
        }
      }
    }

    return this.getStreamUrl(item);
  },

  findChannelInfoHeader(root: ParentNode): Element | null {
    return root.querySelector(
      '.search-super-tabs, .profile-content .tabs-container, .shared-media-header',
    );
  },

  getChannelScrollContainer(root: ParentNode): HTMLElement | null {
    return root.querySelector<HTMLElement>(
      '.search-super-container .scrollable, .profile-content .scrollable',
    );
  },

  findChannelMediaTiles(root: ParentNode): Element[] {
    return Array.from(
      root.querySelectorAll(
        '.search-super-content-media .grid-item, .search-super-content-audio .audio-element, .search-super-content-documents .document-container',
      ),
    );
  },
};
