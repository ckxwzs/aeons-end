import { test, expect, type Page } from '@playwright/test'
import { replayTo, type Replay } from '../../aeons-end-engine/src/engine/replay'
import { stateDigest } from '../../aeons-end-engine/src/engine/state-digest'
import { selectMage, selectNemesis } from './helpers'

async function verified(page: Page): Promise<Replay> {
  const result = await page.evaluate(async () => {
    const { currentReplay, useGame } = await import('/src/game/useGame.ts')
    return JSON.parse(JSON.stringify({ history: currentReplay(), game: useGame().state.game }))
  })
  expect(result.history).toBeDefined()
  const replayed = replayTo(result.history)
  expect(JSON.parse(JSON.stringify(replayed))).toEqual(result.game)
  expect(stateDigest(replayed)).toBe(stateDigest(result.game))
  return result.history
}

test('real play, undo and resume preserve a replayable branch', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 3e-10 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  const initial = await verified(page)
  const crystal = page.locator('.hand [data-hand-card-id="crystal"]')
  await crystal.first().click()
  await expect(crystal).toHaveCount(1)
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  const played = await verified(page)
  expect(played.steps.length).toBeGreaterThan(initial.steps.length)
  await page.keyboard.press('Control+z')
  await expect(crystal).toHaveCount(2)
  expect(await verified(page)).toEqual(initial)
  await crystal.last().click()
  await expect(crystal).toHaveCount(1)
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  const branch = await verified(page)
  expect(branch.steps).not.toEqual(played.steps)
  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await page.locator('.main-menu__save-load').first().click()
  await expect(crystal).toHaveCount(1)
  expect(await verified(page)).toEqual(branch)
  await crystal.first().click()
  await expect(crystal).toHaveCount(0)
  expect((await verified(page)).steps.length).toBeGreaterThan(branch.steps.length)
})
