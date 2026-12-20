import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

function localImageDatabasePlugin(repositoryRoot: string, buildId: string): Plugin {
  const virtualPrefix = '\0aeons-end-local-image:'
  const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.svg'])

  return {
    name: 'local-image-database',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || source.startsWith(virtualPrefix)) return null
      const cleanImporter = importer.split('?')[0]!
      const cleanSource = source.split('?')[0]!
      const targetPath = isAbsolute(cleanSource)
        ? cleanSource
        : resolve(dirname(cleanImporter), cleanSource)
      const repositoryPath = relative(repositoryRoot, targetPath).split(sep).join('/')
      if (!repositoryPath.startsWith('image-database/')) return null
      if (!imageExtensions.has(extname(targetPath).toLowerCase())) return null

      return `${virtualPrefix}${repositoryPath.slice('image-database/'.length)}`
    },
    load(id) {
      if (!id.startsWith(virtualPrefix)) return null
      const imagePath = id.slice(virtualPrefix.length)
        .split('/')
        .map(segment => encodeURIComponent(segment))
        .join('/')
      return `export default ${JSON.stringify(`/image-database/${imagePath}?v=${buildId}`)}`
    },
  }
}

const STATIC_CACHE_HEADERS = `/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/version.json
  Cache-Control: no-cache, no-store, must-revalidate
/favicon.svg
  Cache-Control: no-cache
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`

const STATIC_VERCEL_HEADERS = {
  headers: [
    {
      source: '/',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    },
    {
      source: '/index.html',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    },
    {
      source: '/version.json',
      headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
    },
    {
      source: '/favicon.svg',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    },
    {
      source: '/assets/(.*)',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    },
  ],
}

function staticReleasePlugin(gameVersion: string, pagesBuild: boolean): Plugin {
  const emptyComponent = fileURLToPath(new URL('./src/components/StaticEmpty.vue', import.meta.url))
  const staticLoopback = fileURLToPath(new URL('./src/game/online-loopback.static.ts', import.meta.url))
  return {
    name: 'static-release',
    enforce: 'pre',
    resolveId(source) {
      const cleanSource = source.split('?')[0]!
      if (/(^|\/)(DebugPanel|UiGallery)\.vue$/.test(cleanSource)) return emptyComponent
      if (/(^|\/)online-loopback(\.ts)?$/.test(cleanSource)) return staticLoopback
      return null
    },
    transform(code, id) {
      if (!id.replaceAll('\\', '/').endsWith('/src/style.css')) return null
      const cleaned = code.replace("@import './styles/debug-panel.css';\n", '')
      return cleaned === code ? null : { code: cleaned, map: null }
    },
    buildStart() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({
          version: gameVersion,
          mode: 'static',
          builtAt: new Date().toISOString(),
        }, null, 2)}\n`,
      })
      if (pagesBuild) {
        this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' })
      } else {
        this.emitFile({ type: 'asset', fileName: '_headers', source: STATIC_CACHE_HEADERS })
        this.emitFile({
          type: 'asset',
          fileName: 'vercel.json',
          source: `${JSON.stringify(STATIC_VERCEL_HEADERS, null, 2)}\n`,
        })
      }
    },
  }
}

// Share one rule-engine source with the UI.
export default defineConfig(({ mode }) => {
  const rootDir = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, rootDir, 'VITE_')
  const gameVersion = process.env.VITE_GAME_VERSION || env.VITE_GAME_VERSION || 'preview-13'
  const isPages = mode === 'pages'
  const isStatic = mode === 'static' || isPages

  return {
    base: isPages ? './' : '/',
    plugins: [
      vue(),
      ...(mode === 'local-demo'
        ? [localImageDatabasePlugin(
          fileURLToPath(new URL('..', import.meta.url)), Date.now().toString(36),
        )]
        : []),
      ...(isStatic ? [staticReleasePlugin(gameVersion, isPages)] : []),
    ],
    resolve: {
      alias: {
        '@engine': fileURLToPath(new URL('../aeons-end-engine/src', import.meta.url)),
      },
    },
    build: {
      ...(isStatic ? { outDir: isPages ? 'dist-pages' : 'dist-static', emptyOutDir: true, sourcemap: false } : {}),
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/vue/') || id.includes('/node_modules/@vue/')) return 'vue'
            if (id.includes('/aeons-end-engine/src/')) return 'engine'
            if (id.includes('/src/i18n/messages/')) return 'messages'
            return undefined
          },
        },
      },
    },
    server: {
      // Keep the development server local; do not expose it to the LAN by default.
      host: '127.0.0.1',
      // Keep one predictable development URL. Do not silently move to another
      // port when a stale Vite process is still running.
      port: 5173,
      strictPort: true,
      fs: {
        allow: [fileURLToPath(new URL('..', import.meta.url))],
      },
    },
  }
})
