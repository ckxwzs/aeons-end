import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
export const projectRoot = resolve(scriptDirectory, '..')

const requireFromServer = createRequire(join(projectRoot, 'aeons-end-server', 'server.cjs'))
const { startServer } = requireFromServer('./server.cjs')
const match = requireFromServer('./match.cjs')
const { WebSocketServer, WebSocket } = requireFromServer('ws')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

function maxMtime(directory) {
  let latest = 0
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) latest = Math.max(latest, maxMtime(absolute))
    else if (entry.isFile()) latest = Math.max(latest, statSync(absolute).mtimeMs)
  }
  return latest
}

export function ensureUiBuilds() {
  const uiRoot = join(projectRoot, 'aeons-end-ui')
  const sourceRoots = ['src', 'index.html', 'vite.config.ts', 'package.json'].map(item => join(uiRoot, item))
  let sourceMtime = 0
  for (const source of sourceRoots) {
    if (!existsSync(source)) continue
    sourceMtime = Math.max(sourceMtime, statSync(source).isDirectory() ? maxMtime(source) : statSync(source).mtimeMs)
  }
  const viteBin = join(uiRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  const builds = [
    { outDir: 'dist', args: ['build'] },
    { outDir: 'dist-pages', args: ['build', '--mode', 'pages', '--outDir', 'dist-pages', '--emptyOutDir'] },
  ]
  for (const build of builds) {
    const index = join(uiRoot, build.outDir, 'index.html')
    const stale = !existsSync(index) || statSync(index).mtimeMs < sourceMtime
    if (!stale) continue
    const result = spawnSync(process.execPath, [viteBin, ...build.args], {
      cwd: uiRoot,
      encoding: 'utf8',
      timeout: 120000,
    })
    if (result.status !== 0) {
      throw new Error(`UI build failed for ${build.outDir}: ${result.stderr || result.stdout}`)
    }
  }
  return {
    distDir: join(uiRoot, 'dist'),
    pagesDir: join(uiRoot, 'dist-pages'),
  }
}

export async function startLoopbackGameServer(version = 'preview-13') {
  const handle = await startServer({
    port: 0,
    ...match,
    version,
    createMatch: config => match.createMatch(config, 111),
  })
  return {
    port: handle.port,
    close: () => handle.close(),
  }
}

function proxyToGameServer(browserSocket, gamePort, pairs) {
  const upstream = new WebSocket(`ws://127.0.0.1:${gamePort}`)
  const pending = []
  pairs.add({ browserSocket, upstream })
  const cleanup = () => {
    for (const pair of pairs) {
      if (pair.browserSocket === browserSocket || pair.upstream === upstream) pairs.delete(pair)
    }
  }
  browserSocket.on('message', data => {
    const payload = typeof data === 'string' ? data : data.toString('utf8')
    if (upstream.readyState === WebSocket.OPEN) upstream.send(payload)
    else if (upstream.readyState === WebSocket.CONNECTING) pending.push(payload)
  })
  upstream.on('open', () => {
    for (const payload of pending.splice(0)) upstream.send(payload)
  })
  upstream.on('message', data => {
    if (browserSocket.readyState === WebSocket.OPEN) {
      browserSocket.send(typeof data === 'string' ? data : data.toString('utf8'))
    }
  })
  browserSocket.on('close', () => {
    cleanup()
    if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close()
  })
  upstream.on('close', () => {
    cleanup()
    if (browserSocket.readyState === WebSocket.OPEN || browserSocket.readyState === WebSocket.CONNECTING) browserSocket.close()
  })
  browserSocket.on('error', () => {})
  upstream.on('error', () => {
    cleanup()
    if (browserSocket.readyState === WebSocket.OPEN) browserSocket.close(1011)
  })
}

function resolveStaticFile(root, pathname, prefix) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  let relativePath = decoded
  if (prefix !== '/') {
    if (!decoded.startsWith(prefix)) return null
    relativePath = decoded.slice(prefix.length)
    if (relativePath === '') relativePath = 'index.html'
  } else {
    relativePath = decoded.replace(/^\/+/, '')
    if (relativePath === '') relativePath = 'index.html'
  }
  const target = normalize(join(root, relativePath))
  if (target !== root && !target.startsWith(root + sep)) return null
  if (!existsSync(target) || !statSync(target).isFile()) return null
  return target
}

