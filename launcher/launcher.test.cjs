'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const {
  parseArgs,
  validateLauncherConfig,
  startLauncher,
  injectRuntimeConfig,
  DEFAULT_VERSION,
} = require('./launch.cjs');
const WsClient = require('../aeons-end-server/node_modules/ws');

const TEST_PORT = 5372;
const LAN_HOST = '192.168.50.10';
const TAILSCALE_HOST = 'demo.tail1234.ts.net';
const PAGES_ORIGIN = 'https://ckxwzs.github.io';
const VALID_CONFIG = {
  mages: ['jian', 'brama'],
  nemesis: 'rageborne',
  difficulty: 'standard',
  expansions: ['aeons_end'],
};

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function makePackageCandidate() {
  const candidate = fs.mkdtempSync(path.join(os.tmpdir(), 'aeons-end-candidate-'));
  const serverSrc = path.join(__dirname, '..', 'aeons-end-server');
  const serverDest = path.join(candidate, 'aeons-end-server');
  fs.mkdirSync(serverDest, { recursive: true });
  for (const name of [
    'server.cjs',
    'match.cjs',
    'authority.cjs',
    'projection.cjs',
    'decision-view.cjs',
    'rooms.cjs',
    'room-content.cjs',
    'net-policy.cjs',
  ]) {
    fs.copyFileSync(path.join(serverSrc, name), path.join(serverDest, name));
  }
  fs.mkdirSync(path.join(serverDest, 'node_modules'), { recursive: true });
  fs.cpSync(
    path.join(serverSrc, 'node_modules', 'ws'),
    path.join(serverDest, 'node_modules', 'ws'),
    { recursive: true },
  );
  fs.mkdirSync(path.join(candidate, 'aeons-end-engine'), { recursive: true });
  fs.cpSync(
    path.join(__dirname, '..', 'aeons-end-engine', 'dist'),
    path.join(candidate, 'aeons-end-engine', 'dist'),
    { recursive: true },
  );
  fs.copyFileSync(path.join(__dirname, 'launch.cjs'), path.join(candidate, 'launch.cjs'));
  fs.mkdirSync(path.join(candidate, 'site', 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(candidate, 'site', 'index.html'),
    '<!doctype html><html><head><title>package</title></head><body><div id="marker">package-fixture</div></body></html>',
    'utf8',
  );
  fs.writeFileSync(path.join(candidate, 'site', 'assets', 'app.js'), 'window.__PACKAGE__ = true;\n', 'utf8');
  return candidate;
}

async function removeDirWithRetries(dir) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === 19) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

function spawnLauncher(candidate, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(candidate, 'launch.cjs'), ...args], {
      cwd: candidate,
      env: { ...process.env, VITE_GAME_VERSION: 'preview-13' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`launcher cold start timeout\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, 15_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (!settled && /Web page:\s+http:\/\/127\.0\.0\.1:\d+/.test(stdout)) {
        settled = true;
        clearTimeout(timer);
        resolve({ child, stdout, stderr });
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`launcher exited early code=${code} signal=${signal}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    });
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });
}

function makeSite(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-site-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><head><title>fixture</title></head><body><div id="marker">site-fixture</div></body></html>',
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'window.__FIXTURE__ = true;\n', 'utf8');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function httpGet(port, { path: requestPath = '/', host, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: requestPath, method, headers: { Host: host } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function rawUpgradeStatus(port, { host, origin, path: requestPath = '/ws', omitOrigin = false } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    let settled = false;
    let data = '';
    const finish = (value, error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    socket.setTimeout(2000, () => finish(null, new Error('raw upgrade timeout')));
    socket.on('error', (error) => finish(null, error));
    socket.on('close', () => {
      if (!settled) finish(null, new Error('connection closed before response'));
    });
    socket.on('connect', () => {
      const lines = [
        `GET ${requestPath} HTTP/1.1`,
        `Host: ${host}`,
        'Connection: Upgrade',
        'Upgrade: websocket',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: MDEyMzQ1Njc4OWFiY2RlZg==',
      ];
      if (!omitOrigin) lines.push(`Origin: ${origin}`);
      lines.push('', '');
      socket.write(lines.join('\r\n'));
    });
    socket.on('data', (chunk) => {
      data += chunk.toString('latin1');
      const end = data.indexOf('\r\n');
      if (end === -1) return;
      const statusLine = data.slice(0, end);
      const match = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine);
      if (!match) finish(null, new Error(`bad status line: ${statusLine}`));
      else finish(Number(match[1]));
    });
  });
}

