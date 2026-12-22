import { SAVE_KEY, readGameSaves, writeGameSaves, type StoredSave } from './game-persistence'

const EXPORT_FORMAT = 'aeons-end-saves-export'
const EXPORT_VERSION = 1

export type SaveImportReason = 'invalid' | 'empty' | 'write' | 'hidden'

export interface SaveImportResult {
  ok: boolean
  imported: number
  reason?: SaveImportReason
}

export interface SaveExportPayload {
  format: typeof EXPORT_FORMAT
  version: number
  exportedAt: string
  saves: StoredSave[]
}

export function buildSaveExport(storage: Storage = window.localStorage): { content: string; count: number } {
  const { saves } = readGameSaves(storage)
  const payload: SaveExportPayload = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    saves,
  }
  return { content: JSON.stringify(payload, null, 2), count: saves.length }
}

export function downloadSaveExport(content: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

function extractEntries(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  if (record.format !== EXPORT_FORMAT || !Array.isArray(record.saves)) return null
  return record.saves
}

export function importSaveExport(text: string, storage: Storage = window.localStorage): SaveImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, imported: 0, reason: 'invalid' }
  }
  const entries = extractEntries(parsed)
  if (!entries) return { ok: false, imported: 0, reason: 'invalid' }
  if (entries.length === 0) return { ok: false, imported: 0, reason: 'empty' }

  const probe: Pick<Storage, 'getItem'> = {
    getItem: key => (key === SAVE_KEY ? JSON.stringify(entries) : null),
  }
  const importedRead = readGameSaves(probe)
  if (importedRead.hiddenEntries.length > 0) return { ok: false, imported: 0, reason: 'hidden' }
  if (importedRead.saves.length === 0) return { ok: false, imported: 0, reason: 'invalid' }

  const currentRead = readGameSaves(storage)
  const merged = new Map<string, StoredSave>()
  for (const save of currentRead.saves) merged.set(save.id, save)
  for (const save of importedRead.saves) merged.set(save.id, save)
  const ordered = [...merged.values()].sort((left, right) => right.updatedAt - left.updatedAt)
  const written = writeGameSaves(storage, ordered, currentRead.retainedEntries)
  if (!written.ok) return { ok: false, imported: 0, reason: 'write' }
  return { ok: true, imported: importedRead.saves.length }
}
