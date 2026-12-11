import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../src/shared/settings';

describe('settings persistence', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('returns default settings when storage is empty', async () => {
    const settings = await loadSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps out-of-range settings and persists changes', async () => {
    const saved = await saveSettings({
      concurrency: 99,
      filenameTemplate: '  {chat}_{mid}  ',
      askWhereToSave: false,
    });

    expect(saved.concurrency).toBe(5);
    expect(saved.filenameTemplate).toBe('{chat}_{mid}');
    expect(saved.askWhereToSave).toBe(false);

    const reloaded = await loadSettings();
    expect(reloaded).toEqual(saved);
  });
});