function createWsClient(port, { host, origin, path: wsPath = '/ws' } = {}) {
  const ws = new WsClient(`ws://127.0.0.1:${port}${wsPath}`, {
    origin,
    headers: { host },
  });
  const inbox = [];
  const waiters = [];
  let closed = null;
  const opened = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  ws.on('error', () => {});
  ws.on('message', (data) => {
    let message;
    try {
      message = JSON.parse(data.toString('utf8'));
    } catch (error) {
      return;
    }
    const index = waiters.findIndex((waiter) => waiter.predicate(message));
    if (index !== -1) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      inbox.push(message);
    }
  });
  ws.on('close', (code) => {
    closed = code;
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(`socket closed before message: ${closed}`));
    }
  });
  function next(predicate = () => true, timeoutMs = 3000) {
    const index = inbox.findIndex(predicate);
    if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
    if (closed !== null) return Promise.reject(new Error(`socket closed: ${closed}`));
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const position = waiters.indexOf(waiter);
        if (position !== -1) waiters.splice(position, 1);
        reject(new Error('timed out waiting for message'));
      }, timeoutMs);
      waiters.push(waiter);
    });
  }
  function send(message) {
    ws.send(JSON.stringify(message));
  }
  function close() {
    try {
      ws.terminate();
    } catch (error) {
      // Already closed.
    }
  }
  return { ws, opened, next, send, close };
}

