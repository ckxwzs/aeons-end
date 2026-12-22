import { ref } from 'vue'

export const GAME_VERSION = import.meta.env.VITE_GAME_VERSION || 'preview-15'

export function displayGameVersion(version: string): string {
  const match = /^preview-(\d+)$/i.exec(version)
  return match ? `Preview ${match[1]}` : version
}

export const IS_STATIC_BUILD = import.meta.env.MODE === 'static' || import.meta.env.MODE === 'pages'

export interface StaticReleaseInfo {
  version: string
  builtAt?: string
  notes?: string[]
  notesZh?: string[]
}

export type ReleaseCheckState = 'idle' | 'checking' | 'up-to-date' | 'available' | 'error'

const RELEASE_MANIFEST_PATH = `${import.meta.env.BASE_URL}version.json`
const RELEASE_CHECK_TIMEOUT_MS = 8000

export const latestRelease = ref<StaticReleaseInfo | null>(null)
export const releaseCheckState = ref<ReleaseCheckState>('idle')
export const lastCheckedAt = ref<number | null>(null)

let inFlight: Promise<void> | null = null

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  return items.length > 0 ? items : undefined
}

function parseReleaseInfo(value: unknown): StaticReleaseInfo | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.version !== 'string' || !record.version.trim()) return null
  return {
    version: record.version.trim(),
    builtAt: typeof record.builtAt === 'string' ? record.builtAt : undefined,
    notes: stringList(record.notes),
    notesZh: stringList(record.notesZh),
  }
}

async function fetchReleaseInfo(): Promise<StaticReleaseInfo> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), RELEASE_CHECK_TIMEOUT_MS)
  try {
    const response = await fetch(`${RELEASE_MANIFEST_PATH}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`Release manifest request failed: ${response.status}`)
    const parsed = parseReleaseInfo(await response.json())
    if (!parsed) throw new Error('Release manifest is invalid')
    return parsed
  } finally {
    window.clearTimeout(timer)
  }
}

export function checkForStaticRelease(): Promise<void> {
  if (inFlight) return inFlight
  if (!IS_STATIC_BUILD) {
    releaseCheckState.value = 'idle'
    return Promise.resolve()
  }
  releaseCheckState.value = 'checking'
  inFlight = fetchReleaseInfo()
    .then(info => {
      lastCheckedAt.value = Date.now()
      latestRelease.value = info
      releaseCheckState.value = info.version !== GAME_VERSION ? 'available' : 'up-to-date'
    })
    .catch(() => {
      lastCheckedAt.value = Date.now()
      releaseCheckState.value = 'error'
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

export function applyStaticReleaseUpdate(version: string): void {
  if (!IS_STATIC_BUILD) return
  const url = new URL(window.location.href)
  url.searchParams.set('v', version)
  window.location.replace(url.toString())
}
