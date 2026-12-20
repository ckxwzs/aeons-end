export interface TrustedOnlineTarget {
  host: string
  httpsOrigin: string
  wsUrl: string
  roomCode: string
}

export type TrustedTargetError =
  | 'invalid_url'
  | 'scheme'
  | 'userinfo'
  | 'port'
  | 'path'
  | 'query'
  | 'host'
  | 'room'

export type TrustedTargetResult =
  | { ok: true; target: TrustedOnlineTarget }
  | { ok: false; error: TrustedTargetError }

const ROOM_CODE_PATTERN = /^[A-Z2-9]{6}$/

function isTailnetHost(host: string): boolean {
  if (!host || host.length > 253) return false
  if (!/^[a-z0-9.-]+$/.test(host)) return false
  const labels = host.split('.')
  if (labels.length < 4) return false
  if (labels[labels.length - 2] !== 'ts' || labels[labels.length - 1] !== 'net') return false
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
}

function isPrivateIpv4(host: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false
  const octets = host.split('.').map(Number)
  if (octets.some(octet => octet < 0 || octet > 255)) return false
  const [a, b] = octets
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  return false
}

function isPrivateIpv6(host: string): boolean {
  if (!host.includes(':')) return false
  if (host.includes('.')) return false
  const first = host.split(':')[0] ?? ''
  if (!/^[0-9a-f]{1,4}$/.test(first)) return false
  const value = Number.parseInt(first, 16)
  if ((value & 0xfe00) === 0xfc00) return true
  if ((value & 0xffc0) === 0xfe80) return true
  return false
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

function isAllowedHost(host: string): boolean {
  if (!host) return false
  if (isTailnetHost(host)) return true
  const bare = stripBrackets(host)
  return isPrivateIpv4(bare) || isPrivateIpv6(bare)
}

export function parseTrustedOnlineTarget(raw: string): TrustedTargetResult {
  const input = raw.trim()
  if (!input || /[\u0000-\u001f\u007f]/.test(input)) return { ok: false, error: 'invalid_url' }
  let parsed: URL
  try {
    parsed = new URL(input)
  } catch {
    return { ok: false, error: 'invalid_url' }
  }
  if (parsed.protocol !== 'https:') return { ok: false, error: 'scheme' }
  if (parsed.username || parsed.password || /^https:\/\/[^/?#]*@/i.test(input)) {
    return { ok: false, error: 'userinfo' }
  }
  if (parsed.port !== '') return { ok: false, error: 'port' }
  if (parsed.pathname !== '/') return { ok: false, error: 'path' }
  if (parsed.hash) return { ok: false, error: 'query' }

  const keys = [...parsed.searchParams.keys()]
  if (keys.some(key => key !== 'room') || new Set(keys).size !== keys.length) {
    return { ok: false, error: 'query' }
  }
  let roomCode = ''
  if (parsed.searchParams.has('room')) {
    const candidate = (parsed.searchParams.get('room') ?? '').trim().toUpperCase()
    if (!ROOM_CODE_PATTERN.test(candidate)) return { ok: false, error: 'room' }
    roomCode = candidate
  }

  const host = parsed.hostname.toLowerCase()
  if (!isAllowedHost(host)) return { ok: false, error: 'host' }

  const httpsOrigin = parsed.origin
  const socket = new URL('/ws', httpsOrigin)
  socket.protocol = 'wss:'
  return {
    ok: true,
    target: {
      host: stripBrackets(host),
      httpsOrigin,
      wsUrl: socket.toString(),
      roomCode,
    },
  }
}