test('parseArgs keeps loopback defaults and rejects arbitrary addresses', () => {
  const defaults = parseArgs([], {});
  assert.equal(defaults.noOpen, false);
  assert.equal(defaults.mode, 'loopback');
  assert.equal(defaults.lanHost, null);
  assert.equal(defaults.tailscaleHost, null);
  assert.equal(defaults.webPort, 5198);
  assert.equal(defaults.gamePort, 5197);
  assert.equal(defaults.version, DEFAULT_VERSION);
  assert.equal(parseArgs(['--no-open'], { VITE_GAME_VERSION: 'preview-custom' }).version, 'preview-custom');

  const lan = parseArgs(['--lan-host', '192.168.1.20', '--no-open'], {});
  assert.equal(lan.mode, 'lan');
  assert.equal(lan.lanHost, '192.168.1.20');
  assert.equal(parseArgs(['--lan-host', '10.0.0.8'], {}).lanHost, '10.0.0.8');
  assert.equal(parseArgs(['--lan-host', '172.16.4.9'], {}).lanHost, '172.16.4.9');
  assert.equal(parseArgs(['--lan-host', '100.64.12.7'], {}).lanHost, '100.64.12.7');
  assert.equal(parseArgs(['--lan-host', 'fd7a:115c:a1e0::1'], {}).lanHost, 'fd7a:115c:a1e0::1');

  const tailscale = parseArgs(['--tailscale-host', 'My-PC.tail1234.ts.net'], {});
  assert.equal(tailscale.mode, 'tailscale');
  assert.equal(tailscale.tailscaleHost, 'my-pc.tail1234.ts.net');
  assert.equal(
    parseArgs(['--tailscale-host', TAILSCALE_HOST, '--tailscale-serve'], {}).tailscaleServe,
    true,
  );

  for (const bad of ['0.0.0.0', '::', '255.255.255.255', '8.8.8.8', '127.0.0.1', 'localhost', '192.168.1.999', 'example.com']) {
    assert.throws(() => parseArgs(['--lan-host', bad], {}), /private or virtual address/);
  }
  for (const bad of ['example.com', 'foo.ts.net.evil.com', 'https://foo.tail1234.ts.net', 'foo.tail1234.ts.net:443', 'ts.net', 'a.ts.net']) {
    assert.throws(() => parseArgs(['--tailscale-host', bad], {}), /\.ts\.net/);
  }
  assert.throws(() => parseArgs(['--host', '127.0.0.1'], {}), /Unknown option/);
  assert.throws(() => parseArgs(['--lan-host', '192.168.1.20', '--tailscale-host', TAILSCALE_HOST], {}), /cannot be combined/);
  assert.throws(() => parseArgs(['--tailscale-serve'], {}), /requires --tailscale-host/);

  const pages = parseArgs(['--tailscale-host', TAILSCALE_HOST, '--pages-origin', PAGES_ORIGIN], {});
  assert.equal(pages.mode, 'tailscale');
  assert.equal(pages.pagesOrigin, PAGES_ORIGIN);
  assert.throws(() => parseArgs(['--pages-origin', PAGES_ORIGIN], {}), /requires --tailscale-host/);
  assert.throws(
    () => parseArgs(['--lan-host', '192.168.1.20', '--pages-origin', PAGES_ORIGIN], {}),
    /requires --tailscale-host/,
  );
  for (const bad of [
    'http://ckxwzs.github.io',
    'https://ckxwzs.github.io/',
    'https://ckxwzs.github.io/repo',
    'https://ckxwzs.github.io?x=1',
    'https://ckxwzs.github.io#x',
    'https://ckxwzs.github.io:8443',
    'https://evil.example',
    'https://ckxwzs.github.io.evil.example',
    'https://*.github.io',
    'https://other.github.io.evil.example',
  ]) {
    assert.throws(
      () => parseArgs(['--tailscale-host', TAILSCALE_HOST, '--pages-origin', bad], {}),
      /pages-origin/,
    );
  }
  assert.throws(
    () => validateLauncherConfig({ mode: 'loopback', pagesOrigin: PAGES_ORIGIN }),
    /only valid in Tailscale mode/,
  );
  assert.throws(
    () => validateLauncherConfig({ mode: 'lan', lanHost: '192.168.1.20', pagesOrigin: PAGES_ORIGIN }),
    /only valid in Tailscale mode/,
  );
  assert.throws(() => parseArgs(['--web-port', '0'], {}), /--web-port/);
  assert.throws(() => validateLauncherConfig({ mode: 'lan', lanHost: '8.8.4.4' }), /private or virtual/);
  assert.throws(() => validateLauncherConfig({ mode: 'loopback', simulateLanOnLoopback: true }), /only valid in LAN mode/);
});

test('cli rejects arbitrary listen addresses without starting a server', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'launch.cjs'), '--lan-host', '0.0.0.0'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /private or virtual address/);
  assert.match(result.stderr, /Usage:/);
});

test('runtime config injection is placed before the closing head tag', () => {
  const injected = injectRuntimeConfig(
    '<html><head><title>x</title></head><body>ok</body></html>',
    { onlineMode: 'same-origin', wsPath: '/ws', gameVersion: 'preview-13', extra: '</script>' },
  );
  assert.match(injected, /<\/script><\/head>/);
  assert.match(injected, /"onlineMode":"same-origin"/);
  assert.match(injected, /\\u003c\/script>/);
});

