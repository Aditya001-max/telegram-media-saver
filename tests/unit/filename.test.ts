import { describe, expect, it } from 'vitest';
import { extensionFromMime, formatMediaFilename, sanitizeFilename } from '../../src/core/filename';

describe('filename utilities', () => {
  it('sanitizes illegal characters and reserved Windows filenames', () => {
    expect(sanitizeFilename('bad<>:"/\\|?*name.mp4')).toBe('bad_________name.mp4');
    expect(sanitizeFilename('CON.txt')).toBe('_CON.txt');
    expect(sanitizeFilename('   ...   ')).toBe('telegram_media');
  });

  it('maps MIME types with parameters to expected extensions', () => {
    expect(extensionFromMime('video/mp4; codecs="avc1.42E01E"')).toBe('mp4');
    expect(extensionFromMime('audio/ogg; codecs=opus', 'voice')).toBe('ogg');
    expect(extensionFromMime(undefined, 'photo')).toBe('jpg');
  });

  it('formats template tokens and deduplicates duplicate names', () => {
    const used = new Set<string>();
    const input = {
      originalName: 'demo:video?.mp4',
      chatTitle: 'My / Channel',
      peerId: '1001',
      mid: '42',
      kind: 'video' as const,
      mimeType: 'video/mp4',
      date: new Date('2026-12-11T12:00:00Z'),
    };

    const first = formatMediaFilename(input, '{chat}_{date}_{mid}_{name}', used);
    const second = formatMediaFilename(input, '{chat}_{date}_{mid}_{name}', used);
    const third = formatMediaFilename(input, '{chat}_{date}_{mid}_{name}', used);

    expect(first).toBe('My _ Channel_2026-12-11_42_demo_video_.mp4');
    expect(second).toBe('My _ Channel_2026-12-11_42_demo_video_ (1).mp4');
    expect(third).toBe('My _ Channel_2026-12-11_42_demo_video_ (2).mp4');
  });
});
