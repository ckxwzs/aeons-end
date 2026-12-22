import { chromium, expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  createServerRoom,
  ensureUiBuilds,
  installLoopbackWsRouter,
  startLoopbackGameServer,
  startLoopbackStaticGateway,
} from '../../scripts/verify-static-online-harness.mjs'

const FAKE_HOST = 'node.tailnet.ts.net'
const OTHER_HOST = 'other.tailnet.ts.net'
const LEGACY_TOKEN = 'legacy-token-must-not-leak'

test.describe.configure({ mode: 'serial' })

let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
let gameServer: any = null
let pagesGateway: any = null
let sameOriginGateway: any = null
let builds: any = null

test.beforeAll(async () => {
  test.setTimeout(180_000)
  builds = ensureUiBuilds()
  gameServer = await startLoopbackGameServer('preview-15')
  pagesGateway = await startLoopbackStaticGateway({
    siteDir: builds.pagesDir,
    prefix: '/aeons-end/',
  })
  let sameOriginPort = 0
  sameOriginGateway = await startLoopbackStaticGateway({
    siteDir: builds.distDir,
    prefix: '/',
    proxyWsPath: '/ws',
    gamePort: gameServer.port,
    runtimeConfig: () => ({
      onlineMode: 'same-origin',
      wsPath: '/ws',
      publicOrigin: `http://127.0.0.1:${sameOriginPort}`,
    }),
  })
  sameOriginPort = sameOriginGateway.port
  const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
    || join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')
  const launchOptions: Record<string, unknown> = {
    headless: true,
  }
  if (executablePath && existsSync(executablePath)) launchOptions.executablePath = executablePath
  browser = await chromium.launch(launchOptions)
})

test.afterAll(async () => {
  if (browser) await browser.close()
  if (sameOriginGateway) await sameOriginGateway.close()
  if (pagesGateway) await pagesGateway.close()
  if (gameServer) await gameServer.close()
})