test('loopback launcher serves the site and proxies same-origin /ws on 127.0.0.1:5372', async (t) => {
  const siteDir = makeSite(t);
  const handle = await startLauncher({
    siteDir,
    webPort: TEST_PORT,
    gamePort: 0,
    noOpen: true,
    version: 'preview-13',
  });
  t.after(() => handle.close());
  assert.equal(handle.config.mode, 'loopback');
  assert.equal(handle.runtimeConfig.onlineMode, 'same-origin');
  assert.equal(handle.runtimeConfig.wsPath, '/ws');
  assert.equal(handle.runtimeConfig.publicOrigin, `http://127.0.0.1:${TEST_PORT}`);
  assert.equal('gameVersion' in handle.runtimeConfig, false);
  assert.equal(handle.openUrl, handle.pageUrl);
  assert.ok(handle.allowedHosts.includes(`127.0.0.1:${TEST_PORT}`));

  const index = await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}` });
  assert.equal(index.status, 200);
  assert.match(index.body, /site-fixture/);
  assert.match(index.body, new RegExp(`window\\.__AEONS_END_RUNTIME__=\\{"onlineMode":"same-origin","wsPath":"/ws","publicOrigin":"http://127\\.0\\.0\\.1:${TEST_PORT}"\\}`));
  assert.equal(index.headers['cache-control'], 'no-cache');

  assert.equal((await httpGet(TEST_PORT, { host: `localhost:${TEST_PORT}` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `[::1]:${TEST_PORT}` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `evil.example:${TEST_PORT}` })).status, 403);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:5198` })).status, 403);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, path: '/assets/app.js' })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, path: '/assets/..%2F..%2Faeons-end-server%2Fserver.cjs' })).status, 403);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, path: '/aeons-end-server/server.cjs' })).status, 404);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, method: 'POST' })).status, 405);

  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, origin: `http://127.0.0.1:${TEST_PORT}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `localhost:${TEST_PORT}`, origin: `http://localhost:${TEST_PORT}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, origin: 'http://evil.example' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, origin: `http://127.0.0.1:${TEST_PORT}`, omitOrigin: true }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `localhost:${TEST_PORT}`, origin: `http://127.0.0.1:${TEST_PORT}` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, origin: `http://127.0.0.1:${TEST_PORT}`, path: '/other' }),
    404,
  );

  const host = `127.0.0.1:${TEST_PORT}`;
  const origin = `http://127.0.0.1:${TEST_PORT}`;
  const first = createWsClient(TEST_PORT, { host, origin });
  t.after(() => first.close());
  await first.opened;
  first.send({ type: 'ping', t: 7 });
  assert.deepEqual(await first.next((message) => message.type === 'pong'), { type: 'pong', t: 7 });
  first.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-13' });
  const joined = await first.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-13');
  assert.equal(joined.seatIndex, 0);
  const state = await first.next((message) => message.type === 'state');
  assert.equal(state.roomCode, joined.roomCode);

  const second = createWsClient(TEST_PORT, { host, origin });
  t.after(() => second.close());
  await second.opened;
  second.send({ type: 'join', roomCode: joined.roomCode, clientVersion: 'preview-13' });
  const joinedSecond = await second.next((message) => message.type === 'joined');
  assert.equal(joinedSecond.roomCode, joined.roomCode);
  assert.equal(joinedSecond.seatIndex, 1);
  const secondState = await second.next((message) => message.type === 'state');
  assert.deepEqual(secondState.connected, [0, 1]);

  const mismatch = createWsClient(TEST_PORT, { host, origin });
  t.after(() => mismatch.close());
  await mismatch.opened;
  mismatch.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-12' });
  assert.deepEqual(await mismatch.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });

  const legacy = createWsClient(TEST_PORT, { host, origin });
  t.after(() => legacy.close());
  await legacy.opened;
  legacy.send({ type: 'create', config: VALID_CONFIG });
  const legacyJoined = await legacy.next((message) => message.type === 'joined');
  assert.equal(legacyJoined.version, 'preview-13');
  assert.equal(legacyJoined.seatIndex, 0);
});

