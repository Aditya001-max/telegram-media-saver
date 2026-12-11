import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAdapter, webAAdapter, webKAdapter } from '../../src/adapters';

function loadFixture(name: string): Document {
  const html = readFileSync(resolve(process.cwd(), 'tests/fixtures', name), 'utf8');
  const parser = new DOMParser();
  return parser.parseFromString(html, 'text/html');
}

describe('Telegram Web adapters (sanitized HTML fixtures)', () => {
  it('resolves Web K and extracts photo, stream video, voice, and document metadata', () => {
    const doc = loadFixture('webk-chat.html');
    const adapter = resolveAdapter(doc, new URL('https://web.telegram.org/k/'));
    expect(adapter?.client).toBe('webK');

    const items = webKAdapter.findMediaItems(doc);
    expect(items).toHaveLength(4);

    const infos = items.map((el) => webKAdapter.getMediaInfo(el));
    expect(infos.map((i) => i.kind)).toEqual(['photo', 'video', 'voice', 'document']);

    const videoInfo = infos[1]!;
    expect(videoInfo.filename).toBe('sample_clip.mp4');
    expect(videoInfo.sizeBytes).toBe(10485760);
    expect(videoInfo.durationSec).toBe(85);
    expect(videoInfo.chatTitle).toBe('Synthetic Public Channel');
    expect(webKAdapter.getStreamUrl(items[1]!)).toContain('/k/stream/');

    const docInfo = infos[3]!;
    expect(docInfo.filename).toBe('architecture_notes.pdf');
    expect(docInfo.sizeBytes).toBe(Math.round(2.5 * 1024 * 1024));

    const btn = doc.createElement('button');
    webKAdapter.mountButton(items[0]!, btn);
    webKAdapter.mountButton(items[0]!, btn);
    expect(items[0]!.closest('.attachment')?.querySelectorAll('.tgms-slot')).toHaveLength(1);
  });

  it('flags restricted Web K chats without bypassing protections', () => {
    const doc = loadFixture('webk-restricted.html');
    expect(webKAdapter.isRestrictedChat(doc)).toBe(true);
    const items = webKAdapter.findMediaItems(doc);
    expect(items).toHaveLength(1);
    expect(webKAdapter.getMediaInfo(items[0]!).restricted).toBe(true);
  });

  it('does not falsely flag an active unrestricted Web K chat when an inactive chat is restricted', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<!doctype html><html><body>
        <div id="column-center">
          <div class="chat no-forwards" data-peer-id="999">
            <div class="bubble" data-mid="1"><div class="media-container media-photo"><img src="blob:https://web.telegram.org/old" /></div></div>
          </div>
          <div class="chat active" data-peer-id="100">
            <div class="bubble" data-mid="2"><div class="attachment"><div class="media-container media-photo"><img src="blob:https://web.telegram.org/ok" /></div></div></div>
          </div>
        </div>
      </body></html>`,
      'text/html',
    );
    expect(webKAdapter.isRestrictedChat(doc)).toBe(false);
    const activePhoto = doc.querySelector('.chat.active .media-photo')!;
    expect(webKAdapter.getMediaInfo(activePhoto).restricted).toBe(false);
  });

  it('never mistakes a video thumbnail img for a video stream URL', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<!doctype html><html><body>
        <div id="column-center">
          <div class="bubble" data-mid="55">
            <div class="attachment">
              <div class="media-container media-video">
                <img class="thumbnail" src="blob:https://web.telegram.org/thumb-only" />
              </div>
            </div>
          </div>
        </div>
      </body></html>`,
      'text/html',
    );
    const videoContainer = doc.querySelector('.media-video')!;
    expect(webKAdapter.getStreamUrl(videoContainer)).toBeNull();
  });

  it('resolves Web A and extracts photo, video, and document metadata', () => {
    const doc = loadFixture('weba-chat.html');
    const adapter = resolveAdapter(doc, new URL('https://web.telegram.org/a/'));
    expect(adapter?.client).toBe('webA');

    const items = webAAdapter.findMediaItems(doc);
    expect(items).toHaveLength(3);

    const infos = items.map((el) => webAAdapter.getMediaInfo(el));
    expect(infos.map((i) => i.kind)).toEqual(['photo', 'video', 'document']);
    expect(infos[1]!.filename).toBe('weba_demo.mp4');
    expect(infos[1]!.durationSec).toBe(42);
    expect(infos[2]!.filename).toBe('report.zip');
  });

  it('preserves /a/ and /k/ base prefixes for relative progressive/stream URLs without trailing slash', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<!doctype html><html><head><base href="https://web.telegram.org/a" /></head><body>
        <div id="MiddleColumn">
          <div class="Message" data-message-id="77">
            <div class="VideoPlayer"><video src="progressive/msg-77"></video></div>
          </div>
        </div>
      </body></html>`,
      'text/html',
    );
    const videoEl = doc.querySelector('.VideoPlayer')!;
    expect(webAAdapter.getStreamUrl(videoEl)).toBe('https://web.telegram.org/a/progressive/msg-77');
  });
});
