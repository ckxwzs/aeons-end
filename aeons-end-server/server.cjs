'use strict';

const http = require('node:http');
const { WebSocketServer, WebSocket } = require('ws');
const { RoomStore, RoomError } = require('./rooms.cjs');
const {
  isLoopbackHost,
  buildOriginAllowlist,
  buildHostAllowlist,
  buildCrossOriginPolicy,
  isCrossOriginAllowed,
  isHostAllowed,
  isLoopbackRequest,
  isOriginAllowed,
  isSameOriginHeader,
} = require('./net-policy.cjs');

const DEFAULT_PORT = 5197;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_VERSION = 'preview-13';
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MIN_SEATS = 2;
const MAX_SEATS = 4;
const CONFIG_KEYS = new Set(['mages', 'nemesis', 'difficulty', 'expansions']);

function validateConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'INVALID_CONFIG' };
  }
  for (const key of Object.keys(raw)) {
    if (!CONFIG_KEYS.has(key)) return { error: 'INVALID_CONFIG' };
  }
  const { mages, nemesis, difficulty, expansions } = raw;
  if (!Array.isArray(mages)) return { error: 'INVALID_CONFIG' };
  if (mages.length < MIN_SEATS || mages.length > MAX_SEATS) {
    return { error: 'INVALID_SEAT_COUNT' };
  }
  if (!mages.every((mage) => typeof mage === 'string' && mage.length > 0)) {
    return { error: 'INVALID_CONFIG' };
  }
  if (typeof nemesis !== 'string' || nemesis.length === 0) {
    return { error: 'INVALID_CONFIG' };
  }
  if (typeof difficulty !== 'string' || difficulty.length === 0) {
    return { error: 'INVALID_CONFIG' };
  }
  if (expansions !== undefined) {
    if (!Array.isArray(expansions) || expansions.length === 0
      || !expansions.every((box) => typeof box === 'string' && box.length > 0)) {
      return { error: 'INVALID_EXPANSIONS' };
    }
  }
  const config = { mages: mages.slice(), nemesis, difficulty };
  if (expansions !== undefined) config.expansions = expansions.slice();
  return { config };
}

function errorCode(error) {
  if (error instanceof RoomError) return error.code;
  if (error && typeof error.code === 'string' && error.code.length > 0) return error.code;
  return 'INTERNAL_ERROR';
}

