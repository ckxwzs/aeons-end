'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SCRIPT_DIR = __dirname;
const ROOT = fs.existsSync(path.join(SCRIPT_DIR, 'aeons-end-server', 'server.cjs'))
  ? SCRIPT_DIR
  : path.resolve(SCRIPT_DIR, '..');
const SERVER_DIR = path.join(ROOT, 'aeons-end-server');
const GAME_SERVER = path.join(SERVER_DIR, 'server.cjs');
const MATCH_MODULE = path.join(SERVER_DIR, 'match.cjs');
const {
  buildOriginAllowlist,
  buildHostAllowlist,
  buildCrossOriginPolicy,
  parseHostHeader,
  normalizeOrigin,
  normalizePagesOrigin,
  normalizeLanHost,
  normalizeTailscaleHost,
  hostForUrl,
  isCrossOriginAllowed,
  isSameOriginHeader,
} = require(path.join(SERVER_DIR, 'net-policy.cjs'));
const { startServer } = require(GAME_SERVER);
const match = require(MATCH_MODULE);

const DEFAULT_WEB_PORT = 5198;
const DEFAULT_GAME_PORT = 5197;
const DEFAULT_VERSION = 'preview-15';
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
};

const USAGE = `Usage: node launcher/launch.cjs [options]

Default: loopback only (page 127.0.0.1:5198, internal WebSocket 127.0.0.1:5197,
same-origin /ws gateway).

Options:
  --no-open                       Do not open a browser window.
  --lan-host <private-ip>         Bind the page and same-origin /ws gateway to one
                                  explicitly chosen private/virtual address
                                  (RFC1918, 100.64/10, fc00::/7, fe80::/10).
  --tailscale-host <name.ts.net>  Accept exact Tailscale Serve HTTPS Host/Origin
                                  while the gateway stays on loopback.
  --pages-origin <origin>         Allow one explicit HTTPS GitHub Pages origin
                                  (e.g. https://ckxwzs.github.io, origin only, no
                                  path) to open /ws to the exact --tailscale-host.
                                  Requires --tailscale-host; the reverse proxy must
                                  preserve the Host header.
  --tailscale-serve               Print the Tailscale Serve reverse-proxy command
                                  (requires --tailscale-host; never executes it).
  --web-port <port>               Gateway page port (default 5198).
  --game-port <port>              Internal loopback WebSocket port (default 5197; 0 = random).
  --help                          Show this help.
`;

function parsePort(value, label, { allowZero = false } = {}) {
  if (typeof value !== 'string' || !/^[0-9]{1,5}$/.test(value)) {
    throw new Error(`${label} must be an integer port`);
  }
  const port = Number(value);
  const min = allowZero ? 0 : 1;
  if (!Number.isInteger(port) || port < min || port > 65535) {
    throw new Error(`${label} must be between ${min} and 65535`);
  }
  return port;
}

function parseArgs(argv, env = process.env) {
  const config = {
    noOpen: false,
    mode: 'loopback',
    lanHost: null,
    tailscaleHost: null,
    pagesOrigin: null,
    tailscaleServe: false,
    webPort: DEFAULT_WEB_PORT,
    gamePort: DEFAULT_GAME_PORT,
    version: env.VITE_GAME_VERSION || DEFAULT_VERSION,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--no-open') {
      config.noOpen = true;
    } else if (arg === '--tailscale-serve') {
      config.tailscaleServe = true;
    } else if (arg === '--help' || arg === '-h') {
      config.help = true;
    } else if (arg === '--lan-host') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) throw new Error('--lan-host requires a private address');
      const host = normalizeLanHost(value);
      if (!host) {
        throw new Error(`--lan-host must be an explicit private or virtual address, got: ${value}`);
      }
      config.lanHost = host;
    } else if (arg === '--tailscale-host') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) throw new Error('--tailscale-host requires a *.ts.net hostname');
      const host = normalizeTailscaleHost(value);
      if (!host) {
        throw new Error(`--tailscale-host must be an exact *.ts.net hostname, got: ${value}`);
      }
      config.tailscaleHost = host;
    } else if (arg === '--pages-origin') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) {
        throw new Error('--pages-origin requires an explicit HTTPS origin (domain only)');
      }
      const origin = normalizePagesOrigin(value);
      if (!origin) {
        throw new Error(`--pages-origin must be an explicit HTTPS GitHub Pages origin without a path, got: ${value}`);
      }
      config.pagesOrigin = origin;
    } else if (arg === '--web-port') {
      const value = argv[index + 1];
      index += 1;
      config.webPort = parsePort(value, '--web-port');
    } else if (arg === '--game-port') {
      const value = argv[index + 1];
      index += 1;
      config.gamePort = parsePort(value, '--game-port', { allowZero: true });
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (config.help) return config;
  if (config.lanHost && config.tailscaleHost) {
    throw new Error('--lan-host and --tailscale-host cannot be combined');
  }
  if (config.lanHost) config.mode = 'lan';
  else if (config.tailscaleHost) config.mode = 'tailscale';
  if (config.pagesOrigin && !config.tailscaleHost) {
    throw new Error('--pages-origin requires --tailscale-host');
  }
  if (config.tailscaleServe && !config.tailscaleHost) {
    throw new Error('--tailscale-serve requires --tailscale-host');
  }
  if (typeof config.version !== 'string' || config.version.length === 0) {
    throw new Error('Game version must be a non-empty string');
  }
  return config;
}