test('simulated LAN host accepts only the exact selected private authority on 127.0.0.1:5372', async (t) => {
  const siteDir = makeSite(t);
  const handle = await startLauncher({
    mode: 'lan',
    lanHost: LAN_HOST,
    simulateLanOnLoopback: true,
    siteDir,
    webPort: TEST_PORT,
    gamePort: 0,
    noOpen: true,
  });
  t.after(() => handle.close());
  assert.equal(handle.lanUrl, `http://${LAN_HOST}:${TEST_PORT}/?main-menu=1&lang=zh`);
  assert.equal(handle.openUrl, handle.lanUrl);
  assert.equal(handle.runtimeConfig.publicOrigin, `http://${LAN_HOST}:${TEST_PORT}`);
  assert.ok(handle.allowedOrigins.includes(`http://${LAN_HOST}:${TEST_PORT}`));
  assert.ok(handle.allowedOrigins.includes(`http://127.0.0.1:${TEST_PORT}`));

  assert.equal((await httpGet(TEST_PORT, { host: `${LAN_HOST}:${TEST_PORT}` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `192.168.50.11:${TEST_PORT}` })).status, 403);
  assert.equal((await httpGet(TEST_PORT, { host: 'evil.example' })).status, 403);

  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${LAN_HOST}:${TEST_PORT}`, origin: `http://${LAN_HOST}:${TEST_PORT}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${LAN_HOST}:${TEST_PORT}`, origin: `http://192.168.50.11:${TEST_PORT}` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${LAN_HOST}:${TEST_PORT}`, origin: `http://127.0.0.1:${TEST_PORT}` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `192.168.50.11:${TEST_PORT}`, origin: `http://${LAN_HOST}:${TEST_PORT}` }),
    403,
  );

  const host = `${LAN_HOST}:${TEST_PORT}`;
  const origin = `http://${LAN_HOST}:${TEST_PORT}`;
  const legacyLan = createWsClient(TEST_PORT, { host, origin });
  t.after(() => legacyLan.close());
  await legacyLan.opened;
  legacyLan.send({ type: 'create', config: VALID_CONFIG });
  assert.deepEqual(await legacyLan.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });
  const first = createWsClient(TEST_PORT, { host, origin });
  t.after(() => first.close());
  await first.opened;
  first.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-13' });
  const joined = await first.next((message) => message.type === 'joined');
  const state = await first.next((message) => message.type === 'state');

  const second = createWsClient(TEST_PORT, { host, origin });
  t.after(() => second.close());
  await second.opened;
  second.send({ type: 'join', roomCode: joined.roomCode, clientVersion: 'preview-13' });
  const joinedSecond = await second.next((message) => message.type === 'joined');
  assert.equal(joinedSecond.seatIndex, 1);
  const secondState = await second.next((message) => message.type === 'state');
  assert.deepEqual(secondState.connected, [0, 1]);
  assert.equal(state.roomCode, secondState.roomCode);
});

test('tailscale mode stays on loopback and accepts only the exact tailnet host and origin', async (t) => {
  const siteDir = makeSite(t);
  const handle = await startLauncher({
    mode: 'tailscale',
    tailscaleHost: TAILSCALE_HOST,
    tailscaleServe: true,
    siteDir,
    webPort: TEST_PORT,
    gamePort: 0,
    noOpen: true,
  });
  t.after(() => handle.close());
  assert.equal(handle.tailscaleUrl, `https://${TAILSCALE_HOST}/?main-menu=1&lang=zh`);
  assert.equal(handle.openUrl, handle.tailscaleUrl);
  assert.equal(handle.runtimeConfig.publicOrigin, `https://${TAILSCALE_HOST}`);
  assert.equal(handle.tailscaleServeCommand, `tailscale serve --bg http://127.0.0.1:${TEST_PORT}`);
  assert.ok(handle.allowedOrigins.includes(`https://${TAILSCALE_HOST}`));
  assert.ok(handle.allowedHosts.includes(TAILSCALE_HOST));
  assert.ok(handle.allowedHosts.includes(`${TAILSCALE_HOST}:443`));

  assert.equal((await httpGet(TEST_PORT, { host: TAILSCALE_HOST })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `${TAILSCALE_HOST}:443` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}` })).status, 200);
  assert.equal((await httpGet(TEST_PORT, { host: `${TAILSCALE_HOST}.evil.example` })).status, 403);
  assert.equal((await httpGet(TEST_PORT, { host: 'evil.example' })).status, 403);

  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: `https://${TAILSCALE_HOST}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${TAILSCALE_HOST}:443`, origin: `https://${TAILSCALE_HOST}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: `https://${TAILSCALE_HOST}:443` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST.toUpperCase(), origin: `https://${TAILSCALE_HOST}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: `https://${TAILSCALE_HOST}.evil.example` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: `http://${TAILSCALE_HOST}` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${TAILSCALE_HOST}:443`, origin: `https://127.0.0.1:${TEST_PORT}` }),
    403,
  );

  const first = createWsClient(TEST_PORT, {
    host: TAILSCALE_HOST,
    origin: `https://${TAILSCALE_HOST}`,
  });
  t.after(() => first.close());
  await first.opened;
  const legacyTailscale = createWsClient(TEST_PORT, {
    host: TAILSCALE_HOST,
    origin: `https://${TAILSCALE_HOST}`,
  });
  t.after(() => legacyTailscale.close());
  await legacyTailscale.opened;
  legacyTailscale.send({ type: 'create', config: VALID_CONFIG });
  assert.deepEqual(await legacyTailscale.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });

  first.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-13' });
  const joined = await first.next((message) => message.type === 'joined');
  assert.equal(joined.roomCode.length, 6);
  await first.next((message) => message.type === 'state');

  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: PAGES_ORIGIN }),
    403,
  );
});

