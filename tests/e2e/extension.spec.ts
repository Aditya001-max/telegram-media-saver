import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');

test('loads Chrome MV3 extension, configures Options, and downloads Range-served media', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'tgms-e2e-'));
  const videoPayload = Buffer.alloc(6000, 0x41);
  const streamMeta = encodeURIComponent(
    JSON.stringify({
      dcId: 2,
      size: videoPayload.byteLength,
      mimeType: 'video/mp4',
      fileName: 'e2e_sample.mp4',
    }),
  );

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });

  try {
    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker');
    }
    const extensionId = new URL(serviceWorker.url()).host;

    // Disable native OS file picker via Options UI so automated download uses Blob sink.
    const optionsPage = await context.newPage();
    await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
    await optionsPage.locator('#askWhereToSave').uncheck();
    await optionsPage.getByRole('button', { name: 'Save Settings' }).click();
    await expect(optionsPage.locator('.saved-notice')).toContainText('Settings saved');
    await optionsPage.close();

    await context.route('https://web.telegram.org/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/k/stream/')) {
        const rangeHeader = route.request().headers()['range'] ?? 'bytes=0-';
        const start = Number(/^bytes=(\d+)-/.exec(rangeHeader)?.[1] ?? 0);
        const end = Math.min(start + 1999, videoPayload.byteLength - 1);
        const slice = videoPayload.subarray(start, end + 1);
        await route.fulfill({
          status: 206,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Range': `bytes ${start}-${end}/${videoPayload.byteLength}`,
            'Content-Length': String(slice.byteLength),
            'Accept-Ranges': 'bytes',
          },
          body: slice,
        });
        return;
      }

      const html = `<!doctype html>
        <html>
          <head><base href="https://web.telegram.org/k/" /></head>
          <body>
            <div id="column-center">
              <div class="top"><div class="chat-info"><span class="peer-title">E2E Chat</span></div></div>
              <div class="bubbles-inner" data-peer-id="9001">
                <div class="bubble" data-mid="11" data-peer-id="9001">
                  <div class="bubble-content">
                    <div class="attachment">
                      <div class="media-container media-video">
                        <video src="/k/stream/${streamMeta}"></video>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="bubble" data-mid="12" data-peer-id="9001">
                  <div class="bubble-content">
                    <div class="audio-element">
                      <audio src="data:audio/mpeg;base64,SUQz"></audio>
                      <span class="audio-title">clip.mp3</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </body>
        </html>`;

      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: html,
      });
    });

    const page = await context.newPage();
    await page.goto('https://web.telegram.org/k/', { waitUntil: 'domcontentloaded' });

    const buttons = page.locator('.tgms-btn');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.nth(0)).toHaveText('DOWNLOAD');
    await expect(buttons.nth(1)).toHaveText('DOWNLOAD AUDIO');

    const downloadPromise = page.waitForEvent('download');
    await buttons.nth(0).click();
    const download = await downloadPromise;
    const savedPath = await download.path();
    expect(savedPath).toBeTruthy();
    if (savedPath) {
      expect(readFileSync(savedPath).byteLength).toBe(videoPayload.byteLength);
    }
    await expect(buttons.nth(0)).toHaveText('SAVED');

    // Verify popup UI renders cleanly.
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popupPage.locator('.popup-title')).toHaveText('Media Saver');
  } finally {
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});
