import type { VitePWAOptions } from 'vite-plugin-pwa'

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'autoUpdate',
  includeAssets: ['icons/apple-touch-icon.png'],
  manifest: {
    name: '자산관리',
    short_name: '자산관리',
    description: '로컬 우선 개인 자산·카드 관리',
    lang: 'ko',
    display: 'standalone',
    start_url: './',
    scope: './',
    theme_color: '#0f172a',
    background_color: '#ffffff',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    // 빌드된 정적 자원만 precache. 외부(Google/Drive) 요청은 캐시하지 않는다.
    globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
    navigateFallback: 'index.html',
    runtimeCaching: [],
  },
}
