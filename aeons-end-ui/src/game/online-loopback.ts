const LEGACY_ONLINE_URL = 'ws://127.0.0.1:5197'
const LEGACY_ONLINE_URL_PATTERN = /^ws:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/

export function resolveLegacyOnlineUrl(): string | null {
  try {
    if (typeof window !== 'undefined') {
      const override = new URLSearchParams(window.location.search).get('onlineWs')
      if (override && LEGACY_ONLINE_URL_PATTERN.test(override)) return override
    }
  } catch {
    // Fall back to the default loopback server.
  }
  return LEGACY_ONLINE_URL
}