function detectDefaultSiteDir() {
  const dist = path.join(ROOT, 'aeons-end-ui', 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) return dist;
  const site = path.join(ROOT, 'site');
  if (fs.existsSync(path.join(site, 'index.html'))) return site;
  return dist;
}

function validateLauncherConfig(raw = {}) {
  const mode = raw.mode || 'loopback';
  if (!['loopback', 'lan', 'tailscale'].includes(mode)) {
    throw new Error(`Unsupported launcher mode: ${mode}`);
  }
  let lanHost = null;
  if (mode === 'lan') {
    lanHost = normalizeLanHost(raw.lanHost);
    if (!lanHost) throw new Error('LAN mode requires an explicit private or virtual address');
  }
  let tailscaleHost = null;
  if (mode === 'tailscale') {
    tailscaleHost = normalizeTailscaleHost(raw.tailscaleHost);
    if (!tailscaleHost) throw new Error('Tailscale mode requires an exact *.ts.net hostname');
  }
  let pagesOrigin = null;
  if (raw.pagesOrigin !== undefined && raw.pagesOrigin !== null) {
    if (mode !== 'tailscale') {
      throw new Error('pagesOrigin is only valid in Tailscale mode');
    }
    pagesOrigin = normalizePagesOrigin(raw.pagesOrigin);
    if (!pagesOrigin) {
      throw new Error('pagesOrigin must be an explicit HTTPS GitHub Pages origin without a path');
    }
  }
  const webPort = raw.webPort === undefined ? DEFAULT_WEB_PORT : raw.webPort;
  if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) {
    throw new Error('webPort must be an integer between 1 and 65535');
  }
  const gamePort = raw.gamePort === undefined ? DEFAULT_GAME_PORT : raw.gamePort;
  if (!Number.isInteger(gamePort) || gamePort < 0 || gamePort > 65535) {
    throw new Error('gamePort must be an integer between 0 and 65535');
  }
  const version = raw.version || DEFAULT_VERSION;
  if (typeof version !== 'string' || version.length === 0) {
    throw new Error('version must be a non-empty string');
  }
  const heartbeatIntervalMs = raw.heartbeatIntervalMs === undefined
    ? DEFAULT_HEARTBEAT_INTERVAL_MS
    : raw.heartbeatIntervalMs;
  if (!Number.isInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 0) {
    throw new Error('heartbeatIntervalMs must be a non-negative integer');
  }
  const simulateLanOnLoopback = Boolean(raw.simulateLanOnLoopback);
  if (simulateLanOnLoopback && mode !== 'lan') {
    throw new Error('simulateLanOnLoopback is only valid in LAN mode');
  }
  const siteDir = raw.siteDir ? path.resolve(raw.siteDir) : detectDefaultSiteDir();
  return {
    noOpen: Boolean(raw.noOpen),
    mode,
    lanHost,
    tailscaleHost,
    pagesOrigin,
    tailscaleServe: Boolean(raw.tailscaleServe),
    webPort,
    gamePort,
    version,
    heartbeatIntervalMs,
    simulateLanOnLoopback,
    siteDir,
  };
}

