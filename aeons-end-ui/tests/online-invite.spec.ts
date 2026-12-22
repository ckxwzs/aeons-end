import { expect, test } from '@playwright/test'
import net from 'node:net'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => unknown
  apply: (...args: unknown[]) => unknown
  project: (...args: unknown[]) => unknown
}
const { startServer } = require(path.resolve(testDir, '../../aeons-end-server/server.cjs')) as {
  startServer: (options: Record<string, unknown>) => Promise<{
    port: number
    url: string
    version: string
    close: () => Promise<void>
  }>
}

let handle: { port: number; url: string; version: string; close: () => Promise<void> } | null = null

test.beforeAll(async () => {
  handle = await startServer({
    port: 0,
    ...match,
    createMatch: (config: unknown) => match.createMatch(config, 111),
  })
})

test.afterAll(async () => {
  if (handle) {
    await handle.close()
    handle = null
  }
})

interface ProxyHandle {
  port: number
  setRefuse: (value: boolean) => void
  dropAll: () => void
  close: () => Promise<void>
}

async function createTcpProxy(targetPort: number): Promise<ProxyHandle> {
  const sockets = new Set<net.Socket>()
  let refuse = false
  const server = net.createServer((client) => {
    if (refuse) {
      client.destroy()
      return
    }
    const upstream = net.connect({ host: '127.0.0.1', port: targetPort })
    sockets.add(client)
    sockets.add(upstream)
    client.on('error', () => {})
    upstream.on('error', () => {})
    client.pipe(upstream)
    upstream.pipe(client)
    const cleanup = () => {
      sockets.delete(client)
      sockets.delete(upstream)
      client.destroy()
      upstream.destroy()
    }
    client.on('close', cleanup)
    upstream.on('close', cleanup)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : 0
  return {
    port,
    setRefuse(value: boolean) {
      refuse = value
    },
    dropAll() {
      for (const socket of [...sockets]) {
        try {
          socket.destroy()
        } catch {
          // Already closed.
        }
      }
      sockets.clear()
    },
    close: () => new Promise<void>((resolve) => {
      for (const socket of [...sockets]) {
        try {
          socket.destroy()
        } catch {
          // Already closed.
        }
      }
      sockets.clear()
      server.close(() => resolve())
    }),
  }
}

test('invite link copies only the room code, auto-fills the join code, and shows the client version', async ({ browser }) => {
  test.setTimeout(60_000)
  expect(handle).not.toBeNull()
  const onlineQuery = `&onlineWs=${encodeURIComponent(handle!.url)}`
  const creatorContext = await browser.newContext()
  const joinContext = await browser.newContext()
  await creatorContext.grantPermissions(['clipboard-read', 'clipboard-write'])
  const creator = await creatorContext.newPage()
  const joiner = await joinContext.newPage()
  try {
    await creator.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
    await creator.locator('[data-online-open]').click()
    await expect(creator.getByRole('dialog', { name: '联机游戏' })).toBeVisible()
    await expect(creator.locator('[data-online-version]')).toHaveAttribute('data-online-version', 'preview-15')
    await expect(creator.locator('[data-online-version]')).toHaveAttribute('data-online-version-source', 'build')
    await expect(creator.locator('[data-online-version-label]')).toContainText('Preview 15')
    await creator.locator('[data-online-create]').click()
    await expect(creator.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await creator.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    expect(roomCode).toMatch(/^[A-Z2-9]{6}$/)
    await expect(creator.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')

    const credentialRaw = await creator.evaluate(() => {
      const key = Object.keys(sessionStorage).find(entry => entry.startsWith('aeons-end-online-seat:v2:'))
      return key ? sessionStorage.getItem(key) : null
    })
    const token = (JSON.parse(credentialRaw ?? '{}') as { token?: string }).token ?? ''
    expect(token.length).toBeGreaterThanOrEqual(40)

    const inviteUrl = (await creator.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    const parsedInvite = new URL(inviteUrl)
    expect(parsedInvite.origin).toBe(new URL(creator.url()).origin)
    expect([...parsedInvite.searchParams.keys()]).toEqual(['room'])
    expect(parsedInvite.searchParams.get('room')).toBe(roomCode)
    expect(inviteUrl).not.toContain(token)
    expect(inviteUrl).not.toContain('token')
    expect(inviteUrl).not.toContain('onlineWs')

    await creator.locator('[data-online-copy-invite]').click()
    await expect(creator.locator('[data-online-copy-invite]')).toHaveText('已复制邀请链接')
    const clipboardText = await creator.evaluate(() => navigator.clipboard.readText())
    expect(clipboardText).toBe(inviteUrl)

    await joiner.goto(`/?main-menu=1&lang=zh${onlineQuery}&room=${roomCode}`)
    await joiner.locator('[data-online-open]').click()
    await expect(joiner.locator('[data-online-code]')).toHaveValue(roomCode)
    await joiner.locator('[data-online-join]').click()
    await expect(joiner.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(joiner.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(joiner.locator('[data-online-board]')).toBeVisible()
  } finally {
    await creatorContext.close()
    await joinContext.close()
  }
})

test('trusted runtime public origin controls invites and runtime cannot spoof the build version', async ({ browser }) => {
  test.setTimeout(60_000)
  expect(handle).not.toBeNull()
  const context = await browser.newContext()
  const page = await context.newPage()
  const onlineQuery = `&onlineWs=${encodeURIComponent(handle!.url)}`
  await page.addInitScript(() => {
    ;(window as unknown as { __AEONS_END_RUNTIME__?: unknown }).__AEONS_END_RUNTIME__ = {
      publicOrigin: 'http://192.168.50.10:5372',
      gameVersion: 'preview-spoofed',
    }
  })
  try {
    await page.goto(`/?main-menu=1&lang=zh${onlineQuery}&publicOrigin=${encodeURIComponent('http://evil.example')}`)
    await page.locator('[data-online-open]').click()
    await expect(page.locator('[data-online-version]')).toHaveAttribute('data-online-version', 'preview-15')
    await expect(page.locator('[data-online-version]')).toHaveAttribute('data-online-version-source', 'build')
    await page.locator('[data-online-create]').click()
    await expect(page.locator('[data-online-room-code]')).toBeVisible()
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    const inviteUrl = (await page.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    const parsed = new URL(inviteUrl)
    expect(parsed.origin).toBe('http://192.168.50.10:5372')
    expect([...parsed.searchParams.keys()]).toEqual(['room'])
  } finally {
    await context.close()
  }
})

test('invite copy falls back without clipboard API and selects text when legacy copy fails', async ({ browser }) => {
  test.setTimeout(60_000)
  expect(handle).not.toBeNull()
  const onlineQuery = `&onlineWs=${encodeURIComponent(handle!.url)}`

  const legacyContext = await browser.newContext({ hasTouch: true, isMobile: true })
  const legacyPage = await legacyContext.newPage()
  await legacyPage.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    ;(window as unknown as { __legacyCopied?: string | null; __legacyTag?: string }).__legacyCopied = null
    document.execCommand = (command: string) => {
      if (command !== 'copy') return false
      const active = document.activeElement
      ;(window as unknown as { __legacyTag?: string }).__legacyTag = active ? active.tagName : 'none'
      ;(window as unknown as { __legacyCopied?: string | null }).__legacyCopied = active && 'value' in active
        ? String((active as HTMLTextAreaElement).value)
        : null
      return true
    }
  })
  try {
    await legacyPage.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
    await legacyPage.locator('[data-online-open]').click()
    await legacyPage.locator('[data-online-create]').click()
    await expect(legacyPage.locator('[data-online-room-code]')).toBeVisible()
    const inviteUrl = (await legacyPage.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    await legacyPage.locator('[data-online-copy-invite]').click()
    await expect(legacyPage.locator('[data-online-copy-invite]')).toHaveText('已复制邀请链接')
    const copied = await legacyPage.evaluate(() => ({
      value: (window as unknown as { __legacyCopied?: string | null }).__legacyCopied,
      tag: (window as unknown as { __legacyTag?: string }).__legacyTag,
    }))
    expect(copied).toEqual({ value: inviteUrl, tag: 'TEXTAREA' })
  } finally {
    await legacyContext.close()
  }

  const failedContext = await browser.newContext({ hasTouch: true, isMobile: true })
  const failedPage = await failedContext.newPage()
  await failedPage.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    document.execCommand = () => false
  })
  try {
    await failedPage.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
    await failedPage.locator('[data-online-open]').click()
    await failedPage.locator('[data-online-create]').click()
    await expect(failedPage.locator('[data-online-room-code]')).toBeVisible()
    const inviteUrl = (await failedPage.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    await failedPage.locator('[data-online-copy-invite]').click()
    await expect(failedPage.locator('[data-online-invite-copy-error]')).toBeVisible()
    const selected = await failedPage.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selected.trim()).toBe(inviteUrl)
  } finally {
    await failedContext.close()
  }
})

test('connection status recovers after a dropped connection and reconnects to the same seat', async ({ browser }) => {
  test.setTimeout(60_000)
  expect(handle).not.toBeNull()
  const proxy = await createTcpProxy(handle!.port)
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(`/?main-menu=1&lang=zh&onlineWs=${encodeURIComponent(`ws://127.0.0.1:${proxy.port}`)}`)
    await page.locator('[data-online-open]').click()
    await page.locator('[data-online-create]').click()
    await expect(page.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await page.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(page.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')

    proxy.setRefuse(true)
    proxy.dropAll()
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'reconnecting')
    await page.waitForTimeout(800)
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'reconnecting')

    proxy.setRefuse(false)
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 10_000 })
    await expect(page.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(page.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')
  } finally {
    await context.close()
    await proxy.close()
  }
})

test('client and server version mismatch is reported instead of connecting', async ({ page }) => {
  test.setTimeout(30_000)
  expect(handle).not.toBeNull()
  const mismatched = await startServer({
    port: 0,
    ...match,
    version: 'preview-other',
    createMatch: (config: unknown) => match.createMatch(config, 111),
  })
  try {
    await page.goto(`/?main-menu=1&lang=zh&onlineWs=${encodeURIComponent(mismatched.url)}`)
    await page.locator('[data-online-open]').click()
    await page.locator('[data-online-create]').click()
    await expect(page.locator('[data-online-error]')).toContainText('版本不一致')
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'closed')
    await expect(page.locator('[data-online-room-code]')).toHaveCount(0)
  } finally {
    await mismatched.close()
  }
})
