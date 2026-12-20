'use strict';

const net = require('node:net');

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

function stripBrackets(host) {
  if (typeof host !== 'string') return '';
  const trimmed = host.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).toLowerCase();
  }
  return trimmed.toLowerCase();
}

function isLoopbackHost(host) {
  if (typeof host !== 'string') return false;
  return LOOPBACK_HOSTNAMES.has(stripBrackets(host));
}

function parseHostHeader(value) {
  if (typeof value !== 'string' || value.length === 0 || value !== value.trim()) return null;
  if (/[\s/@\\?#]/.test(value)) return null;

  let hostPart;
  let port = null;
  if (value.startsWith('[')) {
    const match = /^\[([^\]]+)\](?::([0-9]{1,5}))?$/.exec(value);
    if (!match) return null;
    hostPart = match[1];
    if (net.isIP(hostPart) !== 6) return null;
    if (match[2] !== undefined) {
      const parsedPort = Number(match[2]);
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return null;
      port = String(parsedPort);
    }
  } else {
    const firstColon = value.indexOf(':');
    const lastColon = value.lastIndexOf(':');
    if (firstColon !== lastColon) return null;
    if (lastColon !== -1) {
      hostPart = value.slice(0, lastColon);
      const portText = value.slice(lastColon + 1);
      if (!/^[0-9]{1,5}$/.test(portText)) return null;
      const parsedPort = Number(portText);
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return null;
      port = String(parsedPort);
    } else {
      hostPart = value;
    }
    if (!hostPart || !/^[a-z0-9.-]+$/i.test(hostPart)) return null;
    if (hostPart.startsWith('.') || hostPart.endsWith('.') || hostPart.includes('..')) return null;
  }

  const hostname = hostPart.toLowerCase();
  const authority = port === null
    ? hostname
    : (hostname.includes(':') ? `[${hostname}]:${port}` : `${hostname}:${port}`);
  return { hostname, port, authority };
}

function normalizeOrigin(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (/\s/.test(value) || value.endsWith('/') || value.includes('?') || value.includes('#')) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  return parsed.origin;
}

function normalizePagesOrigin(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (/\s/.test(value) || value.endsWith('/') || value.includes('?') || value.includes('#')) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
  if (parsed.port) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.github\.io$/.test(parsed.hostname)) return null;
  return parsed.origin;
}

function isLoopbackOrigin(origin) {
  if (origin === undefined) return true;
  if (typeof origin !== 'string' || origin.length === 0) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (error) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return isLoopbackHost(parsed.hostname);
}

function buildOriginAllowlist(origins) {
  if (origins === undefined) return undefined;
  if (!Array.isArray(origins)) throw new TypeError('allowedOrigins must be an array');
  const set = new Set();
  for (const origin of origins) {
    const normalized = normalizeOrigin(origin);
    if (!normalized) throw new TypeError(`invalid allowed origin: ${String(origin)}`);
    set.add(normalized);
  }
  return set;
}

function buildHostAllowlist(hosts) {
  if (hosts === undefined) return undefined;
  if (!Array.isArray(hosts)) throw new TypeError('allowedHosts must be an array');
  const set = new Set();
  for (const host of hosts) {
    const parsed = parseHostHeader(host);
    if (!parsed) throw new TypeError(`invalid allowed host: ${String(host)}`);
    set.add(parsed.authority);
  }
  return set;
}

function isLoopbackRequest(hostHeader, origin) {
  const host = parseHostHeader(hostHeader);
  if (!host || !isLoopbackHost(host.hostname)) return false;
  return isLoopbackOrigin(origin);
}

