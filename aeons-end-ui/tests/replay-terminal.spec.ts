import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { replayTo, type Replay } from '../../aeons-end-engine/src/engine/replay'
import { stateDigest } from '../../aeons-end-engine/src/engine/state-digest'
import { selectMage, selectNemesis } from './helpers'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const serverDir = path.resolve(testDir, '../../aeons-end-server')

interface MatchAction {
  type: string
  args: unknown[]
}

interface MatchState {
  game: {
    gameOver: boolean
    winner?: string | null
    players: unknown[]
  }
  history: Replay
}

interface MatchModule {
  createMatch(config: unknown, seed?: number): MatchState
  apply(state: MatchState, seat: number, action: MatchAction): MatchState
  project(state: MatchState, seat: number): { actions: MatchAction[] }
}

interface StrategyModule {
  chooseAction(latest: unknown[]): { seat: number; action: MatchAction } | undefined
  CONFIG: unknown
  SEED: number
  MAX_STEPS: number
}

const match = require(path.join(serverDir, 'match.cjs')) as MatchModule
const strategy = require(path.join(serverDir, 'full-match-strategy.cjs')) as StrategyModule
const SAVE_KEY = 'aeons-end-saves-v3'

function buildDefeatReplay(): Replay {
  const { chooseAction, CONFIG, SEED, MAX_STEPS } = strategy
  let state = match.createMatch(CONFIG, SEED)
  for (let steps = 0; steps < MAX_STEPS && !state.game.gameOver; steps += 1) {
    const latest = state.game.players.map((_, seat) => match.project(state, seat))
    const choice = chooseAction(latest)
    if (!choice) throw new Error(`No legal action at step ${steps}`)
    state = match.apply(state, choice.seat, JSON.parse(JSON.stringify(choice.action)) as MatchAction)
  }
  expect(state.game.gameOver).toBe(true)
  expect(state.game.winner).toBe('nemesis')
  return state.history
}

async function storedSaves(page: Page): Promise<string> {
  return page.evaluate(key => localStorage.getItem(key) ?? '', SAVE_KEY)
}

test('defeat replay seeks via slider drag and keyboard, shows terminal result only at the end, and leaves saves untouched', async ({ page }) => {
  test.setTimeout(60_000)
  const replay = buildDefeatReplay()

  await page.addInitScript(() => { Math.random = () => 3e-10 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  const crystal = page.locator('.hand [data-hand-card-id="crystal"]')
  await expect(crystal).toHaveCount(2)
  await crystal.first().click()
  await expect(crystal).toHaveCount(1)
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  await expect.poll(async () => {
    const saves = JSON.parse(await storedSaves(page) || '[]') as Array<{ replay?: { steps?: unknown[] } }>
    return saves[0]?.replay?.steps?.length ?? 0
  }).toBeGreaterThan(0)

  await page.goto('/?main-menu=1&lang=en')
  const savedBefore = await storedSaves(page)
  expect(savedBefore).not.toBe('')
  await page.locator('input.replay-import[type="file"]').setInputFiles({
    name: 'defeat-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(replay)),
  })

  const viewer = page.locator('dialog.replay-viewer')
  await expect(viewer).toBeVisible()
  const controls = viewer.getByRole('toolbar', { name: 'Replay controls' })
  await expect(controls).toBeVisible()
  const stepLabel = controls.getByText(/^Step \d+ \/ \d+$/)
  const initialStepText = (await stepLabel.textContent())?.trim() ?? ''
  const total = Number(initialStepText.match(/\/\s*(\d+)/)?.[1] ?? 0)
  expect(total).toBeGreaterThan(100)
  const slider = controls.getByRole('slider', { name: 'Replay progress' })

  const box = await slider.boundingBox()
  expect(box).toBeTruthy()
  await page.mouse.move(box!.x + 6, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height / 2, { steps: 10 })
  await page.mouse.up()
  const midValue = Number(await slider.inputValue())
  expect(midValue).toBeGreaterThan(0)
  expect(midValue).toBeLessThan(total)
  await expect(stepLabel).toHaveText(`Step ${midValue} / ${total}`)
  const result = viewer.locator('[data-replay-result]')
  await expect(result).toBeHidden()

  await slider.focus()
  await page.keyboard.press('End')
  await expect(slider).toHaveValue(String(total))
  await expect(stepLabel).toHaveText(`Step ${total} / ${total}`)
  await expect(result).toBeVisible()
  await expect(result).toContainText('Defeat…')

  await page.keyboard.press('ArrowLeft')
  await expect(slider).toHaveValue(String(total - 1))
  await expect(stepLabel).toHaveText(`Step ${total - 1} / ${total}`)
  await expect(result).toBeHidden()

  await page.keyboard.press('End')
  await expect(slider).toHaveValue(String(total))
  await expect(stepLabel).toHaveText(`Step ${total} / ${total}`)
  await expect(result).toBeVisible()
  await expect(result).toContainText('Defeat…')

  expect(await storedSaves(page)).toBe(savedBefore)
})

test('exported defeat replay imports and ends in Defeat in a new browser context with matching engine digest', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const replay = buildDefeatReplay()

  await page.goto('/?main-menu=1&lang=en')
  await page.locator('input.replay-import[type="file"]').setInputFiles({
    name: 'defeat-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(replay)),
  })
  const viewer = page.locator('dialog.replay-viewer')
  await expect(viewer).toBeVisible()
  const controls = viewer.getByRole('toolbar', { name: 'Replay controls' })
  await expect(controls).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await controls.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exportedText = await readFile(downloadPath!, 'utf8')
  const exported = JSON.parse(exportedText) as Replay
  expect(exported).toEqual(replay)

  const freshContext = await browser.newContext()
  try {
    const freshPage = await freshContext.newPage()
    await freshPage.goto('/?main-menu=1&lang=en')
    await freshPage.locator('input.replay-import[type="file"]').setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/json',
      buffer: Buffer.from(exportedText),
    })
    const freshViewer = freshPage.locator('dialog.replay-viewer')
    await expect(freshViewer).toBeVisible()
    const freshControls = freshViewer.getByRole('toolbar', { name: 'Replay controls' })
    await expect(freshControls).toBeVisible()
    const stepLabel = freshControls.getByText(/^Step \d+ \/ \d+$/)
    const initialStepText = (await stepLabel.textContent())?.trim() ?? ''
    const total = Number(initialStepText.match(/\/\s*(\d+)/)?.[1] ?? 0)
    expect(total).toBe(replay.steps.length)
    const slider = freshControls.getByRole('slider', { name: 'Replay progress' })
    await slider.focus()
    await freshPage.keyboard.press('End')
    await expect(slider).toHaveValue(String(total))
    await expect(stepLabel).toHaveText(`Step ${total} / ${total}`)
    const result = freshViewer.locator('[data-replay-result]')
    await expect(result).toBeVisible()
    await expect(result).toContainText('Defeat…')

    const finalState = replayTo(exported)
    expect(stateDigest(finalState)).toBe(replay.steps[replay.steps.length - 1]!.digest)
    expect(stateDigest(finalState)).toBe(exported.steps[exported.steps.length - 1]!.digest)
  } finally {
    await freshContext.close()
  }
})
