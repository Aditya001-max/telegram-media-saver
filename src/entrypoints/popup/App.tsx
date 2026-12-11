import { useEffect, useMemo, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type {
  ClientFlavor,
  DetectedMediaItem,
  ExtensionMessage,
  MediaKind,
} from '../../shared/protocol';

type KindFilter = 'all' | MediaKind;

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function App() {
  const [tabId, setTabId] = useState<number | null>(null);
  const [client, setClient] = useState<ClientFlavor | undefined>(undefined);
  const [items, setItems] = useState<DetectedMediaItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<KindFilter>('all');

  useEffect(() => {
    let active = true;

    async function init() {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!active || tab?.id === undefined) return;
      setTabId(tab.id);

      const response = (await browser.runtime
        .sendMessage({ type: 'GET_TAB_STATE', tabId: tab.id } satisfies ExtensionMessage)
        .catch(() => null)) as Extract<ExtensionMessage, { type: 'TAB_STATE' }> | null;

      if (active && response?.type === 'TAB_STATE') {
        setClient(response.client);
        setItems(response.items);
      }
    }

    void init();

    const onMessage = (raw: unknown) => {
      const msg = raw as ExtensionMessage;
      if (msg.type === 'TAB_STATE' && (tabId === null || msg.tabId === tabId)) {
        setClient(msg.client);
        setItems(msg.items);
      }
    };

    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      active = false;
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [tabId]);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.kind === filter);
  }, [items, filter]);

  const downloadableSelectedIds = useMemo(
    () =>
      filteredItems
        .filter((item) => selected.has(item.id) && !item.restricted)
        .map((item) => item.id),
    [filteredItems, selected],
  );

  const toggleItem = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const eligible = filteredItems.filter((item) => !item.restricted).map((item) => item.id);
    const allSelected = eligible.length > 0 && eligible.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const id of eligible) next.delete(id);
      } else {
        for (const id of eligible) next.add(id);
      }
      return next;
    });
  };

  const startSelected = async () => {
    if (tabId === null || downloadableSelectedIds.length === 0) return;
    await browser.runtime.sendMessage({
      type: 'START_DOWNLOAD',
      tabId,
      itemIds: downloadableSelectedIds,
    } satisfies ExtensionMessage);
  };

  const cancelItem = async (itemId: string) => {
    if (tabId === null) return;
    await browser.runtime.sendMessage({
      type: 'CANCEL',
      tabId,
      itemId,
    } satisfies ExtensionMessage);
  };

  const retryItem = async (itemId: string) => {
    if (tabId === null) return;
    await browser.runtime.sendMessage({
      type: 'RETRY',
      tabId,
      itemId,
    } satisfies ExtensionMessage);
  };

  const rescanTab = async () => {
    if (tabId === null) return;
    await browser.tabs
      .sendMessage(tabId, { type: 'SCAN_PAGE' } satisfies ExtensionMessage)
      .catch(() => undefined);
  };

  const clearCompleted = async () => {
    if (tabId === null) return;
    const response = (await browser.runtime
      .sendMessage({ type: 'CLEAR_COMPLETED', tabId } satisfies ExtensionMessage)
      .catch(() => null)) as Extract<ExtensionMessage, { type: 'TAB_STATE' }> | null;
    if (response?.type === 'TAB_STATE') {
      setItems(response.items);
    }
  };

  return (
    <main className="popup-shell">
      <header className="popup-header">
        <div>
          <h1 className="popup-title">Media Saver</h1>
          <p className="popup-subtitle">
            {client
              ? `Detected on ${client === 'webK' ? 'Web K' : 'Web A'}`
              : 'Open web.telegram.org'}
          </p>
        </div>
        <div className="popup-header-actions">
          <button type="button" className="ghost-btn" onClick={() => void rescanTab()}>
            Rescan
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => void browser.runtime.openOptionsPage()}
          >
            Settings
          </button>
        </div>
      </header>

      <nav className="filter-bar" aria-label="Filter media by type">
        {(['all', 'video', 'audio', 'photo', 'document'] as KindFilter[]).map((kind) => (
          <button
            key={kind}
            type="button"
            className={`filter-pill ${filter === kind ? 'is-active' : ''}`}
            onClick={() => setFilter(kind)}
          >
            {kind === 'all' ? `All (${items.length})` : kind}
          </button>
        ))}
      </nav>

      <section className="media-list" aria-label="Detected media items">
        {filteredItems.length === 0 ? (
          <div className="empty-state">
            <p>No downloadable media detected in this tab yet.</p>
            <p className="empty-hint">
              Open a chat on web.telegram.org and scroll or play a video, then click Rescan.
            </p>
          </div>
        ) : (
          filteredItems.map((item) => {
            const pct = Math.round(item.progress * 100);
            const isChecked = selected.has(item.id);
            const isActive = item.status === 'downloading' || item.status === 'queued';

            return (
              <div key={item.id} className="media-row">
                <label className="media-check-wrap">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={Boolean(item.restricted)}
                    onChange={() => toggleItem(item.id)}
                    aria-label={`Select ${item.filename}`}
                  />
                </label>

                <div className="media-meta">
                  <div className="media-name" title={item.filename}>
                    {item.filename}
                  </div>
                  <div className="media-details">
                    <span className="kind-badge">{item.kind}</span>
                    <span>{formatBytes(item.sizeBytes)}</span>
                    <span className={`status-text status-${item.status}`}>
                      {item.restricted
                        ? 'restricted'
                        : item.status === 'downloading'
                          ? `${pct}%`
                          : item.status}
                    </span>
                  </div>
                  {item.status === 'downloading' && (
                    <div className="progress-track" aria-hidden="true">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  {item.error && <div className="error-text">{item.error}</div>}
                </div>

                <div className="media-row-actions">
                  {isActive && (
                    <button
                      type="button"
                      className="small-btn small-btn--danger"
                      onClick={() => void cancelItem(item.id)}
                    >
                      Cancel
                    </button>
                  )}
                  {item.status === 'error' && (
                    <button
                      type="button"
                      className="small-btn"
                      onClick={() => void retryItem(item.id)}
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      <footer className="popup-footer">
        <div className="footer-secondary">
          <button type="button" className="ghost-btn" onClick={toggleSelectAll}>
            Select All
          </button>
          <button type="button" className="ghost-btn" onClick={() => void clearCompleted()}>
            Clear Done
          </button>
        </div>
        <button
          type="button"
          className="primary-btn"
          disabled={downloadableSelectedIds.length === 0}
          onClick={() => void startSelected()}
        >
          Download Selected ({downloadableSelectedIds.length})
        </button>
      </footer>
    </main>
  );
}
