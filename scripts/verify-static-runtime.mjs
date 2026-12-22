import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createServerRoom,
  installLoopbackWsRouter,
  startLoopbackGameServer,
} from './verify-static-online-harness.mjs'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDirectory, '..')
const require = createRequire(join(projectRoot, 'aeons-end-ui/package.json'))
const { chromium } = require('playwright')

const PORT = Number(process.env.STATIC_VERIFY_PORT || 5363)
const BASE_URL = `http://127.0.0.1:${PORT}`
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
  || join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')
const results = []
const failures = []

function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push({ name, detail })
}

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Retry until the preview process is listening.
    }
    await new Promise(resolveDelay => setTimeout(resolveDelay, 150))
  }
  throw new Error(`Static preview server did not start at ${url}`)
}

function isAllowedRequest(url) {
  if (url.startsWith('blob:') || url.startsWith('data:')) return true
  return url.startsWith(`${BASE_URL}/`) || url === BASE_URL
}

async function runScenario(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  })
  const page = await context.newPage()
  await page.addInitScript(() => { Math.random = () => 0 })
  const requests = []
  const websockets = []
  const pageErrors = []
  const consoleErrors = []
  page.on('request', request => requests.push({ url: request.url(), method: request.method(), resourceType: request.resourceType() }))
  page.on('websocket', socket => websockets.push(socket.url()))
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.goto(`${BASE_URL}/?main-menu=1&lang=zh`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.main-menu')
  record('静态版主菜单加载', await page.locator('.main-menu').isVisible(), `title=${await page.title()}`)

  const versionButton = page.locator('[data-static-version-open]')
  expect(await versionButton.isVisible(), 'version trigger missing')
  expect((await versionButton.textContent() ?? '').includes('Preview 15'), 'version text missing Preview 15')
  expect(await page.locator('[data-static-update-notice]').count() === 0, 'unexpected update notice on current version')
  record('版本信息显示 Preview 15', true)

  await versionButton.click()
  await page.waitForSelector('dialog[data-static-version-dialog][open]')
  expect((await page.locator('[data-static-current-version]').textContent() ?? '').trim() === 'Preview 15', 'current version label mismatch')
  expect(await page.locator('[data-static-current-version]').getAttribute('data-version-id') === 'preview-15', 'current version id mismatch')
  await page.locator('[data-static-check-update]').click()
  await page.waitForFunction(() => document.querySelector('[data-static-update-status]')?.textContent?.includes('最新'))
  record('版本面板检查更新（同源 version.json）', true)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[data-static-version-dialog]')?.hasAttribute('open'))

  const onlineChunksBefore = requests.filter(item => /\/assets\/OnlineRoom-/.test(item.url)).length
  expect(onlineChunksBefore === 0, 'online room chunk loaded eagerly')
  expect(websockets.length === 0, 'websocket opened before online entry')
  await page.locator('[data-online-open]').click()
  const onlineDialog = page.locator('dialog.online-room[open]')
  await onlineDialog.waitFor()
  const onlineNotice = page.locator('[data-online-static-notice]')
  await onlineNotice.waitFor()
  const onlineText = await onlineNotice.textContent() ?? ''
  expect(onlineText.includes('私网联机需房主邀请'), 'private network invitation notice missing')
  expect(websockets.length === 0, 'websocket opened when online dialog opened')
  record('静态联机入口说明需房主邀请且默认零连接', true)
  const hostInput = page.locator('[data-online-host-input]')
  await hostInput.waitFor()
  await hostInput.fill('http://host.tailnet.ts.net/?room=ABC234')
  await page.locator('[data-online-host-inspect]').click()
  await page.locator('[data-online-host-error]').waitFor()
  expect(websockets.length === 0, 'websocket opened for rejected target')
  await hostInput.fill('https://user@host.tailnet.ts.net/?room=ABC234')
  await page.locator('[data-online-host-inspect]').click()
  await page.locator('[data-online-host-error]').waitFor()
  await hostInput.fill('https://host.tailnet.ts.net:8443/?room=ABC234')
  await page.locator('[data-online-host-inspect]').click()
  await page.locator('[data-online-host-error]').waitFor()
  await hostInput.fill('https://example.com/?room=ABC234')
  await page.locator('[data-online-host-inspect]').click()
  await page.locator('[data-online-host-error]').waitFor()
  expect(websockets.length === 0, 'websocket opened for invalid target')
  await hostInput.fill('https://host.tailnet.ts.net/?room=ABC234')
  await page.locator('[data-online-host-inspect]').click()
  await page.locator('[data-online-host-target]').waitFor()
  expect((await page.locator('[data-online-target-host]').textContent() ?? '').trim() === 'host.tailnet.ts.net', 'target host not shown')
  expect((await page.locator('[data-online-target-room]').textContent() ?? '').trim() === 'ABC234', 'target room not shown')
  expect((await page.locator('[data-online-target-socket]').textContent() ?? '').trim() === 'wss://host.tailnet.ts.net/ws', 'target socket not shown')
  expect(websockets.length === 0, 'websocket opened before manual confirmation')
  record('静态私网目标展示且确认前零连接', true)
  await page.locator('dialog.online-room .online-room__close').click()
  await page.waitForFunction(() => !document.querySelector('dialog.online-room')?.hasAttribute('open'))

  await page.locator('[data-codex-open]').click()
  const codexDialog = page.locator('dialog[data-codex-dialog][open]')
  await codexDialog.waitFor()
  await codexDialog.locator('[data-codex-tab="cards"]').click()
  await codexDialog.locator('[data-codex-card="jade"]').click()
  const preview = page.locator('dialog[data-codex-preview][open]')
  await preview.waitFor()
  const previewImage = preview.locator('img')
  await page.waitForFunction(() => {
    const image = document.querySelector('dialog[data-codex-preview][open] img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  })
  const previewNaturalWidth = await previewImage.evaluate(image => image.naturalWidth)
  record('图鉴与大图预览加载', previewNaturalWidth > 0, `naturalWidth=${previewNaturalWidth}`)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[data-codex-dialog]')?.hasAttribute('open'))

  await page.getByRole('button', { name: '引导教学' }).click()
  await page.waitForSelector('.tutorial-coach')
  expect(await page.getByRole('heading', { name: '欢迎来到末日决战' }).isVisible(), 'tutorial heading missing')
  await page.getByRole('button', { name: '跳过教学', exact: true }).click()
  record('引导教学可启动', true)
  await page.keyboard.press('Escape')
  await page.locator('.exit-overlay').waitFor()
  await page.locator('.exit-overlay').getByRole('button', { name: '保存并返回主菜单', exact: true }).click()
  await page.locator('.main-menu').waitFor()
  expect(await page.evaluate(() => localStorage.getItem('aeons-end-saves-v3')) === null, 'tutorial wrote a save')

  await page.getByRole('button', { name: '开始新游戏' }).click()
  await page.getByRole('button', { name: '开始游戏', exact: true }).click()
  await page.locator('.app').waitFor()
  await page.locator('.turn-transition-shield').waitFor({ state: 'detached' }).catch(() => {})
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.click()
  const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
  await crystals.first().waitFor()
  const initialCrystals = await crystals.count()
  await crystals.first().click()
  await page.waitForFunction(() => document.querySelectorAll('.card-motion-shield').length === 0)
  await page.waitForFunction(() => {
    const saves = JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]')
    return Array.isArray(saves) && saves.length >= 1
  })
  const savedAfterPlay = await page.evaluate(() => JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]'))
  const activePlayer = savedAfterPlay[0].game.players.find(player => player.id === savedAfterPlay[0].game.currentTurn) ?? savedAfterPlay[0].game.players[0]
  const playedCrystals = activePlayer.playedThisTurn.filter(id => id === 'crystal').length
  expect(playedCrystals >= 1, 'crystal play not saved')
  record('静态版开局与自动保存', true, `saves=${savedAfterPlay.length} hand=${initialCrystals} played=${playedCrystals}`)

  await page.keyboard.press('Control+d')
  await page.waitForTimeout(150)
  expect(await page.locator('.debug-panel').count() === 0, 'debug panel accessible in static build')
  expect(await page.locator('[data-codex-open]').count() === 0, 'menu still rendered during match')
  record('静态版无调试面板入口（Ctrl+D）', true)

  const versionRequestsBefore = requests.filter(item => item.url.includes('/version.json')).length
  await page.route('**/version.json*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ version: 'preview-16', mode: 'static', builtAt: new Date().toISOString(), notesZh: ['静态更新演练'], notes: ['Static update drill'] }),
  }))
  await page.waitForTimeout(500)
  const urlDuringMatch = page.url()
  expect(!urlDuringMatch.includes('v=preview-16'), 'page reloaded during active match')
  expect(await page.locator('[data-static-update-notice]').count() === 0, 'update notice appeared during match')
  expect(requests.filter(item => item.url.includes('/version.json')).length === versionRequestsBefore, 'version checked during match')
  record('对局中不检查也不强刷', true)

  await page.locator('[data-exit-open]').click()
  const exit = page.locator('.exit-overlay')
  await exit.waitFor()
  await exit.getByRole('button', { name: '保存并返回主菜单', exact: true }).click()
  await page.locator('.main-menu').waitFor()
  const notice = page.locator('[data-static-update-notice]')
  await notice.waitFor()
  expect((await notice.textContent() ?? '').includes('Preview 16'), 'update notice does not mention Preview 16')
  record('回主菜单提示可用新版本', true)

  await notice.locator('[data-static-update-apply]').click()
  const confirm = page.locator('dialog[data-static-update-confirm][open]')
  await confirm.waitFor()
  expect((await confirm.textContent() ?? '').includes('Preview 16'), 'confirm dialog missing target version')
  await confirm.locator('[data-static-update-cancel]').click()
  await page.waitForFunction(() => !document.querySelector('dialog[data-static-update-confirm]')?.hasAttribute('open'))
  record('更新需用户确认（可取消）', true)

  await notice.locator('[data-static-update-apply]').click()
  await page.locator('dialog[data-static-update-confirm][open] [data-static-update-confirm-apply]').click()
  await page.waitForURL(url => url.searchParams.get('v') === 'preview-16', { timeout: 15000 })
  await page.locator('.main-menu').waitFor()
  record('确认更新后带版本参数重载', true, page.url())

  await page.locator('[data-static-version-open]').click()
  await page.waitForSelector('dialog[data-static-version-dialog][open]')
  expect((await page.locator('[data-static-current-version]').textContent() ?? '').trim() === 'Preview 15', 'current version changed unexpectedly')
  expect(await page.locator('[data-static-current-version]').getAttribute('data-version-id') === 'preview-15', 'current version id changed unexpectedly')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '读取存档' }).click()
  await page.locator('.main-menu__save-card').first().waitFor()
  const saveCardsAfterUpdate = await page.locator('.main-menu__save-card').count()
  expect(saveCardsAfterUpdate >= 1, 'save lost after update reload')
  record('更新重载后存档保留', true, `saves=${saveCardsAfterUpdate}`)

  const downloadPromise = page.waitForEvent('download')
  await page.locator('[data-static-save-export]').click()
  const download = await downloadPromise
  const exportPath = await download.path()
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'))
  expect(exported.format === 'aeons-end-saves-export' && Array.isArray(exported.saves) && exported.saves.length >= 1, 'export payload invalid')
  record('存档导出', true, `file=${download.suggestedFilename()} saves=${exported.saves.length}`)

  await page.evaluate(() => localStorage.removeItem('aeons-end-saves-v3'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.main-menu').waitFor()
  await page.getByRole('button', { name: '读取存档' }).click()
  expect(await page.locator('.main-menu__save-card').count() === 0, 'saves not cleared before import')
  await page.locator('.main-menu__save-import-input').setInputFiles(exportPath)
  await page.waitForLoadState('networkidle')
  await page.locator('.main-menu').waitFor()
  await page.getByRole('button', { name: '读取存档' }).click()
  await page.locator('.main-menu__save-card').first().waitFor()
  const importedCount = await page.locator('.main-menu__save-card').count()
  expect(importedCount === exported.saves.length, `imported saves mismatch ${importedCount}/${exported.saves.length}`)
  record('存档导入恢复', true, `saves=${importedCount}`)

  await page.keyboard.press('Escape')
  await page.route('**/version.json*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ version: 'preview-14', mode: 'static', builtAt: new Date().toISOString(), notesZh: ['同址回滚演练'], notes: ['Rollback drill'] }),
  }))
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.main-menu').waitFor()
  const rollbackNotice = page.locator('[data-static-update-notice]')
  await rollbackNotice.waitFor()
  expect((await rollbackNotice.textContent() ?? '').includes('Preview 14'), 'rollback notice missing Preview 14')
  await rollbackNotice.locator('[data-static-update-apply]').click()
  await page.locator('dialog[data-static-update-confirm][open] [data-static-update-confirm-apply]').click()
  await page.waitForURL(url => url.searchParams.get('v') === 'preview-14', { timeout: 15000 })
  await page.locator('.main-menu').waitFor()
  await page.getByRole('button', { name: '读取存档' }).click()
  await page.locator('.main-menu__save-card').first().waitFor()
  record('模拟同址回滚提示与确认', true, `saves=${await page.locator('.main-menu__save-card').count()}`)

  const badRequests = requests.filter(item => !isAllowedRequest(item.url))
  const nonReadRequests = requests.filter(item => item.method !== 'GET' && item.method !== 'HEAD')
  const backendRequests = requests.filter(item => /\/api\/|card_review|card-review|\/ws(\?|$)|\/image-database\//.test(item.url))
  expect(websockets.length === 0, `websockets opened: ${websockets.join(', ')}`)
  expect(badRequests.length === 0, `cross-origin requests: ${badRequests.map(item => item.url).join(', ')}`)
  expect(nonReadRequests.length === 0, `write requests: ${nonReadRequests.map(item => `${item.method} ${item.url}`).join(', ')}`)
  expect(backendRequests.length === 0, `backend requests: ${backendRequests.map(item => item.url).join(', ')}`)
  expect(pageErrors.length === 0, `page errors: ${pageErrors.join(' | ')}`)
  expect(consoleErrors.length === 0, `console errors: ${consoleErrors.join(' | ')}`)
  record('无后台/本机/WebSocket 请求', true, `requests=${requests.length} versionManifest=${requests.filter(item => item.url.includes('/version.json')).length} ws=0`)
  record('无页面错误', true)

  await context.close()
}

