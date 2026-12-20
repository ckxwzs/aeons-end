'use strict';

const crypto = require('node:crypto');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const MIN_SEATS = 2;
const MAX_SEATS = 4;

class RoomError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'RoomError';
    this.code = code;
  }
}

function randomString(alphabet, length) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[crypto.randomInt(alphabet.length)];
  }
  return out;
}

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function randomConnectionId() {
  return crypto.randomBytes(16).toString('base64url');
}

function tokensEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function canonicalize(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const key of keys) {
      const item = value[key];
      if (item === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${canonicalize(item)}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new TypeError(`unsupported value: ${typeof value}`);
}

function requireSeatIndex(room, seatIndex) {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= room.seats.length) {
    throw new RoomError('INVALID_SEAT', 'seat index out of range');
  }
}

function occupiedSeat(room, seatIndex) {
  requireSeatIndex(room, seatIndex);
  const seat = room.seats[seatIndex];
  if (!seat.token) throw new RoomError('INVALID_SEAT', 'seat is empty');
  return seat;
}

function requireConnection(seat, connectionId) {
  if (typeof connectionId !== 'string' || !seat.connected || seat.connectionId !== connectionId) {
    throw new RoomError('STALE_CONNECTION', 'connection is not active for this seat');
  }
}

function isFull(room) {
  return room.seats.every((seat) => Boolean(seat.token));
}

class RoomStore {
  constructor(options = {}) {
    const { apply, project } = options;
    if (typeof apply !== 'function') throw new TypeError('apply must be a function');
    if (typeof project !== 'function') throw new TypeError('project must be a function');
    this._apply = apply;
    this._project = project;
    this._rooms = new Map();
  }

  _room(roomCode) {
    const room = typeof roomCode === 'string' ? this._rooms.get(roomCode) : undefined;
    if (!room) throw new RoomError('ROOM_NOT_FOUND', 'room not found');
    return room;
  }

  _newRoomCode() {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const code = randomString(CODE_ALPHABET, CODE_LENGTH);
      if (!this._rooms.has(code)) return code;
    }
    throw new RoomError('ROOM_CODE_EXHAUSTED', 'could not allocate room code');
  }

  _view(room, seatIndex, context = {}) {
    return this._project(room.state, seatIndex, { seq: room.seq, ...context });
  }

  _attach(room, seatIndex) {
    const seat = room.seats[seatIndex];
    seat.connected = true;
    seat.connectionId = randomConnectionId();
    return seat.connectionId;
  }

  create(options = {}) {
    const { seatCount = MIN_SEATS, state = null } = options;
    if (!Number.isInteger(seatCount) || seatCount < MIN_SEATS || seatCount > MAX_SEATS) {
      throw new RoomError('INVALID_SEAT_COUNT', `seatCount must be ${MIN_SEATS}-${MAX_SEATS}`);
    }
    const roomCode = this._newRoomCode();
    const room = {
      code: roomCode,
      state,
      seq: 0,
      seats: Array.from({ length: seatCount }, () => ({
        token: null,
        connected: false,
        connectionId: null,
        requests: new Map(),
      })),
    };
    this._rooms.set(roomCode, room);
    const token = randomToken();
    room.seats[0].token = token;
    const connectionId = this._attach(room, 0);
    return {
      roomCode,
      seatIndex: 0,
      token,
      connectionId,
      seq: room.seq,
      view: this._view(room, 0),
    };
  }

  join(roomCode) {
    const room = this._room(roomCode);
    const seatIndex = room.seats.findIndex((seat) => !seat.token);
    if (seatIndex === -1) throw new RoomError('ROOM_FULL', 'room is full');
    const token = randomToken();
    room.seats[seatIndex].token = token;
    const connectionId = this._attach(room, seatIndex);
    return {
      roomCode,
      seatIndex,
      token,
      connectionId,
      seq: room.seq,
      view: this._view(room, seatIndex),
    };
  }

  reconnect(roomCode, token) {
    const room = this._room(roomCode);
    const seatIndex = room.seats.findIndex((seat) => Boolean(seat.token) && tokensEqual(seat.token, token));
    if (seatIndex === -1) throw new RoomError('INVALID_TOKEN', 'token does not match any seat');
    const connectionId = this._attach(room, seatIndex);
    return {
      roomCode,
      seatIndex,
      connectionId,
      seq: room.seq,
      view: this._view(room, seatIndex),
    };
  }

  disconnect(roomCode, seatIndex, connectionId) {
    const room = this._room(roomCode);
    const seat = occupiedSeat(room, seatIndex);
    requireConnection(seat, connectionId);
    seat.connected = false;
    seat.connectionId = null;
    return { seatIndex, connected: false };
  }

  act(roomCode, seatIndex, request) {
    const room = this._room(roomCode);
    const seat = occupiedSeat(room, seatIndex);
    if (!request || typeof request !== 'object') {
      throw new RoomError('INVALID_REQUEST', 'request object required');
    }
    const { connectionId, requestId, expectedSeq, command } = request;
    requireConnection(seat, connectionId);
    if (typeof requestId !== 'string' || requestId.length === 0) {
      throw new RoomError('INVALID_REQUEST', 'requestId must be a non-empty string');
    }
    if (!Number.isInteger(expectedSeq) || expectedSeq < 0) {
      throw new RoomError('INVALID_REQUEST', 'expectedSeq must be a non-negative integer');
    }
    if (command === undefined) {
      throw new RoomError('INVALID_COMMAND', 'command is required');
    }
    let fingerprint;
    try {
      fingerprint = canonicalize(command);
    } catch (error) {
      throw new RoomError('INVALID_COMMAND', 'command must be JSON-serializable');
    }

    const previous = seat.requests.get(requestId);
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new RoomError('REQUEST_CONFLICT', 'requestId was already used with a different command');
      }
      return {
        seq: previous.seq,
        duplicate: true,
        view: this._view(room, seatIndex),
      };
    }

    if (!isFull(room)) {
      throw new RoomError('NOT_FULL', 'all seats must be filled before acting');
    }
    if (expectedSeq !== room.seq) {
      throw new RoomError('STALE_SEQ', `expected seq ${expectedSeq}, current seq ${room.seq}`);
    }

    const nextState = this._apply(room.state, seatIndex, command);
    if (nextState === undefined) {
      throw new RoomError('INVALID_STATE', 'apply must return the next state');
    }
    room.state = nextState;
    room.seq += 1;
    seat.requests.set(requestId, { fingerprint, seq: room.seq });
    return {
      seq: room.seq,
      duplicate: false,
      view: this._view(room, seatIndex),
    };
  }

  snapshot(roomCode, seatIndex, connectionId) {
    const room = this._room(roomCode);
    const seat = occupiedSeat(room, seatIndex);
    requireConnection(seat, connectionId);
    return {
      roomCode,
      seq: room.seq,
      seats: room.seats.map((entry) => ({
        occupied: Boolean(entry.token),
        connected: entry.connected,
      })),
      view: this._view(room, seatIndex),
    };
  }
}

module.exports = { RoomStore, RoomError };