export async function startLoopbackStaticGateway({
  siteDir,
  prefix = '/',
  proxyWsPath = null,
  gamePort = null,
  runtimeConfig = null,
}) {
  const root = resolve(siteDir)
  const pairs = new Set()
  const server = createHttpServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      response.end()
      return
    }
    let pathname
    try {
      pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    } catch {
      response.writeHead(400)
      response.end()
      return
    }
    const file = resolveStaticFile(root, pathname, prefix)
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end('Not found')
      return
    }
    const extension = extname(file).toLowerCase()
    const headers = {
      'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
      'Cache-Control': pathname.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    }
    if (extension === '.html' && runtimeConfig) {
      const config = typeof runtimeConfig === 'function' ? runtimeConfig() : runtimeConfig
      const html = readFileSync(file, 'utf8').replace('</head>',
        `<script>window.__AEONS_END_RUNTIME__=${JSON.stringify(config).replace(/</g, '\\u003c')}</script></head>`)
      headers['Content-Length'] = Buffer.byteLength(html)
      response.writeHead(200, headers)
      if (request.method === 'HEAD') response.end()
      else response.end(html)
      return
    }
    const content = readFileSync(file)
    headers['Content-Length'] = content.length
    response.writeHead(200, headers)
    if (request.method === 'HEAD') response.end()
    else response.end(content)
  })
  let wss = null
  if (proxyWsPath && gamePort) {
    wss = new WebSocketServer({ noServer: true })
    server.on('upgrade', (request, socket, head) => {
      let pathname = ''
      try {
        pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      } catch {
        socket.destroy()
        return
      }
      if (pathname !== proxyWsPath) {
        socket.destroy()
        return
      }
      wss.handleUpgrade(request, socket, head, ws => {
        proxyToGameServer(ws, gamePort, pairs)
      })
    })
  }
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : 0
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise(resolveClose => {
      for (const pair of [...pairs]) {
        try { pair.browserSocket.terminate() } catch {}
        try { pair.upstream.terminate() } catch {}
      }
      pairs.clear()
      if (wss) {
        wss.close(() => {
          server.close(() => resolveClose())
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
        })
      } else {
        server.close(() => resolveClose())
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
      }
    }),
  }
}

export async function createServerRoom(gamePort, roomConfig) {
  const ws = new WebSocket(`ws://127.0.0.1:${gamePort}`)
  await new Promise((resolveOpen, rejectOpen) => {
    ws.once('open', resolveOpen)
    ws.once('error', rejectOpen)
  })
  const joined = await new Promise((resolveMessage, rejectMessage) => {
    const timer = setTimeout(() => rejectMessage(new Error('Timed out creating room')), 5000)
    ws.on('message', data => {
      let message
      try { message = JSON.parse(data.toString()) } catch { return }
      if (message.type === 'joined') {
        clearTimeout(timer)
        resolveMessage(message)
      } else if (message.type === 'error') {
        clearTimeout(timer)
        rejectMessage(new Error(`Game server rejected room: ${message.code}`))
      }
    })
    ws.send(JSON.stringify({
      type: 'create',
      clientVersion: 'preview-13',
      config: roomConfig,
    }))
  })
  return {
    roomCode: joined.roomCode,
    token: joined.token,
    seatIndex: joined.seatIndex,
    close: () => ws.close(),
  }
}

export async function installLoopbackWsRouter(context, gamePort) {
  const connections = []
  await context.routeWebSocket(() => true, wsRoute => {
    const record = {
      url: wsRoute.url(),
      sent: [],
      received: [],
      route: wsRoute,
      upstream: null,
    }
    connections.push(record)
    const upstream = new WebSocket(`ws://127.0.0.1:${gamePort}`)
    record.upstream = upstream
    const pending = []
    wsRoute.onMessage(message => {
      const text = typeof message === 'string' ? message : message.toString('utf8')
      record.sent.push(text)
      if (upstream.readyState === WebSocket.OPEN) upstream.send(text)
      else if (upstream.readyState === WebSocket.CONNECTING) pending.push(text)
    })
    upstream.on('open', () => {
      for (const text of pending.splice(0)) upstream.send(text)
    })
    upstream.on('message', data => {
      const text = typeof data === 'string' ? data : data.toString('utf8')
      record.received.push(text)
      try { wsRoute.send(text) } catch {}
    })
    upstream.on('close', () => {
      try { wsRoute.close({ code: 1011 }) } catch {}
    })
    upstream.on('error', () => {
      try { wsRoute.close({ code: 1011 }) } catch {}
    })
    wsRoute.onClose(() => {
      try { upstream.close() } catch {}
    })
  })
  return {
    connections,
    dropAll() {
      for (const record of connections) {
        try { record.route.close({ code: 1011 }) } catch {}
        try { record.upstream?.terminate() } catch {}
      }
    },
    close() {},
  }
}
