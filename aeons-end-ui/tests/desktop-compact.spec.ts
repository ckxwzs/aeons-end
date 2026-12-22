import { expect, test, type Page } from '@playwright/test'
import { createMultiPlayerScenario } from '../../aeons-end-engine/src/data'
import { createVisibleGame, injectGameState } from './hidden-season-helpers'

async function startDesktopGame(
  page: Page,
  width: number,
  height: number,
  lang: 'en' | 'zh' = 'en',
  options: { internalTrinketDeck?: boolean } = {},
): Promise<void> {
  await page.setViewportSize({ width, height })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto(`/?lang=${lang}`)
  if (options.internalTrinketDeck) {
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    const scenario = createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 0)
    const game = createVisibleGame(scenario, { includeTrinketDeck: true })
    game.currentTurn = game.players[1]!.id
    game.currentPhase = 'main'
    await injectGameState(page, game, { phase: 'main', selectedPlayer: game.players[1]!.id })
    await expect(page.locator('.phase')).toContainText(lang === 'en' ? 'Main Phase' : '主要阶段')
    return
  }
  await page.getByRole('button', { name: lang === 'en' ? 'Start Game' : '开始游戏', exact: true }).click()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  const startMain = page.getByRole('button', { name: lang === 'en' ? /^Start Main Phase/ : /^开始主要阶段/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.click()
  await expect(page.locator('.phase')).toContainText(lang === 'en' ? 'Main Phase' : '主要阶段')
}

test('1366×768 game board fits in one viewport with the hand above the controls', async ({ page }) => {
  await startDesktopGame(page, 1366, 768, 'en', { internalTrinketDeck: true })

  const layout = await page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element) throw new Error(`Missing ${selector}`)
      const box = element.getBoundingClientRect()
      return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height }
    }
    const main = document.querySelector<HTMLElement>('.main-col')!
    const handCards = [...document.querySelectorAll<HTMLElement>('.hand .card')].map(card => card.getBoundingClientRect())
    const supplyCards = [...document.querySelectorAll<HTMLElement>('.market-grid .pile')]
    const thirdSupply = supplyCards[2]!.getBoundingClientRect()
    const trinket = rect('.trinket-deck-pile')
    return {
      mainScrollHeight: main.scrollHeight,
      mainClientHeight: main.clientHeight,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      handRow: rect('.hand-row'),
      handCardsTop: Math.min(...handCards.map(card => card.top)),
      handCardsBottom: Math.max(...handCards.map(card => card.bottom)),
      controls: rect('.controls'),
      controlsBottom: rect('.controls').bottom,
      viewportHeight: window.innerHeight,
      trinketWidth: trinket.width,
      supplyWidth: thirdSupply.width,
      trinketCenterX: trinket.left + trinket.width / 2,
      supplyCenterX: thirdSupply.left + thirdSupply.width / 2,
    }
  })

  expect(layout.mainScrollHeight).toBeLessThanOrEqual(layout.mainClientHeight + 1)
  expect(layout.horizontalOverflow).toBe(false)
  expect(layout.handCardsTop).toBeGreaterThanOrEqual(layout.handRow.top)
  expect(layout.handCardsBottom).toBeLessThanOrEqual(layout.handRow.bottom + 1)
  expect(layout.handCardsBottom).toBeLessThanOrEqual(layout.controls.top)
  expect(layout.controlsBottom).toBeLessThanOrEqual(layout.viewportHeight)
  expect(Math.abs(layout.trinketWidth - layout.supplyWidth)).toBeLessThan(1)
  expect(Math.abs(layout.trinketCenterX - layout.supplyCenterX)).toBeLessThan(1)

  await page.getByRole('button', { name: 'Play All Gems', exact: true }).click()
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  await expect(page.locator('.played-zone-center .card').first()).toBeVisible()
  const played = await page.evaluate(() => {
    const zone = document.querySelector<HTMLElement>('.played-zone-center')!.getBoundingClientRect()
    const cards = [...document.querySelectorAll<HTMLElement>('.played-zone-center .card')].map(card => card.getBoundingClientRect())
    return {
      cards: cards.length,
      clipped: cards.some(card => card.top < zone.top - 0.5 || card.bottom > zone.bottom + 0.5),
      withinViewport: cards.every(card => card.bottom <= window.innerHeight && card.right <= window.innerWidth),
    }
  })
  expect(played.cards).toBeGreaterThan(0)
  expect(played.clipped).toBe(false)
  expect(played.withinViewport).toBe(true)
})