test('production Pages subpath stays offline until manual confirmation, rejects bad targets, isolates scoped seats, and keeps legacy same-origin online working', async () => {
  test.setTimeout(180_000)
  expect(browser).not.toBeNull()

  const roomA = await createServerRoom(gameServer.port, {
    mages: ['lash', 'mist'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  })
  const roomB = await createServerRoom(gameServer.port, {
    mages: ['lash', 'mist'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  })
  try {
    const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
    const wsRouter = await installLoopbackWsRouter(context, gameServer.port)
    const page = await context.newPage()
    const requests: string[] = []
    const websockets = wsRouter.connections
    const pageErrors: string[] = []
    page.on('request', request => requests.push(request.url()))
    page.on('pageerror', error => pageErrors.push(error.message))
    const pageOrigin = pagesGateway.origin
    const pagesBase = `${pageOrigin}/aeons-end/`

    await page.goto(`${pagesBase}?main-menu=1&lang=zh&room=ABC234&onlineWs=${encodeURIComponent('wss://node.tailnet.ts.net/ws')}`, { waitUntil: 'networkidle' })
    await page.locator('.main-menu').waitFor()
    expect(requests.some(url => url.startsWith(`${pagesBase}assets/index-`))).toBe(true)
    expect(requests.some(url => /\/aeons-end\/assets\/(OnlineRoom|OnlineBoard)-/.test(url))).toBe(false)
    expect(requests.some(url => !url.startsWith(pageOrigin) && !url.startsWith('data:') && !url.startsWith('blob:'))).toBe(false)
    expect(websockets.length).toBe(0)
    await page.evaluate(token => {
      sessionStorage.setItem('aeons-end-online-seat', JSON.stringify({ roomCode: 'ZZZZZZ', token, seatIndex: 0 }))
    }, LEGACY_TOKEN)

    await page.locator('[data-online-open]').click()
    await page.locator('dialog.online-room[open]').waitFor()
    await page.locator('[data-online-host-input]').waitFor()
    await expect.poll(() => requests.some(url => /\/aeons-end\/assets\/OnlineRoom-/.test(url))).toBe(true)
    expect(requests.some(url => /\/aeons-end\/assets\/OnlineBoard-/.test(url))).toBe(false)
    expect(websockets.length).toBe(0)

    const hostInput = page.locator('[data-online-host-input]')
    const inspect = page.locator('[data-online-host-inspect]')
    const hostError = page.locator('[data-online-host-error]')
    const invalidTargets: Array<[string, string]> = [
      ['http://node.tailnet.ts.net/?room=ABC234', 'HTTPS'],
      ['https://user@node.tailnet.ts.net/?room=ABC234', '用户名'],
      ['https://node.tailnet.ts.net:8443/?room=ABC234', '端口'],
      ['https://example.com/?room=ABC234', 'ts.net'],
      ['https://127.0.0.1/?room=ABC234', 'ts.net'],
      ['https://localhost/?room=ABC234', 'ts.net'],
      ['https://node.tailnet.ts.net/path?room=ABC234', '根路径'],
      ['https://node.tailnet.ts.net/?room=ABC234&extra=1', '房间码参数'],
      ['https://node.tailnet.ts.net/?room=bad', '房间码'],
    ]
    for (const [target, expectedText] of invalidTargets) {
      await hostInput.fill(target)
      await inspect.click()
      await expect(hostError).toBeVisible()
      await expect(hostError).toContainText(expectedText)
      await expect(page.locator('[data-online-host-target]')).toHaveCount(0)
      expect(websockets.length).toBe(0)
    }

    await hostInput.fill('https://192.168.1.20/?room=ABC234')
    await inspect.click()
    await page.locator('[data-online-host-target]').waitFor()
    await expect(page.locator('[data-online-target-host]')).toHaveText('192.168.1.20')
    await expect(page.locator('[data-online-target-socket]')).toHaveText('wss://192.168.1.20/ws')
    expect(websockets.length).toBe(0)
    await page.locator('[data-online-host-cancel]').click()
    await expect(page.locator('[data-online-host-target]')).toHaveCount(0)

    await hostInput.fill(`https://${FAKE_HOST}/?room=${roomA.roomCode}`)
    await inspect.click()
    await page.locator('[data-online-host-target]').waitFor()
    await expect(page.locator('[data-online-target-host]')).toHaveText(FAKE_HOST)
    await expect(page.locator('[data-online-target-room]')).toHaveText(roomA.roomCode)
    await expect(page.locator('[data-online-target-socket]')).toHaveText(`wss://${FAKE_HOST}/ws`)
    expect(websockets.length).toBe(0)
    expect(websockets.some(socket => socket.url.includes('/ws'))).toBe(false)

    await page.locator('[data-online-host-confirm]').click()
    await expect.poll(() => websockets.length).toBe(1)
    expect(websockets[0].url).toBe(`wss://${FAKE_HOST}/ws`)
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(page.locator('[data-online-room-code]')).toHaveText(roomA.roomCode)
    await expect(page.locator('[data-online-board]')).toBeVisible()
    await expect.poll(() => requests.some(url => /\/aeons-end\/assets\/OnlineBoard-/.test(url))).toBe(true)
    expect(websockets[0].sent.join('\n')).not.toContain(LEGACY_TOKEN)

    const nodeKey = `aeons-end-online-seat:v2:https://${FAKE_HOST}`
    const otherKey = `aeons-end-online-seat:v2:https://${OTHER_HOST}`
    const nodeCredential = await page.evaluate(key => sessionStorage.getItem(key), nodeKey)
    expect(nodeCredential).toBeTruthy()
    const nodeCred = JSON.parse(nodeCredential ?? '{}')
    expect(nodeCred.roomCode).toBe(roomA.roomCode)
    expect(nodeCred.token.length).toBeGreaterThanOrEqual(40)
    expect(nodeCred.token).not.toBe(LEGACY_TOKEN)
    expect(await page.evaluate(key => sessionStorage.getItem(key), otherKey)).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('aeons-end-online-seat'))).toContain(LEGACY_TOKEN)
    const inviteUrl = (await page.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    expect(inviteUrl).toBe(`https://${FAKE_HOST}/?room=${roomA.roomCode}`)
    expect(inviteUrl).not.toContain(nodeCred.token)
    expect(page.url()).not.toContain(nodeCred.token)
    expect(await page.locator('body').innerHTML()).not.toContain(nodeCred.token)

    wsRouter.dropAll()
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(page.locator('[data-online-room-code]')).toHaveText(roomA.roomCode)
    await expect.poll(() => websockets.length).toBeGreaterThanOrEqual(2)
    expect(websockets[websockets.length - 1].url).toBe(`wss://${FAKE_HOST}/ws`)
    const lastJoined = websockets[websockets.length - 1].received
      .map(payload => {
        try { return JSON.parse(payload) } catch { return null }
      })
      .find(message => message?.type === 'joined')
    expect(lastJoined?.roomCode).toBe(roomA.roomCode)
    expect(lastJoined?.seatIndex).toBe(1)
    const nodeCredentialAfterReconnect = JSON.parse(await page.evaluate(key => sessionStorage.getItem(key) ?? '{}', nodeKey))
    expect(nodeCredentialAfterReconnect.token).toBe(nodeCred.token)
    expect(websockets[websockets.length - 1].sent.join('\n')).not.toContain(LEGACY_TOKEN)

    await page.locator('dialog.online-room .online-room__close').click()
    await page.waitForFunction(() => !document.querySelector('dialog.online-room')?.hasAttribute('open'))
    const socketsBeforeSwitch = websockets.length
    await page.locator('[data-online-open]').click()
    await page.locator('dialog.online-room[open]').waitFor()
    await page.locator('[data-online-host-input]').waitFor()
    expect(websockets.length).toBe(socketsBeforeSwitch)

    await hostInput.fill(`https://${OTHER_HOST}/`)
    await inspect.click()
    await page.locator('[data-online-host-target]').waitFor()
    await page.locator('[data-online-host-confirm]').click()
    await expect(page.locator('[data-online-confirmed-target]')).toContainText(OTHER_HOST)
    await expect(page.locator('[data-online-resume]')).toBeDisabled()
    expect(websockets.length).toBe(socketsBeforeSwitch)
    expect(await page.evaluate(key => sessionStorage.getItem(key), otherKey)).toBeNull()
    expect(await page.evaluate(key => sessionStorage.getItem(key), nodeKey)).toBeTruthy()

    await hostInput.fill(`https://${OTHER_HOST}/?room=${roomB.roomCode}`)
    await inspect.click()
    await page.locator('[data-online-host-target]').waitFor()
    await page.locator('[data-online-host-confirm]').click()
    await expect.poll(() => websockets.length).toBe(socketsBeforeSwitch + 1)
    expect(websockets[websockets.length - 1].url).toBe(`wss://${OTHER_HOST}/ws`)
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(page.locator('[data-online-room-code]')).toHaveText(roomB.roomCode)
    const otherCred = JSON.parse(await page.evaluate(key => sessionStorage.getItem(key) ?? '{}', otherKey))
    expect(otherCred.roomCode).toBe(roomB.roomCode)
    expect(otherCred.token).not.toBe(nodeCred.token)
    expect(websockets[websockets.length - 1].sent.join('\n')).not.toContain(nodeCred.token)
    expect(websockets[websockets.length - 1].sent.join('\n')).not.toContain(LEGACY_TOKEN)
    expect(JSON.parse(await page.evaluate(key => sessionStorage.getItem(key) ?? '{}', nodeKey)).token).toBe(nodeCred.token)

    await page.locator('dialog.online-room .online-room__close').click()
    await page.waitForFunction(() => !document.querySelector('dialog.online-room')?.hasAttribute('open'))
    const socketsBeforeReturn = websockets.length
    await page.locator('[data-online-open]').click()
    await page.locator('dialog.online-room[open]').waitFor()
    await page.locator('[data-online-host-input]').waitFor()
    await hostInput.fill(`https://${FAKE_HOST}/`)
    await inspect.click()
    await page.locator('[data-online-host-target]').waitFor()
    await page.locator('[data-online-host-confirm]').click()
    await expect(page.locator('[data-online-resume]')).toBeEnabled()
    await page.locator('[data-online-resume]').click()
    await expect.poll(() => websockets.length).toBe(socketsBeforeReturn + 1)
    expect(websockets[websockets.length - 1].url).toBe(`wss://${FAKE_HOST}/ws`)
    await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(page.locator('[data-online-room-code]')).toHaveText(roomA.roomCode)
    expect(websockets[websockets.length - 1].sent.join('\n')).not.toContain(otherCred.token)
    expect(websockets[websockets.length - 1].sent.join('\n')).not.toContain(LEGACY_TOKEN)

    expect(pageErrors).toEqual([])
    expect(requests.every(url => url.startsWith(pageOrigin) || url.startsWith('data:') || url.startsWith('blob:'))).toBe(true)
    await context.close()
  } finally {
    await roomA.close()
    await roomB.close()
  }

  const legacyContext = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const legacyPage = await legacyContext.newPage()
  const legacySockets: Array<{ url: string; sent: string[] }> = []
  const legacyErrors: string[] = []
  legacyPage.on('websocket', socket => {
    const record = { url: socket.url(), sent: [] as string[] }
    legacySockets.push(record)
    socket.on('framesent', event => record.sent.push(String(event.payload)))
  })
  legacyPage.on('pageerror', error => legacyErrors.push(error.message))
  try {
    await legacyPage.goto(`${sameOriginGateway.origin}/?main-menu=1&lang=zh`, { waitUntil: 'networkidle' })
    await legacyPage.locator('.main-menu').waitFor()
    await legacyPage.locator('[data-online-open]').click()
    await legacyPage.locator('dialog.online-room[open]').waitFor()
    await expect(legacyPage.locator('[data-online-private-panel]')).toHaveCount(0)
    await legacyPage.locator('[data-online-create]').click()
    await expect(legacyPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(legacyPage.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await legacyPage.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    expect(legacySockets.length).toBe(1)
    expect(legacySockets[0].url).toBe(`ws://127.0.0.1:${sameOriginGateway.port}/ws`)
    const inviteUrl = (await legacyPage.locator('[data-online-invite-url]').textContent())?.trim() ?? ''
    expect(new URL(inviteUrl).origin).toBe(sameOriginGateway.origin)
    expect(new URL(inviteUrl).searchParams.get('room')).toBe(roomCode)

    const scopedKey = `aeons-end-online-seat:v2:${legacySockets[0].url}`
    const scopedCredential = await legacyPage.evaluate(key => sessionStorage.getItem(key), scopedKey)
    expect(scopedCredential).toBeTruthy()
    await legacyPage.evaluate(({ key, credential }) => {
      sessionStorage.setItem('aeons-end-online-seat', credential)
      sessionStorage.removeItem(key)
    }, { key: scopedKey, credential: scopedCredential })

    await legacyPage.reload({ waitUntil: 'networkidle' })
    await legacyPage.locator('.main-menu').waitFor()
    await legacyPage.locator('[data-online-open]').click()
    await legacyPage.locator('dialog.online-room[open]').waitFor()
    await expect(legacyPage.locator('[data-online-resume]')).toBeEnabled()
    await legacyPage.locator('[data-online-resume]').click()
    await expect(legacyPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected', { timeout: 15_000 })
    await expect(legacyPage.locator('[data-online-room-code]')).toHaveText(roomCode)
    expect(await legacyPage.evaluate(key => sessionStorage.getItem(key), scopedKey)).toBeTruthy()
    expect(await legacyPage.evaluate(() => sessionStorage.getItem('aeons-end-online-seat'))).toBeNull()
    expect(legacyErrors).toEqual([])
  } finally {
    await legacyContext.close()
  }
})