function buildAccessPolicy(config) {
  const hosts = new Set([
    `127.0.0.1:${config.webPort}`,
    `localhost:${config.webPort}`,
    `[::1]:${config.webPort}`,
  ]);
  const origins = new Set([
    `http://127.0.0.1:${config.webPort}`,
    `http://localhost:${config.webPort}`,
    `http://[::1]:${config.webPort}`,
  ]);
  if (config.webPort === 80) {
    hosts.add('127.0.0.1');
    hosts.add('localhost');
    hosts.add('[::1]');
  }
  if (config.mode === 'lan') {
    const authority = `${hostForUrl(config.lanHost)}:${config.webPort}`;
    hosts.add(authority);
    origins.add(`http://${authority}`);
    if (config.webPort === 80) hosts.add(hostForUrl(config.lanHost));
  }
  if (config.mode === 'tailscale') {
    hosts.add(config.tailscaleHost);
    hosts.add(`${config.tailscaleHost}:443`);
    origins.add(`https://${config.tailscaleHost}`);
  }
  let crossOriginPolicy = null;
  if (config.mode === 'tailscale' && config.pagesOrigin) {
    crossOriginPolicy = {
      origin: config.pagesOrigin,
      hosts: [config.tailscaleHost, `${config.tailscaleHost}:443`],
    };
  }
  return {
    hosts: [...hosts],
    origins: [...origins],
    crossOriginPolicy,
  };
}

