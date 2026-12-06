import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Actions passes the Pages base path (e.g. `/clock/`); local builds use the root.
function basePath(): string {
  const raw = process.env.BASE_PATH?.trim() || '/'
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

/**
 * `vite build --mode native` builds the iPhone app's bundle (docs/plans/IOS_APP_PLAN.md). Capacitor serves it
 * from its own origin root, and the App Store delivers updates, so the service worker and install icons are left out.
 */
const NATIVE_MODE = 'native'

/** Removes the web-only icon links and home-screen meta tags before Vite resolves their assets. */
function nativeHtml(): Plugin {
  return {
    name: 'clock:native-html',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace(/^[ \t]*<(?:link rel="(?:icon|apple-touch-icon)"|meta name="apple-mobile-web-app-[a-z-]+")[^>]*>\r?\n/gm, ''),
    },
  }
}

export default defineConfig(({ mode }) => {
  const native = mode === NATIVE_MODE
  const base = native ? '/' : basePath()
  return {
    base,
    ...(native ? { publicDir: false as const, build: { outDir: 'dist-native' } } : {}),
    plugins: [
      react(),
      ...(native ? [nativeHtml()] : []),
      VitePWA({
        // Native builds get no service worker or manifest; `virtual:pwa-register/react` becomes the plugin's no-op hook.
        disable: native,
        // Updates wait for the user (see usePwaUpdate) so an active timer is never reloaded.
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
        manifest: {
          id: base,
          name: 'Whale Focus',
          short_name: 'Whale Focus',
          description: '轻量专注计时，支持暂停、提前结束和真实投入记录。',
          lang: 'zh-CN',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#f8faff',
          theme_color: '#f8faff',
          icons: [
            { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Must match APP_ID in src/adapters/app-id.ts. Cache cleanup never touches localStorage.
          cacheId: 'whale-focus',
          globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2,webmanifest}'],
          cleanupOutdatedCaches: true,
          navigateFallback: 'index.html',
        },
      }),
    ],
  }
})
