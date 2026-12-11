import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';

export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  zip: {
    excludeSources: ['test-results/**', 'playwright-report/**'],
  },
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: {
    name: 'Media Saver for Telegram Web',
    short_name: 'Media Saver',
    description:
      'Auditable, minimal-permission extension to save images, audio, videos, and documents from Telegram Web.',
    version: '1.0.0',
    permissions: ['storage'],
    host_permissions: ['https://web.telegram.org/*'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: 'Media Saver for Telegram Web',
    },
    browser_specific_settings: {
      gecko: {
        id: 'media-saver-telegram-web@opensource.local',
        strict_min_version: '121.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  },
});
