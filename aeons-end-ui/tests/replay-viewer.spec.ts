import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Replay } from '../../aeons-end-engine/src/engine/replay'
import { selectMage, selectNemesis } from './helpers'

const SAVE_KEY = 'aeons-end-saves-v3'

async function storedSaveSnapshot(page: Page): Promise<string> {
  return page.evaluate(key => localStorage.getItem(key) ?? '', SAVE_KEY)
}

test('replay viewer plays, exports, imports and rejects invalid or tampered replays without touching saves', async ({ page }) => {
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
    const saves = JSON.parse(await storedSaveSnapshot(page) || '[]') as Array<{ replay?: Replay }>
    return saves[0]?.replay?.steps.length ?? 0
  }).toBeGreaterThan(0)

  await page.goto('/?main-menu=1&lang=en')
  const savedBefore = await storedSaveSnapshot(page)
  const saveCard = page.locator('.main-menu__save-card').first()
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await expect(saveCard).toBeVisible()
  await saveCard.getByRole('button', { name: 'Open replay', exact: true }).click()

  const viewer = page.locator('dialog.replay-viewer')
  await expect(viewer).toBeVisible()
  const controls = viewer.getByRole('toolbar', { name: 'Replay controls' })
  await expect(controls).toBeVisible()

  const stepLabel = controls.getByText(/^Step \d+ \/ \d+$/)
  const initialStepText = (await stepLabel.textContent())?.trim() ?? ''
  const totalSteps = Number(initialStepText.match(/\/\s*(\d+)/)?.[1] ?? 0)
  expect(totalSteps).toBeGreaterThan(0)

  await controls.getByRole('button', { name: 'Next step', exact: true }).click()
  await expect(stepLabel).not.toHaveText(initialStepText)
  await controls.getByRole('button', { name: 'Previous step', exact: true }).click()
  await expect(stepLabel).toHaveText(initialStepText)

  const speed = controls.getByRole('combobox', { name: 'Playback speed', exact: true })
  await speed.selectOption('0.5')
  await expect(speed).toHaveValue('0.5')

  await controls.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await controls.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await controls.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/\.json$/i)
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exportedText = await readFile(downloadPath!, 'utf8')
  const exported = JSON.parse(exportedText) as Replay
  expect(exported.version).toBe(1)
  expect(Array.isArray(exported.steps)).toBe(true)
  expect(exported.steps.length).toBe(totalSteps)

  await controls.getByRole('button', { name: 'Exit replay', exact: true }).click()
  await expect(viewer).toBeHidden()

  await page.locator('input.replay-import[type="file"]').setInputFiles({
    name: 'exported-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportedText),
  })
  await expect(viewer).toBeVisible()
  await expect(viewer.getByRole('toolbar', { name: 'Replay controls' })).toBeVisible()
  await expect(viewer.getByText(`Step 0 / ${totalSteps}`)).toBeVisible()
  await viewer.getByRole('button', { name: 'Exit replay', exact: true }).click()
  await expect(viewer).toBeHidden()

  await page.locator('input.replay-import[type="file"]').setInputFiles({
    name: 'broken-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{ this is not a valid replay'),
  })
  await expect(page.getByText('Invalid replay file', { exact: true })).toBeVisible()

  const tampered: Replay = JSON.parse(exportedText)
  tampered.steps[0]!.digest = `${tampered.steps[0]!.digest}-tampered`
  await page.locator('input.replay-import[type="file"]').setInputFiles({
    name: 'tampered-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tampered)),
  })
  await expect(page.getByText('Replay mismatch at step 1', { exact: true })).toBeVisible()
  expect(await storedSaveSnapshot(page)).toBe(savedBefore)
})

test('rejects oversized valid JSON and empty replays without changing saved games', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=en')
  const before = await storedSaveSnapshot(page)
  const empty = JSON.stringify({ version: 1, scenario: {}, initial: 'x', steps: [] })
  for (const [text, message] of [
    [empty, 'This replay has no steps'],
    [empty.padEnd(8 * 1024 * 1024 + 1), 'Invalid replay file'],
  ] as const) {
    await page.locator('input.replay-import').setInputFiles({ name: 'replay.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    await expect(page.locator('dialog.replay-viewer')).toBeHidden()
    expect(await storedSaveSnapshot(page)).toBe(before)
  }
})
