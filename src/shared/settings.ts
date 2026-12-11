import { browser } from 'wxt/browser';

export interface ExtensionSettings {
  filenameTemplate: string;
  concurrency: number;
  askWhereToSave: boolean;
  streamThresholdMb: number;
  chunkDelayMs: number;
  batchScrollDelayMs: number;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  filenameTemplate: '{date}_{mid}_{name}',
  concurrency: 2,
  askWhereToSave: true,
  streamThresholdMb: 50,
  chunkDelayMs: 40,
  batchScrollDelayMs: 650,
};

const STORAGE_KEY = 'tgms_settings';

/** Clamps and normalizes persisted settings to safe ranges. */
export function normalizeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const merged = { ...DEFAULT_SETTINGS, ...raw };
  const template = merged.filenameTemplate.trim() || DEFAULT_SETTINGS.filenameTemplate;
  const concurrency = Math.min(5, Math.max(1, Math.round(Number(merged.concurrency) || 2)));
  const streamThresholdMb = Math.min(
    1024,
    Math.max(1, Math.round(Number(merged.streamThresholdMb) || 50)),
  );
  const chunkDelayMs = Math.min(2000, Math.max(0, Math.round(Number(merged.chunkDelayMs) || 0)));
  const batchScrollDelayMs = Math.min(
    5000,
    Math.max(200, Math.round(Number(merged.batchScrollDelayMs) || 650)),
  );

  return {
    filenameTemplate: template,
    concurrency,
    askWhereToSave: Boolean(merged.askWhereToSave),
    streamThresholdMb,
    chunkDelayMs,
    batchScrollDelayMs,
  };
}

/** Loads extension settings from browser.storage.local. */
export async function loadSettings(): Promise<ExtensionSettings> {
  const result = await browser.storage.local.get(STORAGE_KEY);
  return normalizeSettings(result[STORAGE_KEY] as Partial<ExtensionSettings> | undefined);
}

/** Validates and saves extension settings to browser.storage.local. */
export async function saveSettings(next: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const normalized = normalizeSettings({ ...current, ...next });
  await browser.storage.local.set({ [STORAGE_KEY]: normalized });
  return normalized;
}

/** Subscribes to live settings updates across popup, options, and content scripts. */
export function subscribeSettings(cb: (settings: ExtensionSettings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
    if (areaName !== 'local' || !(STORAGE_KEY in changes)) return;
    cb(normalizeSettings(changes[STORAGE_KEY]?.newValue as Partial<ExtensionSettings> | undefined));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