test('1366×768 action buttons reach 40px and English and Chinese labels stay readable', async ({ page }) => {
  await startDesktopGame(page, 1366, 768)

  const audit = () => page.evaluate(() => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 0 && box.height > 0
    }
    const buttons = [...document.querySelectorAll<HTMLElement>('.controls .btn, .breach .btns .btn')].filter(visible)
    const phase = document.querySelector<HTMLElement>('.phase')!
    const controlsLeft = document.querySelector<HTMLElement>('.controls-left')!
    const controlsMain = document.querySelector<HTMLElement>('.controls-main')!
    const controlsUtility = document.querySelector<HTMLElement>('.controls-utility')!
    const main = document.querySelector<HTMLElement>('.main-col')!
    return {
      buttonCount: buttons.length,
      undersizedButtons: buttons.filter(button => {
        const box = button.getBoundingClientRect()
        return box.width < 40 || box.height < 40
      }).map(button => `${button.textContent?.trim()}: ${Math.round(button.getBoundingClientRect().width)}x${Math.round(button.getBoundingClientRect().height)}`),
      clippedButtons: buttons.filter(button => button.scrollWidth > button.clientWidth + 1).map(button => button.textContent?.trim()),
      phases: [...document.querySelectorAll<HTMLElement>('.phase')].map(element => element.textContent?.trim()),
      phaseClipped: phase.scrollWidth > phase.clientWidth + 1,
      phaseWhiteSpace: getComputedStyle(phase).whiteSpace,
      buttonFontSizes: buttons.map(button => parseFloat(getComputedStyle(button).fontSize)),
      bodyFontSize: getComputedStyle(document.body).fontSize,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      verticalOverflow: main.scrollHeight - main.clientHeight,
      controlsLeftRight: controlsLeft.getBoundingClientRect().right,
      controlsLeftScrollWidth: controlsLeft.scrollWidth,
      controlsLeftClientWidth: controlsLeft.clientWidth,
      controlsMainLeft: controlsMain.getBoundingClientRect().left,
      controlsMainRight: controlsMain.getBoundingClientRect().right,
      controlsUtilityLeft: controlsUtility.getBoundingClientRect().left,
    }
  })

  const english = await audit()
  expect(english.buttonCount).toBeGreaterThanOrEqual(12)
  expect(english.undersizedButtons).toEqual([])
  expect(english.clippedButtons).toEqual([])
  expect(english.phases).toEqual(['Main Phase · Action'])
  expect(english.phaseClipped).toBe(false)
  expect(english.phaseWhiteSpace).toBe('nowrap')
  expect(Math.min(...english.buttonFontSizes)).toBeGreaterThanOrEqual(13)
  expect(english.bodyFontSize).toBe('14px')
  expect(english.horizontalOverflow).toBe(false)
  expect(english.verticalOverflow).toBeLessThanOrEqual(1)
  expect(english.controlsLeftScrollWidth).toBeLessThanOrEqual(english.controlsLeftClientWidth + 1)
  expect(english.controlsLeftRight).toBeLessThanOrEqual(english.controlsMainLeft)
  expect(english.controlsMainRight).toBeLessThanOrEqual(english.controlsUtilityLeft)

  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('zh')
  await page.getByRole('button', { name: '游戏设置', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('主要阶段')

  const chinese = await audit()
  expect(chinese.undersizedButtons).toEqual([])
  expect(chinese.clippedButtons).toEqual([])
  expect(chinese.phases).toEqual(['主要阶段 · 行动'])
  expect(chinese.phaseClipped).toBe(false)
  expect(chinese.phaseWhiteSpace).toBe('nowrap')
  expect(Math.min(...chinese.buttonFontSizes)).toBeGreaterThanOrEqual(13)
  expect(chinese.horizontalOverflow).toBe(false)
  expect(chinese.verticalOverflow).toBeLessThanOrEqual(1)
  expect(chinese.controlsLeftScrollWidth).toBeLessThanOrEqual(chinese.controlsLeftClientWidth + 1)
  expect(chinese.controlsLeftRight).toBeLessThanOrEqual(chinese.controlsMainLeft)
  expect(chinese.controlsMainRight).toBeLessThanOrEqual(chinese.controlsUtilityLeft)
})

test('compact desktop overrides stay scoped to 1366-class desktop viewports', async ({ page }) => {
  await startDesktopGame(page, 1440, 900)

  const audit = () => page.evaluate(() => {
    const app = document.querySelector<HTMLElement>('.app')!
    const controlButton = document.querySelector<HTMLElement>('.controls .btn')!
    const breachButton = document.querySelector<HTMLElement>('.breach .btns .btn')!
    const charRow = document.querySelector<HTMLElement>('.char-row')!
    const phase = document.querySelector<HTMLElement>('.phase')!
    return {
      controlHeightVariable: getComputedStyle(app).getPropertyValue('--control-height').trim(),
      controlButtonHeight: Math.round(controlButton.getBoundingClientRect().height),
      breachButtonHeight: Math.round(breachButton.getBoundingClientRect().height),
      charRowDisplay: getComputedStyle(charRow).display,
      charRowHeight: Math.round(charRow.getBoundingClientRect().height),
      phaseWhiteSpace: getComputedStyle(phase).whiteSpace,
    }
  })

  const baseline = {
    controlHeightVariable: '32px',
    controlButtonHeight: 32,
    breachButtonHeight: 30,
    charRowDisplay: 'flex',
    charRowHeight: 34,
    phaseWhiteSpace: 'normal',
  }
  for (const [width, height] of [[1440, 900], [1920, 1080], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    expect(await audit(), `${width}×${height}`).toEqual(baseline)
  }

  await page.setViewportSize({ width: 1366, height: 768 })
  expect(await audit()).toEqual({
    controlHeightVariable: '40px',
    controlButtonHeight: 40,
    breachButtonHeight: 40,
    charRowDisplay: 'none',
    charRowHeight: 0,
    phaseWhiteSpace: 'nowrap',
  })
})