function buildCrossOriginPolicy(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('crossOriginPolicy must be an object with origin and hosts');
  }
  const origin = normalizePagesOrigin(raw.origin);
  if (!origin) throw new TypeError(`invalid cross-origin origin: ${String(raw.origin)}`);
  if (!Array.isArray(raw.hosts) || raw.hosts.length === 0) {
    throw new TypeError('cross-origin hosts must be a non-empty array');
  }
  const hosts = new Set();
  for (const host of raw.hosts) {
    const parsed = parseHostHeader(host);
    if (!parsed) throw new TypeError(`invalid cross-origin host: ${String(host)}`);
    hosts.add(parsed.authority);
  }
  return { origin, hosts };
}

function isCrossOriginAllowed(hostHeader, origin, policy) {
  if (!policy) return false;
  const host = parseHostHeader(hostHeader);
  if (!host || !policy.hosts.has(host.authority)) return false;
  if (typeof origin !== 'string' || origin.length === 0 || origin !== origin.trim()) return false;
  if (origin.endsWith('/') || origin.includes('?') || origin.includes('#')) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (error) {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) return false;
  return parsed.origin === policy.origin;
}

function isHostAllowed(hostHeader, allowlist) {
  const parsed = parseHostHeader(hostHeader);
  if (!parsed) return false;
  if (allowlist === undefined) return isLoopbackHost(parsed.hostname);
  return allowlist.has(parsed.authority);
}

function isOriginAllowed(origin, allowlist) {
  if (allowlist === undefined) return isLoopbackOrigin(origin);
  if (typeof origin !== 'string' || origin.length === 0) return false;
  const normalized = normalizeOrigin(origin);
  return normalized !== null && allowlist.has(normalized);
}

function isSameOriginHeader(hostHeader, origin) {
  const host = parseHostHeader(hostHeader);
  if (!host) return false;
  if (typeof origin !== 'string' || origin.length === 0) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (error) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (stripBrackets(parsed.hostname) !== host.hostname) return false;
  const defaultPort = parsed.protocol === 'https:' ? 443 : 80;
  const originPort = parsed.port ? Number(parsed.port) : defaultPort;
  const hostPort = host.port ? Number(host.port) : defaultPort;
  return originPort === hostPort;
}

function isPrivateIpv4(host) {
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function isPrivateIpv6(host) {
  if (net.isIP(host) !== 6) return false;
  const firstHextet = host.toLowerCase().split(':')[0];
  if (!/^[0-9a-f]{1,4}$/.test(firstHextet)) return false;
  const value = parseInt(firstHextet, 16);
  if ((value & 0xfe00) === 0xfc00) return true;
  if ((value & 0xffc0) === 0xfe80) return true;
  return false;
}

function isPrivateAddress(host) {
  if (typeof host !== 'string') return false;
  const bare = stripBrackets(host);
  if (!bare) return false;
  return isPrivateIpv4(bare) || isPrivateIpv6(bare);
}

function normalizeLanHost(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value) return null;
  const bare = stripBrackets(trimmed);
  if (!isPrivateAddress(bare)) return null;
  return bare;
}

function normalizeTailscaleHost(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value || trimmed.length > 253) return null;
  if (!/^[a-zA-Z0-9.-]+$/.test(trimmed)) return null;
  const host = trimmed.toLowerCase();
  const labels = host.split('.');
  if (labels.length < 4) return null;
  if (labels[labels.length - 2] !== 'ts' || labels[labels.length - 1] !== 'net') return null;
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
  }
  return host;
}

function hostForUrl(host) {
  const bare = stripBrackets(host);
  return bare.includes(':') ? `[${bare}]` : bare;
}

module.exports = {
  isLoopbackHost,
  parseHostHeader,
  normalizeOrigin,
  normalizePagesOrigin,
  isLoopbackOrigin,
  buildOriginAllowlist,
  buildHostAllowlist,
  buildCrossOriginPolicy,
  isCrossOriginAllowed,
  isLoopbackRequest,
  isHostAllowed,
  isOriginAllowed,
  isSameOriginHeader,
  isPrivateAddress,
  normalizeLanHost,
  normalizeTailscaleHost,
  hostForUrl,
};
