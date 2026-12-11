import type { MediaKind } from '../shared/protocol';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g;
const ILLEGAL_CHARS = /[<>:"/\\|?*]/g;

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'audio/ogg': 'ogg',
  'audio/opus': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/flac': 'flac',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'text/plain': 'txt',
};

const KIND_DEFAULT_EXT: Record<MediaKind, string> = {
  photo: 'jpg',
  video: 'mp4',
  audio: 'mp3',
  voice: 'ogg',
  document: 'bin',
};

/** Maps a MIME type (ignoring parameters like `; codecs=...`) to a file extension. */
export function extensionFromMime(mimeType?: string, fallbackKind?: MediaKind): string {
  if (mimeType) {
    const baseMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (baseMime in MIME_EXTENSIONS) {
      return MIME_EXTENSIONS[baseMime]!;
    }
    const sub = baseMime.split('/')[1];
    if (sub && /^[a-z0-9]{1,8}$/i.test(sub)) {
      return sub.toLowerCase();
    }
  }
  return fallbackKind ? KIND_DEFAULT_EXT[fallbackKind] : 'bin';
}

/** Splits a filename into stem and extension (without leading dot). */
export function splitFilename(filename: string): { stem: string; ext: string } {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return { stem: trimmed, ext: '' };
  }
  const ext = trimmed.slice(lastDot + 1);
  if (!/^[a-z0-9]{1,10}$/i.test(ext)) {
    return { stem: trimmed, ext: '' };
  }
  return { stem: trimmed.slice(0, lastDot), ext: ext.toLowerCase() };
}

/** Sanitizes a single path segment so it is safe on Windows, macOS, and Linux. */
export function sanitizeFilename(rawName: string, maxLength = 160): string {
  let cleaned = rawName
    .replace(CONTROL_CHARS, '')
    .replace(ILLEGAL_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');

  if (!cleaned) {
    cleaned = 'telegram_media';
  }

  const { stem, ext } = splitFilename(cleaned);
  let safeStem = stem || 'telegram_media';
  if (WINDOWS_RESERVED.test(safeStem)) {
    safeStem = `_${safeStem}`;
  }

  if (ext) {
    const budget = Math.max(12, maxLength - ext.length - 1);
    safeStem = safeStem.slice(0, budget).trimEnd();
    return `${safeStem}.${ext}`;
  }

  return safeStem.slice(0, maxLength).trimEnd();
}

export interface FilenameFormatInput {
  originalName?: string;
  chatTitle?: string;
  peerId?: string;
  mid?: string;
  kind: MediaKind;
  mimeType?: string;
  date?: Date;
}

/** Formats a sanitized filename from a user template and guarantees an extension + uniqueness. */
export function formatMediaFilename(
  input: FilenameFormatInput,
  template = '{date}_{mid}_{name}',
  usedNames?: Set<string>,
): string {
  const now = input.date ?? new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  const rawParts = input.originalName ? splitFilename(input.originalName) : { stem: '', ext: '' };
  const resolvedExt = rawParts.ext || extensionFromMime(input.mimeType, input.kind);
  const baseStem = rawParts.stem || `${input.kind}_${input.mid || 'media'}`;

  const replacements: Record<string, string> = {
    '{chat}': sanitizeFilename(input.chatTitle || input.peerId || 'chat', 48),
    '{peerId}': sanitizeFilename(input.peerId || 'unknown', 24),
    '{mid}': sanitizeFilename(input.mid || '0', 24),
    '{date}': `${yyyy}-${mm}-${dd}`,
    '{time}': `${hh}-${min}-${ss}`,
    '{name}': sanitizeFilename(baseStem, 80),
    '{type}': input.kind,
    '{ext}': resolvedExt,
  };

  let rendered = template;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(value);
  }

  const sanitized = sanitizeFilename(rendered);
  const { stem, ext } = splitFilename(sanitized);
  const finalExt = ext || resolvedExt;
  const candidate = `${stem}.${finalExt}`;

  if (!usedNames) {
    return candidate;
  }

  let unique = candidate;
  let counter = 1;
  while (usedNames.has(unique.toLowerCase())) {
    unique = `${stem} (${counter}).${finalExt}`;
    counter++;
  }
  usedNames.add(unique.toLowerCase());
  return unique;
}