async function startServer(options = {}) {
  const {
    port = DEFAULT_PORT,
    host = DEFAULT_HOST,
    createMatch,
    apply,
    project,
    allowedOrigins,
    allowedHosts,
    crossOriginPolicy: rawCrossOriginPolicy,
    version = DEFAULT_VERSION,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
  } = options;
  if (typeof createMatch !== 'function') throw new TypeError('createMatch must be a function');
  if (typeof apply !== 'function') throw new TypeError('apply must be a function');
  if (typeof project !== 'function') throw new TypeError('project must be a function');
  if (!isLoopbackHost(host)) throw new TypeError('host must be a loopback address');
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError('port must be an integer between 0 and 65535');
  }
  if (typeof version !== 'string' || version.length === 0) {
    throw new TypeError('version must be a non-empty string');
  }
  if (!Number.isInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 0) {
    throw new TypeError('heartbeatIntervalMs must be a non-negative integer');
  }
  const originAllowlist = buildOriginAllowlist(allowedOrigins);
  const hostAllowlist = buildHostAllowlist(allowedHosts);
  const crossOriginPolicy = rawCrossOriginPolicy === undefined
    ? undefined
    : buildCrossOriginPolicy(rawCrossOriginPolicy);

  const store = new RoomStore({ apply, project });
  const bindings = new Map();
  const roomSockets = new Map();
  let closing = false;
  let closePromise = null;

  const httpServer = http.createServer((request, response) => {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  wss.on('error', () => {});

  let heartbeatTimer = null;
  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = setInterval(() => {
      for (const ws of wss.clients) {
        if (ws.isAlive === false) {
          try {
            ws.terminate();
          } catch (error) {
            // Socket already closed.
          }
          continue;
        }
        ws.isAlive = false;
        try {
          ws.ping();
        } catch (error) {
          // Socket already closed.
        }
      }
    }, heartbeatIntervalMs);
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
  }

  function send(ws, message) {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(message));
  }

  function sendError(ws, code) {
    send(ws, { type: 'error', code });
  }

  function bind(ws, result) {
    const binding = {
      roomCode: result.roomCode,
      seatIndex: result.seatIndex,
      connectionId: result.connectionId,
    };
    bindings.set(ws, binding);
    let sockets = roomSockets.get(binding.roomCode);
    if (!sockets) {
      sockets = new Set();
      roomSockets.set(binding.roomCode, sockets);
    }
    sockets.add(ws);
  }

  function detach(ws) {
    const binding = bindings.get(ws);
    bindings.delete(ws);
    if (!binding) return undefined;
    const sockets = roomSockets.get(binding.roomCode);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) roomSockets.delete(binding.roomCode);
    }
    return binding;
  }

  function broadcastState(roomCode) {
    if (closing) return;
    const sockets = roomSockets.get(roomCode);
    if (!sockets) return;
    for (const ws of [...sockets]) {
      const binding = bindings.get(ws);
      if (!binding || binding.roomCode !== roomCode) continue;
      if (ws.readyState !== WebSocket.OPEN) continue;
      let snapshot;
      try {
        snapshot = store.snapshot(roomCode, binding.seatIndex, binding.connectionId);
      } catch (error) {
        detach(ws);
        try {
          ws.close(4002, 'stale');
        } catch (closeError) {
          // Socket already closed.
        }
        continue;
      }
      const connected = [];
      snapshot.seats.forEach((seat, index) => {
        if (seat.connected) connected.push(index);
      });
      send(ws, {
        type: 'state',
        roomCode,
        seatIndex: binding.seatIndex,
        seq: snapshot.seq,
        connected,
        view: snapshot.view,
      });
    }
  }

  function checkClientVersion(ws, message) {
    if (message.clientVersion === undefined) {
      if (ws.isLoopbackClient === true) return true;
      sendError(ws, 'VERSION_MISMATCH');
      return false;
    }
    if (typeof message.clientVersion !== 'string' || message.clientVersion.length === 0) {
      sendError(ws, 'INVALID_MESSAGE');
      return false;
    }
    if (message.clientVersion !== version) {
      sendError(ws, 'VERSION_MISMATCH');
      return false;
    }
    return true;
  }

  function handleMessage(ws, raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      sendError(ws, 'INVALID_MESSAGE');
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      sendError(ws, 'INVALID_MESSAGE');
      return;
    }
    if (message.type === 'ping') {
      send(ws, typeof message.t === 'number' ? { type: 'pong', t: message.t } : { type: 'pong' });
      return;
    }
    const binding = bindings.get(ws);

    if (message.type === 'create') {
      if (binding) {
        sendError(ws, 'ALREADY_IN_ROOM');
        return;
      }
      if (!checkClientVersion(ws, message)) return;
      const validated = validateConfig(message.config);
      if (validated.error) {
        sendError(ws, validated.error);
        return;
      }
      let state;
      try {
        state = createMatch(validated.config);
      } catch (error) {
        sendError(ws, errorCode(error));
        return;
      }
      let result;
      try {
        result = store.create({ seatCount: validated.config.mages.length, state });
      } catch (error) {
        sendError(ws, errorCode(error));
        return;
      }
      bind(ws, result);
      send(ws, {
        type: 'joined',
        roomCode: result.roomCode,
        seatIndex: result.seatIndex,
        token: result.token,
        version,
      });
      broadcastState(result.roomCode);
      return;
    }

    if (message.type === 'join') {
      if (binding) {
        sendError(ws, 'ALREADY_IN_ROOM');
        return;
      }
      if (!checkClientVersion(ws, message)) return;
      let result;
      try {
        result = store.join(message.roomCode);
      } catch (error) {
        sendError(ws, errorCode(error));
        return;
      }
      bind(ws, result);
      send(ws, {
        type: 'joined',
        roomCode: result.roomCode,
        seatIndex: result.seatIndex,
        token: result.token,
        version,
      });
      broadcastState(result.roomCode);
      return;
    }

    if (message.type === 'reconnect') {
      if (binding) {
        sendError(ws, 'ALREADY_IN_ROOM');
        return;
      }
      if (!checkClientVersion(ws, message)) return;
      let result;
      try {
        result = store.reconnect(message.roomCode, message.token);
      } catch (error) {
        sendError(ws, errorCode(error));
        return;
      }
      const sockets = roomSockets.get(result.roomCode);
      if (sockets) {
        for (const other of [...sockets]) {
          if (other === ws) continue;
          const otherBinding = bindings.get(other);
          if (otherBinding && otherBinding.seatIndex === result.seatIndex) {
            detach(other);
            try {
              other.close(4001, 'replaced');
            } catch (closeError) {
              // Socket already closed.
            }
          }
        }
      }
      bind(ws, result);
      send(ws, {
        type: 'joined',
        roomCode: result.roomCode,
        seatIndex: result.seatIndex,
        token: message.token,
        version,
      });
      broadcastState(result.roomCode);
      return;
    }

    if (message.type === 'act') {
      if (!binding) {
        sendError(ws, 'NOT_IN_ROOM');
        return;
      }
      let result;
      try {
        result = store.act(binding.roomCode, binding.seatIndex, {
          connectionId: binding.connectionId,
          requestId: message.requestId,
          expectedSeq: message.expectedSeq,
          command: message.command,
        });
      } catch (error) {
        sendError(ws, errorCode(error));
        return;
      }
      send(ws, { type: 'ack', requestId: message.requestId, seq: result.seq });
      if (!result.duplicate) broadcastState(binding.roomCode);
      return;
    }

    sendError(ws, 'INVALID_MESSAGE');
  }

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('error', () => {});
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data, isBinary) => {
      ws.isAlive = true;
      if (closing) return;
      if (isBinary) {
        sendError(ws, 'INVALID_MESSAGE');
        return;
      }
      handleMessage(ws, data.toString('utf8'));
    });
    ws.on('close', () => {
      const binding = detach(ws);
      if (!binding) return;
      try {
        store.disconnect(binding.roomCode, binding.seatIndex, binding.connectionId);
      } catch (error) {
        return;
      }
      broadcastState(binding.roomCode);
    });
  });

  httpServer.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {});
    let pathname;
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch (error) {
      pathname = null;
    }
    if (pathname !== '/' && pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const hostAllowed = isHostAllowed(request.headers.host, hostAllowlist);
    const crossOriginAllowed = isCrossOriginAllowed(
      request.headers.host,
      request.headers.origin,
      crossOriginPolicy,
    );
    const originAllowed = crossOriginAllowed || isOriginAllowed(request.headers.origin, originAllowlist);
    if (!hostAllowed || !originAllowed) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    if (
      !crossOriginAllowed
      && (hostAllowlist !== undefined || originAllowlist !== undefined)
      && !isSameOriginHeader(request.headers.host, request.headers.origin)
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const loopbackClient = isLoopbackRequest(request.headers.host, request.headers.origin);
    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.isLoopbackClient = loopbackClient;
      wss.emit('connection', ws, request);
    });
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      httpServer.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      httpServer.removeListener('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port, host);
  });

  const address = httpServer.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  const urlHost = host.includes(':') ? `[${host}]` : host;

  function close() {
    if (closePromise) return closePromise;
    closing = true;
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    closePromise = new Promise((resolve) => {
      for (const ws of wss.clients) {
        try {
          ws.terminate();
        } catch (error) {
          // Socket already closed.
        }
      }
      wss.close(() => {
        httpServer.close(() => resolve());
        if (typeof httpServer.closeAllConnections === 'function') {
          httpServer.closeAllConnections();
        }
      });
    });
    return closePromise;
  }

  return {
    port: actualPort,
    host,
    url: `ws://${urlHost}:${actualPort}`,
    version,
    close,
  };
}

if (require.main === module) {
  const { createMatch, apply, project } = require('./match.cjs');
  startServer({ createMatch, apply, project })
    .then((handle) => {
      console.log(`aeons-end-server listening on ${handle.url}`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

module.exports = { startServer, DEFAULT_VERSION };
