export type MediaKind = 'photo' | 'video' | 'audio' | 'voice' | 'document';

export type ClientFlavor = 'webK' | 'webA';

export type DownloadStatus =
  'idle' | 'queued' | 'downloading' | 'completed' | 'error' | 'cancelled' | 'restricted';

export interface DetectedMediaItem {
  id: string;
  client: ClientFlavor;
  peerId: string;
  mid: string;
  kind: MediaKind;
  filename: string;
  mimeType: string;
  sizeBytes?: number;
  durationSec?: number;
  /** True when a stream or blob URL is already observable in the DOM. */
  hasStreamUrl: boolean;
  restricted?: boolean;
  status: DownloadStatus;
  progress: number;
  error?: string;
}

export type ExtensionMessage =
  | {
      type: 'DETECTED_ITEMS';
      client: ClientFlavor;
      items: DetectedMediaItem[];
      replace?: boolean;
    }
  | {
      type: 'START_DOWNLOAD';
      tabId?: number;
      itemIds: string[];
    }
  | {
      type: 'PROGRESS';
      itemId: string;
      loaded: number;
      total?: number;
      progress: number;
    }
  | {
      type: 'CANCEL';
      tabId?: number;
      itemId: string;
    }
  | {
      type: 'RETRY';
      tabId?: number;
      itemId: string;
    }
  | {
      type: 'DONE';
      itemId: string;
      filename: string;
      bytes: number;
    }
  | {
      type: 'ERROR';
      itemId: string;
      error: string;
    }
  | {
      type: 'GET_TAB_STATE';
      tabId: number;
    }
  | {
      type: 'TAB_STATE';
      tabId: number;
      client?: ClientFlavor;
      items: DetectedMediaItem[];
    }
  | {
      type: 'SCAN_PAGE';
    }
  | {
      type: 'CLEAR_COMPLETED';
      tabId: number;
    };