async function runMobileScenario(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.addInitScript(() => { Math.random = () => 0 })
  const pageErrors = []
  const badRequests = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', request => {
    if (!isAllowedRequest(request.url())) badRequests.push(request.url())
  })
  await page.goto(`${BASE_URL}/?main-menu=1&lang=zh`, { waitUntil: 'networkidle' })
  await page.locator('[data-static-version-open]').waitFor()
  await page.locator('[data-codex-open]').click()
  const codex = page.locator('dialog[data-codex-dialog][open]')
  await codex.waitFor()
  await codex.locator('[data-codex-tab="cards"]').click()
  await codex.locator('[data-codex-card="jade"]').click()
  await page.waitForFunction(() => {
    const image = document.querySelector('dialog[data-codex-preview][open] img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '开始新游戏' }).click()
  await page.getByRole('button', { name: '开始游戏', exact: true }).click()
  await page.locator('.app').waitFor()
  expect(pageErrors.length === 0, `mobile page errors: ${pageErrors.join(' | ')}`)
  expect(badRequests.length === 0, `mobile cross-origin requests: ${badRequests.join(', ')}`)
  record('手机视口静态版图鉴与开局', true, '390x844')
  await context.close()
}

async function runPrivateOnlineScenario(browser, gamePort) {
  const room = await createServerRoom(gamePort, {
    mages: ['lash', 'mist'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const wsRouter = await installLoopbackWsRouter(context, gamePort)
    const page = await context.newPage()
    const requests = []
    const socketRecords = wsRouter.connections
    const pageErrors = []
    page.on('request', request => requests.push(request.url()))
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(`${BASE_URL}/?main-menu=1&lang=zh`, { waitUntil: 'networkidle' })
    await page.locator('.main-menu').waitFor()
    await page.locator('[data-online-open]').click()
    await page.locator('dialog.online-room[open]').waitFor()
    const input = page.locator('[data-online-host-input]')
    await input.waitFor()
    expect(socketRecords.length === 0, 'websocket opened before confirmation')
    await input.fill(`https://node.tailnet.ts.net/?room=${room.roomCode}`)
    await page.locator('[data-online-host-inspect]').click()
    await page.locator('[data-online-host-target]').waitFor()
    expect(socketRecords.length === 0, 'websocket opened while reviewing target')
    await page.locator('[data-online-host-confirm]').click()
    await page.waitForFunction(() => document.querySelector('[data-online-status]')?.getAttribute('data-online-status') === 'connected', null, { timeout: 15000 })
    expect(socketRecords.length === 1, `unexpected websocket count: ${socketRecords.length}`)
    expect(socketRecords[0]?.url === 'wss://node.tailnet.ts.net/ws', `unexpected websocket URL: ${socketRecords[0]?.url}`)
    expect((await page.locator('[data-online-room-code]').textContent() ?? '').trim() === room.roomCode, 'room code mismatch')
    await page.locator('[data-online-board]').waitFor()
    expect(requests.some(url => /\/assets\/OnlineBoard-/.test(url)), 'OnlineBoard chunk was not loaded on demand')
    const storage = await page.evaluate(() => Object.fromEntries(Object.keys(sessionStorage).map(key => [key, sessionStorage.getItem(key)])))
    const scopedKey = 'aeons-end-online-seat:v2:https://node.tailnet.ts.net'
    expect(storage[scopedKey] && storage[scopedKey].includes(room.roomCode), 'scoped seat credential missing')
    expect(storage['aeons-end-online-seat'] === undefined, 'legacy unscoped seat credential used in static mode')
    expect(pageErrors.length === 0, `online page errors: ${pageErrors.join(' | ')}`)
    record('静态版确认目标后显式连接私网房主', true, `room=${room.roomCode} ws=${socketRecords[0]?.url}`)
  } finally {
    await context.close()
    await room.close()
  }
}

if (!existsSync(executablePath)) {
  console.error(`Chromium executable not found: ${executablePath}`)
  process.exit(1)
}

const serverProcess = spawn(process.execPath, [join(scriptDirectory, 'serve-static-preview.mjs'), '--port', String(PORT)], {
  cwd: projectRoot,
  stdio: ['ignore', 'pipe', 'pipe'],
})
serverProcess.stdout.on('data', chunk => process.stdout.write(`[server] ${chunk}`))
serverProcess.stderr.on('data', chunk => process.stderr.write(`[server] ${chunk}`))

let browser
let gameServer = null
try {
  await waitForServer(`${BASE_URL}/`)
  browser = await chromium.launch({ executablePath, headless: true })
  await runScenario(browser)
  await runMobileScenario(browser)
  gameServer = await startLoopbackGameServer('preview-15')
  await runPrivateOnlineScenario(browser, gameServer.port)
} catch (error) {
  record('运行时验证中断', false, error?.stack ?? String(error))
} finally {
  if (browser) await browser.close()
  serverProcess.kill()
  if (gameServer) await gameServer.close()
}

console.log(`Summary: ${results.filter(item => item.ok).length}/${results.length} passed`)
if (failures.length > 0) {
  console.error('Failures:')
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.detail}`)
  process.exit(1)
}