test('pages origin reaches only the exact tailscale host /ws and keeps version checks', async (t) => {
  const siteDir = makeSite(t);
  const handle = await startLauncher({
    mode: 'tailscale',
    tailscaleHost: TAILSCALE_HOST,
    pagesOrigin: PAGES_ORIGIN,
    siteDir,
    webPort: TEST_PORT,
    gamePort: 0,
    noOpen: true,
  });
  t.after(() => handle.close());
  assert.equal(handle.pagesOrigin, PAGES_ORIGIN);
  assert.deepEqual(handle.crossOriginPolicy, {
    origin: PAGES_ORIGIN,
    hosts: [TAILSCALE_HOST, `${TAILSCALE_HOST}:443`],
  });
  assert.equal(handle.allowedOrigins.includes(PAGES_ORIGIN), false);
  assert.equal(handle.runtimeConfig.publicOrigin, `https://${TAILSCALE_HOST}`);

  assert.equal((await httpGet(TEST_PORT, { host: TAILSCALE_HOST })).status, 200);
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: PAGES_ORIGIN }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${TAILSCALE_HOST}:443`, origin: PAGES_ORIGIN }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST.toUpperCase(), origin: PAGES_ORIGIN }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin: `https://${TAILSCALE_HOST}` }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, {
      host: `127.0.0.1:${TEST_PORT}`,
      origin: `http://127.0.0.1:${TEST_PORT}`,
    }),
    101,
  );

  for (const origin of [
    `http://ckxwzs.github.io`,
    'https://ckxwzs.github.io.evil.example',
    'https://other.github.io',
    'https://ckxwzs.github.io/repo',
    'https://ckxwzs.github.io:8443',
    'https://evil.example',
  ]) {
    assert.equal(
      await rawUpgradeStatus(TEST_PORT, { host: TAILSCALE_HOST, origin }),
      403,
    );
  }
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${TAILSCALE_HOST}.evil.example`, origin: PAGES_ORIGIN }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `${TAILSCALE_HOST}:444`, origin: PAGES_ORIGIN }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: `127.0.0.1:${TEST_PORT}`, origin: PAGES_ORIGIN }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, { host: 'localhost', origin: PAGES_ORIGIN }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, {
      host: TAILSCALE_HOST,
      origin: PAGES_ORIGIN,
      path: '/ws?x=1',
    }),
    404,
  );
  assert.equal(
    await rawUpgradeStatus(TEST_PORT, {
      host: TAILSCALE_HOST,
      origin: PAGES_ORIGIN,
      path: '/other',
    }),
    404,
  );

  const wrongHost = createWsClient(TEST_PORT, {
    host: `127.0.0.1:${TEST_PORT}`,
    origin: PAGES_ORIGIN,
  });
  t.after(() => wrongHost.close());
  await assert.rejects(() => wrongHost.opened);
});

test('pages origin websocket keeps version enforcement and room sync', async (t) => {
  const siteDir = makeSite(t);
  const handle = await startLauncher({
    mode: 'tailscale',
    tailscaleHost: TAILSCALE_HOST,
    pagesOrigin: PAGES_ORIGIN,
    siteDir,
    webPort: TEST_PORT,
    gamePort: 0,
    noOpen: true,
  });
  t.after(() => handle.close());

  const legacy = createWsClient(TEST_PORT, { host: TAILSCALE_HOST, origin: PAGES_ORIGIN });
  t.after(() => legacy.close());
  await legacy.opened;
  legacy.send({ type: 'create', config: VALID_CONFIG });
  assert.deepEqual(await legacy.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });

  const mismatch = createWsClient(TEST_PORT, { host: TAILSCALE_HOST, origin: PAGES_ORIGIN });
  t.after(() => mismatch.close());
  await mismatch.opened;
  mismatch.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-12' });
  assert.deepEqual(await mismatch.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });

  const first = createWsClient(TEST_PORT, {
    host: TAILSCALE_HOST,
    origin: PAGES_ORIGIN,
  });
  t.after(() => first.close());
  await first.opened;
  first.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-13' });
  const joined = await first.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-13');
  const state = await first.next((message) => message.type === 'state');
  assert.equal(state.roomCode, joined.roomCode);

  const second = createWsClient(TEST_PORT, {
    host: `${TAILSCALE_HOST}:443`,
    origin: PAGES_ORIGIN,
  });
  t.after(() => second.close());
  await second.opened;
  second.send({ type: 'join', roomCode: joined.roomCode, clientVersion: 'preview-13' });
  const joinedSecond = await second.next((message) => message.type === 'joined');
  assert.equal(joinedSecond.seatIndex, 1);
  const secondState = await second.next((message) => message.type === 'state');
  assert.deepEqual(secondState.connected, [0, 1]);
  assert.equal(secondState.roomCode, state.roomCode);
});

test('package-root layout cold starts from an isolated candidate directory on loopback', async (t) => {
  const candidate = makePackageCandidate();
  let child = null;
  let client = null;
  t.after(async () => {
    if (client) client.close();
    if (child) await stopChild(child);
    await removeDirWithRetries(candidate);
  });
  assert.equal(fs.existsSync(path.join(candidate, 'aeons-end-server', 'net-policy.cjs')), true);
  assert.equal(fs.existsSync(path.join(candidate, 'launch.cjs')), true);
  assert.equal(fs.existsSync(path.join(candidate, 'site', 'index.html')), true);

  const webPort = await getFreePort();
  const handle = await spawnLauncher(candidate, ['--no-open', '--web-port', String(webPort), '--game-port', '0']);
  child = handle.child;
  const host = `127.0.0.1:${webPort}`;
  const origin = `http://${host}`;

  const index = await httpGet(webPort, { host });
  assert.equal(index.status, 200);
  assert.match(index.body, /package-fixture/);
  assert.match(index.body, /"onlineMode":"same-origin"/);
  assert.equal((await httpGet(webPort, { host, path: '/assets/app.js' })).status, 200);
  assert.equal((await httpGet(webPort, { host: `evil.example:${webPort}` })).status, 403);
  assert.equal(await rawUpgradeStatus(webPort, { host, origin }), 101);
  assert.equal(await rawUpgradeStatus(webPort, { host, origin: 'http://evil.example' }), 403);

  client = createWsClient(webPort, { host, origin });
  await client.opened;
  client.send({ type: 'ping', t: 11 });
  assert.deepEqual(await client.next((message) => message.type === 'pong'), { type: 'pong', t: 11 });
  client.send({ type: 'create', config: VALID_CONFIG, clientVersion: 'preview-13' });
  const joined = await client.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-13');
  assert.equal(joined.seatIndex, 0);
  const state = await client.next((message) => message.type === 'state');
  assert.equal(state.roomCode, joined.roomCode);
  assert.match(handle.stdout, /Web page:\s+http:\/\/127\.0\.0\.1:/);
});
