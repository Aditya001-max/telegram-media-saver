import type { ClientFlavor, MediaKind } from '../shared/protocol';

export interface MediaMetadata {
  id: string;
  client: ClientFlavor;
  peerId: string;
  mid: string;
  kind: MediaKind;
  filename: string;
  mimeType: string;
  sizeBytes?: number;
  durationSec?: number;
  chatTitle?: string;
  restricted?: boolean;
  monthLabel?: string;
}

export interface TelegramAdapter {
  readonly client: ClientFlavor;
  matches(doc: Document, url: URL): boolean;
  findMediaItems(root: ParentNode): Element[];
  getMediaInfo(item: Element): MediaMetadata;
  getStreamUrl(item: Element): string | null;
  mountButton(item: Element, button: HTMLElement): void;
  isRestrictedChat(root: ParentNode): boolean;
  requestPreload?(item: Element): Promise<string | null>;
  triggerNativeDownload?(item: Element): boolean;
  findChannelInfoHeader?(root: ParentNode): Element | null;
  getChannelScrollContainer?(root: ParentNode): HTMLElement | null;
  findChannelMediaTiles?(root: ParentNode): Element[];
}
