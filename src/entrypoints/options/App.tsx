import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatMediaFilename } from '../../core/filename';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type ExtensionSettings,
} from '../../shared/settings';

const TOKENS = ['{chat}', '{peerId}', '{mid}', '{date}', '{time}', '{name}', '{type}', '{ext}'];

export function App() {
  const [form, setForm] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    void loadSettings().then(setForm);
  }, []);

  const preview = useMemo(
    () =>
      formatMediaFilename(
        {
          originalName: 'demo_clip.mp4',
          chatTitle: 'Open Source Updates',
          peerId: '10012345',
          mid: '482',
          kind: 'video',
          mimeType: 'video/mp4',
          date: new Date('2026-12-11T10:30:00Z'),
        },
        form.filenameTemplate,
      ),
    [form.filenameTemplate],
  );

  const handleSave = async (event: Event) => {
    event.preventDefault();
    const saved = await saveSettings(form);
    setForm(saved);
    setSavedNotice('Settings saved locally.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleReset = async () => {
    const reset = await saveSettings(DEFAULT_SETTINGS);
    setForm(reset);
    setSavedNotice('Restored default settings.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  return (
    <main className="options-container">
      <h1>Media Saver Settings</h1>
      <p className="options-lead">
        All preferences are stored locally in your browser via <code>chrome.storage.local</code>.
        Zero telemetry, zero external servers.
      </p>

      <form className="options-form" onSubmit={(e) => void handleSave(e)}>
        <div className="field">
          <label htmlFor="filenameTemplate">Filename template</label>
          <input
            id="filenameTemplate"
            type="text"
            value={form.filenameTemplate}
            onInput={(e) =>
              setForm((prev) => ({
                ...prev,
                filenameTemplate: (e.target as HTMLInputElement).value,
              }))
            }
          />
          <div className="token-row">
            {TOKENS.map((token) => (
              <button
                key={token}
                type="button"
                className="token-chip"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    filenameTemplate: `${prev.filenameTemplate}_${token}`,
                  }))
                }
              >
                {token}
              </button>
            ))}
          </div>
          <p className="field-hint">
            Preview: <code>{preview}</code>
          </p>
        </div>

        <div className="field">
          <label htmlFor="concurrency">Parallel downloads (1–5)</label>
          <input
            id="concurrency"
            type="number"
            min={1}
            max={5}
            value={form.concurrency}
            onInput={(e) =>
              setForm((prev) => ({
                ...prev,
                concurrency: Number((e.target as HTMLInputElement).value) || 2,
              }))
            }
          />
        </div>

        <div className="field field-checkbox">
          <input
            id="askWhereToSave"
            type="checkbox"
            checked={form.askWhereToSave}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                askWhereToSave: (e.target as HTMLInputElement).checked,
              }))
            }
          />
          <label htmlFor="askWhereToSave">
            Ask where to save large files (streams chunks directly to disk to keep memory flat)
          </label>
        </div>

        <div className="field">
          <label htmlFor="streamThresholdMb">Disk-streaming threshold (MB)</label>
          <input
            id="streamThresholdMb"
            type="number"
            min={1}
            max={1024}
            value={form.streamThresholdMb}
            onInput={(e) =>
              setForm((prev) => ({
                ...prev,
                streamThresholdMb: Number((e.target as HTMLInputElement).value) || 50,
              }))
            }
          />
        </div>

        <div className="field">
          <label htmlFor="chunkDelayMs">Delay between video chunks (ms)</label>
          <input
            id="chunkDelayMs"
            type="number"
            min={0}
            max={2000}
            value={form.chunkDelayMs}
            onInput={(e) =>
              setForm((prev) => ({
                ...prev,
                chunkDelayMs: Number((e.target as HTMLInputElement).value) || 0,
              }))
            }
          />
        </div>

        <div className="actions">
          <button type="submit" className="btn-primary">
            Save Settings
          </button>
          <button type="button" className="btn-secondary" onClick={() => void handleReset()}>
            Reset Defaults
          </button>
          {savedNotice && <span className="saved-notice">{savedNotice}</span>}
        </div>
      </form>
    </main>
  );
}
