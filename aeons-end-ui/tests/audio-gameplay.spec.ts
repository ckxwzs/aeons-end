import { expect, test, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

type AudioProbe = { oscillatorCreates: number; oscillatorStarts: number }

async function startGame(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => {
    Math.random = () => 0
    const probe: AudioProbe = { oscillatorCreates: 0, oscillatorStarts: 0 }
    ;(window as any).__audioProbe = probe
    const wrap = (
      target: any,
      key: string,
      counter: keyof AudioProbe,
    ) => {
      const original = target?.[key]
      if (typeof original !== 'function') return
      target[key] = function (this: unknown, ...args: unknown[]) {
        probe[counter] += 1
        return original.apply(this, args)
      }
    }
    const audioContext = (window as any).AudioContext
    const webkitAudioContext = (window as any).webkitAudioContext
    wrap(audioContext?.prototype, 'createOscillator', 'oscillatorCreates')
    if (webkitAudioContext && webkitAudioContext !== audioContext) {
      wrap(webkitAudioContext.prototype, 'createOscillator', 'oscillatorCreates')
    }
    wrap((window as any).OscillatorNode?.prototype, 'start', 'oscillatorStarts')
  })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
}

async function configureCrystalHand(page: Page, count: number) {
  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  current.phase = 'main'
  current.selectedPlayer = player.id
  player.hand = Array.from({ length: count }, () => 'crystal')
  player.handInstanceIds = undefined
  player.playedThisTurn = []
  player.playedThisTurnInstanceIds = undefined
  player.regularAetherSpent = 0
  player.conditionalAetherEarned = {}
  player.condAetherSpent = {}
  player.aetherTokens = 0
  player.charge = 0
  player.bonusAether = 0
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
}

async function switchLanguage(page: Page, language: 'en' | 'zh') {
  await page.getByRole('button', { name: language === 'zh' ? 'Game settings' : '游戏设置' }).click()
  await page.getByLabel(language === 'zh' ? 'Language' : '语言', { exact: true }).selectOption(language)
  await page.getByRole('button', { name: language === 'zh' ? '游戏设置' : 'Game settings' }).click()
}

async function readProbe(page: Page): Promise<AudioProbe> {
  return page.evaluate(() => ({ ...(window as any).__audioProbe }))
}

test('Crystal playback is audible by default, silent when muted, and language switches do not replay it', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureCrystalHand(page, 2)

  const beforePlay = await readProbe(page)
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(2)
  await page.locator('.hand [data-hand-card-id="crystal"]').first().click()
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(1)
  await expect.poll(async () => {
    const probe = await readProbe(page)
    return probe.oscillatorCreates + probe.oscillatorStarts > beforePlay.oscillatorCreates + beforePlay.oscillatorStarts
  }).toBe(true)

  const afterPlay = await readProbe(page)
  expect(afterPlay.oscillatorStarts).toBeGreaterThan(beforePlay.oscillatorStarts)

  await switchLanguage(page, 'zh')
  await page.waitForTimeout(500)
  expect(await readProbe(page)).toEqual(afterPlay)

  await page.evaluate(async () => {
    const { useAudio } = await import('/src/game/useAudio.ts')
    useAudio().setMuted(true)
  })

  const beforeMutedPlay = await readProbe(page)
  await page.locator('.hand [data-hand-card-id="crystal"]').click()
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(0)
  await page.waitForTimeout(800)
  expect(await readProbe(page)).toEqual(beforeMutedPlay)
})