function buildPublicOrigin(config) {
  if (config.mode === 'lan') {
    return new URL(`http://${hostForUrl(config.lanHost)}:${config.webPort}`).origin;
  }
  if (config.mode === 'tailscale') {
    return new URL(`https://${config.tailscaleHost}`).origin;
  }
  return new URL(`http://127.0.0.1:${config.webPort}`).origin;
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function sendText(res, status, message, extraHeaders = {}) {
  const body = Buffer.from(message, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function isInside(parentDir, targetPath) {
  const rel = path.relative(parentDir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function injectRuntimeConfig(html, runtimeConfig) {
  const payload = JSON.stringify(runtimeConfig).replace(/</g, '\\u003c');
  const script = `<script>window.__AEONS_END_RUNTIME__=${payload};</script>`;
  const headEnd = html.search(/<\/head>/i);
  if (headEnd === -1) return `${script}${html}`;
  return `${html.slice(0, headEnd)}${script}${html.slice(headEnd)}`;
}

function resolveRequestFile(rawUrl, siteDir, indexFile, assetsDir) {
  let pathname;
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    pathname = parsed.pathname;
  } catch (error) {
    return { status: 400 };
  }

  if (pathname === '/' || pathname === '/index.html') {
    return { status: 200, filePath: indexFile, index: true };
  }
  if (!pathname.startsWith('/assets/')) return { status: 404 };

  const encodedName = pathname.slice('/assets/'.length);
  if (!encodedName) return { status: 404 };
  let name;
  try {
    name = decodeURIComponent(encodedName);
  } catch (error) {
    return { status: 400 };
  }
  if (
    !name
    || name === '.'
    || name === '..'
    || name.includes('/')
    || name.includes('\\')
    || name.includes('\0')
  ) {
    return { status: 403 };
  }
  const candidate = path.resolve(assetsDir, name);
  if (!isInside(assetsDir, candidate)) return { status: 403 };
  if (!fs.existsSync(candidate)) return { status: 404 };
  return { status: 200, filePath: candidate };
}

function createGatewayHandler({
  siteDir,
  indexFile,
  assetsDir,
  indexHtml,
  hostSet,
  originSet,
  crossOriginPolicy,
  getGamePort,
  proxiedSockets,
}) {
  function rejectUpgrade(socket, status, reason) {
    if (socket.writable) {
      socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }
    socket.destroy();
  }

  function handleUpgrade(request, socket, head) {
    socket.on('error', () => {});
    let parsedUrl;
    try {
      parsedUrl = new URL(request.url || '/', 'http://localhost');
    } catch (error) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }
    if (parsedUrl.pathname !== '/ws' || parsedUrl.search !== '') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }
    if (request.method !== 'GET') {
      rejectUpgrade(socket, 405, 'Method Not Allowed');
      return;
    }
    const host = parseHostHeader(request.headers.host);
    if (!host || !hostSet.has(host.authority)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }
    const origin = request.headers.origin;
    const normalizedOrigin = typeof origin === 'string' ? normalizeOrigin(origin) : null;
    const sameOrigin = normalizedOrigin !== null
      && originSet.has(normalizedOrigin)
      && isSameOriginHeader(request.headers.host, origin);
    const crossOrigin = isCrossOriginAllowed(request.headers.host, origin, crossOriginPolicy);
    if (!sameOrigin && !crossOrigin) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    const upstreamReq = http.request({
      host: '127.0.0.1',
      port: getGamePort(),
      method: 'GET',
      path: '/ws',
      headers: { ...request.headers },
      agent: false,
    });

    let upstreamSocket = null;
    const closeBoth = () => {
      if (upstreamSocket) {
        try {
          upstreamSocket.destroy();
        } catch (error) {
          // Socket already closed.
        }
      }
    };
    socket.on('close', closeBoth);
    socket.on('error', closeBoth);

    upstreamReq.on('upgrade', (upstreamRes, upSocket, upHead) => {
      upstreamSocket = upSocket;
      proxiedSockets.add(socket);
      proxiedSockets.add(upSocket);
      socket.setNoDelay(true);
      upSocket.setNoDelay(true);

      const headerLines = ['HTTP/1.1 101 Switching Protocols'];
      for (let i = 0; i < upstreamRes.rawHeaders.length; i += 2) {
        headerLines.push(`${upstreamRes.rawHeaders[i]}: ${upstreamRes.rawHeaders[i + 1]}`);
      }
      socket.write(`${headerLines.join('\r\n')}\r\n\r\n`);
      if (upHead && upHead.length > 0) socket.write(upHead);
      if (head && head.length > 0) upSocket.write(head);

      const cleanup = () => {
        proxiedSockets.delete(socket);
        proxiedSockets.delete(upSocket);
        closeBoth();
      };
      upSocket.on('error', () => {
        socket.destroy();
        cleanup();
      });
      upSocket.on('close', () => {
        socket.destroy();
        cleanup();
      });
      socket.on('close', () => {
        upSocket.destroy();
        cleanup();
      });
      upSocket.pipe(socket);
      socket.pipe(upSocket);
    });

    upstreamReq.on('response', (upstreamRes) => {
      const chunks = [];
      upstreamRes.on('data', (chunk) => chunks.push(chunk));
      upstreamRes.on('end', () => {
        if (socket.writable) {
          const body = Buffer.concat(chunks);
          const lines = [`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage || 'Error'}`];
          for (let i = 0; i < upstreamRes.rawHeaders.length; i += 2) {
            const name = upstreamRes.rawHeaders[i];
            const lower = name.toLowerCase();
            if (lower === 'content-length' || lower === 'connection' || lower === 'transfer-encoding') continue;
            lines.push(`${name}: ${upstreamRes.rawHeaders[i + 1]}`);
          }
          lines.push(`Content-Length: ${body.length}`, 'Connection: close');
          socket.write(`${lines.join('\r\n')}\r\n\r\n`);
          if (body.length > 0) socket.write(body);
        }
        socket.end();
      });
    });

    upstreamReq.on('error', () => {
      rejectUpgrade(socket, 502, 'Bad Gateway');
    });
    upstreamReq.end();
  }

  async function handleRequest(req, res) {
    const host = parseHostHeader(req.headers.host);
    if (!host || !hostSet.has(host.authority)) {
      sendText(res, 403, 'Forbidden');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return;
    }
    const resolved = resolveRequestFile(req.url || '/', siteDir, indexFile, assetsDir);
    if (resolved.status !== 200) {
      const reasons = { 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found' };
      sendText(res, resolved.status, reasons[resolved.status] || 'Not Found');
      return;
    }
    if (resolved.index) {
      const body = Buffer.from(indexHtml, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end();
      else res.end(body);
      return;
    }

    const filePath = resolved.filePath;
    try {
      const realFile = await fsp.realpath(filePath);
      const realAssets = await fsp.realpath(assetsDir);
      if (!isInside(realAssets, realFile)) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      const stat = await fsp.stat(realFile);
      if (!stat.isFile()) {
        sendText(res, 404, 'Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': mimeFor(filePath),
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(realFile);
      stream.on('error', () => {
        if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
        else res.destroy();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch (error) {
      const code = error && error.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') sendText(res, 404, 'Not Found');
      else sendText(res, 500, 'Internal Server Error');
    }
  }

  return { handleRequest, handleUpgrade };
}

function createGatewayServer(gateway) {
  const server = http.createServer((req, res) => {
    void gateway.handleRequest(req, res);
  });
  server.on('upgrade', (req, socket, head) => {
    gateway.handleUpgrade(req, socket, head);
  });
  server.on('clientError', (error, socket) => {
    try {
      if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    } catch (err) {
      // Ignore already-closed sockets.
    }
  });
  return server;
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function closeHttpServer(server) {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    setTimeout(resolve, 1500).unref();
  });
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    const child = spawn(
      'cmd.exe',
      ['/d', '/s', '/c', `"start "" "${url}""`],
      { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true },
    );
    child.on('error', () => {
      console.log(`Open this URL in your browser: ${url}`);
    });
    child.unref();
    return;
  }
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(opener, [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => {
    console.log(`Open this URL in your browser: ${url}`);
  });
  child.unref();
}

async function startLauncher(rawOptions = {}) {
  const config = validateLauncherConfig(rawOptions);
  const indexFile = path.join(config.siteDir, 'index.html');
  const assetsDir = path.join(config.siteDir, 'assets');
  for (const required of [indexFile, assetsDir]) {
    if (!fs.existsSync(required)) {
      throw new Error(`Missing required site path: ${required}. Build aeons-end-ui first.`);
    }
  }

  const policy = buildAccessPolicy(config);
  const hostSet = buildHostAllowlist(policy.hosts);
  const originSet = buildOriginAllowlist(policy.origins);
  const crossOriginPolicy = policy.crossOriginPolicy
    ? buildCrossOriginPolicy(policy.crossOriginPolicy)
    : undefined;
  const rawIndex = await fsp.readFile(indexFile, 'utf8');
  const runtimeConfig = {
    onlineMode: 'same-origin',
    wsPath: '/ws',
    publicOrigin: buildPublicOrigin(config),
  };
  const indexHtml = injectRuntimeConfig(rawIndex, runtimeConfig);

  let gameHandle;
  try {
    gameHandle = await startServer({
      port: config.gamePort,
      host: '127.0.0.1',
      ...match,
      version: config.version,
      allowedOrigins: policy.origins,
      allowedHosts: policy.hosts,
      crossOriginPolicy: policy.crossOriginPolicy || undefined,
      heartbeatIntervalMs: config.heartbeatIntervalMs,
    });
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    throw new Error(`Failed to start game server on 127.0.0.1:${config.gamePort}: ${message}`);
  }

  const proxiedSockets = new Set();
  const gateway = createGatewayHandler({
    siteDir: config.siteDir,
    indexFile,
    assetsDir,
    indexHtml,
    hostSet,
    originSet,
    crossOriginPolicy,
    getGamePort: () => gameHandle.port,
    proxiedSockets,
  });

  let listeners;
  if (config.mode === 'lan') {
    listeners = config.simulateLanOnLoopback
      ? [{ host: '127.0.0.1', port: config.webPort }]
      : [{ host: config.lanHost, port: config.webPort }, { host: '127.0.0.1', port: config.webPort }];
  } else {
    listeners = [{ host: '127.0.0.1', port: config.webPort }];
  }

  const servers = [];
  try {
    for (const entry of listeners) {
      const server = createGatewayServer(gateway);
      await listen(server, entry.port, entry.host);
      servers.push(server);
    }
  } catch (error) {
    for (const server of servers) await closeHttpServer(server);
    await gameHandle.close();
    const message = error && error.message ? error.message : String(error);
    throw new Error(`Failed to start gateway on ${config.mode} port ${config.webPort}: ${message}`);
  }

  const pageHost = '127.0.0.1';
  const pageUrl = `http://${pageHost}:${config.webPort}/?main-menu=1&lang=zh`;
  const lanAuthority = config.mode === 'lan' ? `${hostForUrl(config.lanHost)}:${config.webPort}` : null;
  const lanUrl = lanAuthority ? `http://${lanAuthority}/?main-menu=1&lang=zh` : null;
  const tailscaleUrl = config.mode === 'tailscale'
    ? `https://${config.tailscaleHost}/?main-menu=1&lang=zh`
    : null;
  const tailscaleServeCommand = config.mode === 'tailscale'
    ? `tailscale serve --bg http://127.0.0.1:${config.webPort}`
    : null;
  const openUrl = config.mode === 'lan'
    ? lanUrl
    : config.mode === 'tailscale'
      ? tailscaleUrl
      : pageUrl;

  let closing = false;
  let closePromise = null;
  function close() {
    if (closePromise) return closePromise;
    closing = true;
    closePromise = (async () => {
      for (const socket of proxiedSockets) {
        try {
          socket.destroy();
        } catch (error) {
          // Socket already closed.
        }
      }
      proxiedSockets.clear();
      for (const server of servers) await closeHttpServer(server);
      await gameHandle.close();
    })();
    return closePromise;
  }

  return {
    config,
    runtimeConfig,
    gameHandle,
    webPort: config.webPort,
    pageUrl,
    lanUrl,
    tailscaleUrl,
    openUrl,
    tailscaleServeCommand,
    allowedHosts: policy.hosts,
    allowedOrigins: policy.origins,
    pagesOrigin: config.pagesOrigin,
    crossOriginPolicy: policy.crossOriginPolicy,
    close,
    get closing() {
      return closing;
    },
  };
}

async function main(argv = process.argv.slice(2)) {
  let config;
  try {
    config = parseArgs(argv);
  } catch (error) {
    console.error(`[ERROR] ${error.message}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (config.help) {
    console.log(USAGE);
    return;
  }

  let handle;
  try {
    handle = await startLauncher(config);
  } catch (error) {
    console.error(`[ERROR] ${error && error.message ? error.message : error}`);
    process.exitCode = 1;
    return;
  }

  const { gameHandle, config: active } = handle;
  console.log(`Game server: ws://127.0.0.1:${gameHandle.port}`);
  console.log(`Web page:    ${handle.pageUrl}`);
  console.log(`Same-origin WebSocket: /ws -> 127.0.0.1:${gameHandle.port}`);
  console.log(`Version:     ${active.version}`);
  if (active.mode === 'loopback') {
    console.log('Mode:        loopback only (local machine)');
  } else if (active.mode === 'lan') {
    console.log(`Mode:        explicit LAN bind (${active.lanHost})`);
    console.log(`LAN page:    ${handle.lanUrl}`);
    console.log('Only the chosen private address and loopback are bound. No firewall or router changes were made; use only on a trusted network.');
  } else if (active.mode === 'tailscale') {
    console.log(`Mode:        Tailscale Serve reverse proxy for ${active.tailscaleHost} (gateway stays on loopback)`);
    console.log(`Tailnet page: ${handle.tailscaleUrl}`);
    if (active.pagesOrigin) {
      console.log(`Pages origin: ${active.pagesOrigin} -> wss://${active.tailscaleHost}/ws (exact Host/Origin pair only)`);
    }
    console.log('Run this manually after starting the launcher (it is never executed automatically):');
    console.log(`  ${handle.tailscaleServeCommand}`);
    console.log('Only tailnet members can connect. Do not enable Tailscale Funnel.');
  }
  console.log('Close this window to stop the servers.');

  if (!active.noOpen) openBrowser(handle.openUrl);

  let shuttingDown = false;
  async function shutdown(exitCode) {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await handle.close();
    } catch (error) {
      // Best-effort cleanup.
    }
    if (typeof exitCode === 'number') process.exit(exitCode);
  }
  process.on('SIGINT', () => {
    void shutdown(0);
  });
  process.on('SIGTERM', () => {
    void shutdown(0);
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[ERROR] ${error && error.stack ? error.stack : error}`);
    process.exitCode = 1;
  });
}

module.exports = {
  parseArgs,
  validateLauncherConfig,
  buildAccessPolicy,
  startLauncher,
  injectRuntimeConfig,
  buildPublicOrigin,
  DEFAULT_WEB_PORT,
  DEFAULT_GAME_PORT,
  DEFAULT_VERSION,
};
