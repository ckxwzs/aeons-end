import { expect, test } from '@playwright/test'
import { ALL_MARKET_CARDS, MAGES, NEMESES } from '../../aeons-end-engine/src/data'
import { VISIBLE_MAGES, VISIBLE_MARKET_SETS, VISIBLE_NEMESES } from '../src/game/content-visibility'
import { displayMageName } from '../src/game/display-name'
import { en } from '../src/i18n/messages/en'
import { zh } from '../src/i18n/messages/zh'
import { setupFiltersEn, setupFiltersZh } from '../src/i18n/messages/setup-filters'
import { selectedMageName, selectMage, selectNemesis, setNemesisDifficulty } from './helpers'

const wave1Mages = VISIBLE_MAGES.filter(mage => (mage.wave ?? 1) === 1)
const wave1Nemeses = VISIBLE_NEMESES.filter(nemesis => (nemesis.wave ?? 1) === 1)

async function setMarketExpansions(page: import('@playwright/test').Page, enabledSets: string[]) {
  const inputs = page.locator('[data-market-expansion]')
  await expect(page.getByRole('group', { name: 'Market expansions', exact: true })).toBeVisible()
  await expect(inputs).toHaveCount(VISIBLE_MARKET_SETS.length)
  for (const set of VISIBLE_MARKET_SETS) {
    if (enabledSets.includes(set)) continue
    const input = page.locator(`[data-market-expansion="${set}"]`)
    if (await input.isChecked()) {
      await input.uncheck()
      await expect(input).not.toBeChecked()
    }
  }
  for (const set of VISIBLE_MARKET_SETS) {
    if (!enabledSets.includes(set)) continue
    const input = page.locator(`[data-market-expansion="${set}"]`)
    if (!(await input.isChecked())) {
      await input.check()
      await expect(input).toBeChecked()
    }
  }
  for (const set of VISIBLE_MARKET_SETS) {
    const input = page.locator(`[data-market-expansion="${set}"]`)
    if (enabledSets.includes(set)) await expect(input).toBeChecked()
    else await expect(input).not.toBeChecked()
  }
}

async function displayedMarketSlotIds(page: import('@playwright/test').Page): Promise<string[]> {
  const names = await page.locator('.market-slot-grid .market-slot-card img').evaluateAll(images =>
    images.map(image => image.getAttribute('alt') ?? ''))
  return names.map(name => Object.values(ALL_MARKET_CARDS).find(card => card.name === name)?.id ?? '')
}

async function clearInitialNemesisDraw(page: import('@playwright/test').Page) {
  let quietChecks = 0
  for (let attempt = 0; attempt < 40; attempt++) {
    const flight = page.locator('.nemesis-draw-flight-scene')
    if (await flight.isVisible().catch(() => false)) {
      await expect(flight).toHaveCount(0, { timeout: 5000 })
      quietChecks = 0
      continue
    }
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    if (await reveal.isVisible().catch(() => false)) {
      await reveal.click({ position: { x: 12, y: 12 } })
      await expect(reveal).toHaveCount(0)
      quietChecks = 0
      continue
    }
    const shield = page.locator('.turn-transition-shield')
    if (await shield.isVisible().catch(() => false)) {
      await expect(shield).toBeHidden({ timeout: 5000 })
      quietChecks = 0
      continue
    }
    await page.waitForTimeout(100)
    if (++quietChecks >= 3) return
  }
}

test('Market Supply cards do not lift on hover', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Game' }).click()
  for (let attempt = 0; attempt < 20; attempt++) {
    const flight = page.locator('.nemesis-draw-flight-scene')
    if (await flight.isVisible().catch(() => false)) {
      await expect(flight).toHaveCount(0, { timeout: 5000 })
      continue
    }
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    if (await reveal.isVisible().catch(() => false)) {
      await reveal.click({ position: { x: 12, y: 12 } })
      await expect(reveal).toHaveCount(0)
      continue
    }
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (!(await next.isVisible().catch(() => false))) break
    await next.click()
  }
  await clearInitialNemesisDraw(page)
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  const pile = page.locator('.market-grid .pile').first()
  await expect(pile).toBeVisible()
  await pile.hover()
  await expect(pile).toHaveCSS('transform', 'none')
})

test('Market card picker filters by Wave and shows previews above the modal', async ({ page }) => {
  await page.goto('/')
  await page.locator('.market-slot-card').first().click()
  const waveTabs = page.getByRole('tablist', { name: 'Market Card Wave' })
  await expect(waveTabs.getByRole('tab', { name: 'Wave 1' })).toBeVisible()
  await expect(waveTabs.getByRole('tab', { name: 'Wave 9' })).toHaveCount(0)
  await expect(waveTabs.getByRole('tab')).toHaveCount(1)

  const jade = page.locator('.market-picker-card').filter({ has: page.locator('img[alt="Jade"]') }).first()
  await expect(jade).toBeVisible()
  await jade.hover()
  const preview = page.locator('.card-hover-preview.setup-market-picker-preview')
  await expect(preview).toBeVisible()
  const zIndexes = await page.evaluate(() => ({
    overlay: Number(getComputedStyle(document.querySelector('.setup-market-overlay')!).zIndex),
    preview: Number(getComputedStyle(document.querySelector('.card-hover-preview.setup-market-picker-preview')!).zIndex),
  }))
  expect(zIndexes.preview).toBeGreaterThan(zIndexes.overlay)
})

test('Setup accepts nine image-based market slot replacements', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const slots = page.locator('.market-slot-card')
  await expect(slots).toHaveCount(9)
  const selected = ['jade', 'sifters_pearl', 'clouded_sapphire', 'flexing_dagger', 'blasting_staff', 'phoenix_flame', 'ignite', 'dark_fire', 'chaos_arc']
  const selectedNames = ['Jade', "Sifter's Pearl", 'Clouded Sapphire', 'Flexing Dagger', 'Blasting Staff', 'Phoenix Flame', 'Ignite', 'Dark Fire', 'Chaos Arc']
  for (let index = 0; index < selected.length; index++) {
    await slots.nth(index).click()
    await page.getByRole('tablist', { name: 'Market Card Wave' }).getByRole('tab', { name: 'Wave 1' }).click()
    const card = page.locator('.market-picker-card').filter({ has: page.locator(`img[alt="${selectedNames[index]}"]`) }).first()
    await expect(card).toBeVisible()
    await card.click()
    await page.getByRole('button', { name: 'Close market card picker' }).click()
  }
  await page.getByRole('button', { name: 'Start Game' }).click()
  await expect(page.locator('.market-grid .pile img')).toHaveCount(9)
  await page.keyboard.press('Control+d')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const saved = JSON.parse(await page.locator('.debug-panel textarea').inputValue())
  expect(saved.game.market.piles.map((pile: { cardId: string }) => pile.cardId)).toEqual(selected)
})


test('Setup previews follow Mage and Nemesis selections', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const previews = page.locator('.mat-preview-button img')
  await expect(previews).toHaveCount(3)
  await selectNemesis(page, 'rageborne')
  const initialMage = await previews.nth(0).getAttribute('src')
  const initialNemesis = await previews.nth(2).getAttribute('src')
  const initialMageType = await selectedMageName(page, 1)
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' }).getByRole('tab', { name: 'Wave 1' }).click()
  await selectMage(page, 1, initialMageType === 'Adelheim' ? 'jian' : 'adelheim')
  await selectNemesis(page, 'prince_of_gluttons')
  await expect(previews.nth(0)).not.toHaveAttribute('src', initialMage ?? '')
  await expect(previews.nth(2)).not.toHaveAttribute('src', initialNemesis ?? '')
})

test('Mage mat images open a picker and sync the selected Mage', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  const mageSelect = page.getByRole('status', { name: 'Player 1 Mage', exact: true })
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' }).getByRole('tab', { name: 'Wave 1' }).click()
  await page.getByRole('button', { name: 'Choose First Mage' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose Player 1 Mage' })).toBeVisible()
  await expect(page.locator('.mage-picker-card')).toHaveCount(wave1Mages.length)
  for (const mage of wave1Mages) {
    await expect(page.getByRole('button', { name: `Choose ${displayMageName(mage.type)} Mage` })).toBeVisible()
  }

  const currentMageName = await selectedMageName(page, 1)
  const currentMageInspector = page.getByRole('dialog', { name: `${currentMageName} Mage` })
  await page.getByRole('button', { name: `Choose ${currentMageName} Mage` }).click()
  await expect(currentMageInspector).toBeVisible()
  await currentMageInspector.getByRole('button', { name: 'Close character details' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose Player 1 Mage' })).toBeVisible()

  const secondMage = await selectedMageName(page, 2)
  const chosenMageName = ['Adelheim', 'Kadir', 'Jian']
    .find(name => name !== currentMageName && name !== secondMage)!
  await page.getByRole('button', { name: `Choose ${chosenMageName} Mage` }).click()
  await expect(mageSelect).toHaveText(chosenMageName)
  const mageInspector = page.getByRole('dialog', { name: `${chosenMageName} Mage` })
  await expect(page.getByRole('dialog', { name: 'Choose Player 1 Mage' })).toBeVisible()
  await expect(mageInspector).toHaveCount(0)
  await page.getByRole('button', { name: `Choose ${chosenMageName} Mage` }).click()
  await expect(mageInspector).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose Player 1 Mage' })).toHaveCount(0)
  await expect(page.getByRole('img', { name: `${chosenMageName} mage mat` })).toBeVisible()
})

test('Nemesis mat image opens a picker and syncs the selected Nemesis', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await selectNemesis(page, 'rageborne')
  const nemesisSelect = page.getByRole('status', { name: 'Nemesis', exact: true })
  await expect(nemesisSelect).toHaveText('Rageborne')
  await page.getByRole('button', { name: 'Choose Nemesis' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose Nemesis' })).toBeVisible()
  await expect(page.locator('.nemesis-picker-card')).toHaveCount(wave1Nemeses.length)
  for (const nemesis of wave1Nemeses) {
    await expect(page.getByRole('button', { name: `Choose ${nemesis.name} Nemesis` })).toBeVisible()
  }

  const rageborneInspector = page.getByRole('dialog', { name: 'Rageborne' })
  await page.getByRole('button', { name: 'Choose Rageborne Nemesis' }).click()
  await expect(rageborneInspector).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Choose Nemesis' })).toBeVisible()

  await page.getByRole('button', { name: 'Choose Prince of Gluttons Nemesis' }).click()
  await expect(nemesisSelect).toHaveText('Prince of Gluttons')
  const nemesisPicker = page.getByRole('dialog', { name: 'Choose Nemesis' })
  const nemesisInspector = page.getByRole('dialog', { name: 'Prince of Gluttons' })
  await expect(nemesisPicker).toBeVisible()
  await expect(nemesisInspector).toHaveCount(0)
  await page.getByRole('button', { name: 'Choose Prince of Gluttons Nemesis' }).click()
  await expect(nemesisInspector).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Close Nemesis picker' }).click()
  await expect(nemesisPicker).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Prince of Gluttons nemesis mat' })).toBeVisible()
})

test('Setup Mage and Nemesis mat frames match the rounded image bounds', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  for (const selector of ['.mat-preview-button--mage', '.mat-preview-button--nemesis']) {
    const frame = page.locator(selector).first()
    await expect(frame.locator('img')).toBeVisible()
    await frame.hover()
    const geometry = await frame.evaluate((button) => {
      const image = button.querySelector('img')!
      const frameRect = button.getBoundingClientRect()
      const imageRect = image.getBoundingClientRect()
      return {
        frame: { left: frameRect.left, top: frameRect.top, right: frameRect.right, bottom: frameRect.bottom, width: frameRect.width, height: frameRect.height },
        image: { left: imageRect.left, top: imageRect.top, right: imageRect.right, bottom: imageRect.bottom },
        naturalRatio: image.naturalWidth / image.naturalHeight,
        frameRadius: getComputedStyle(button).borderTopLeftRadius,
        imageRadius: getComputedStyle(image).borderTopLeftRadius,
        imageFit: getComputedStyle(image).objectFit,
        highlight: getComputedStyle(button, '::after').borderTopColor,
      }
    })

    for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
      expect(Math.abs(geometry.frame[edge] - geometry.image[edge])).toBeLessThan(0.5)
    }
    expect(Math.abs(geometry.frame.width / geometry.frame.height - geometry.naturalRatio)).toBeLessThan(0.005)
    expect(geometry.frameRadius).not.toBe('0px')
    expect(geometry.imageRadius).toBe(geometry.frameRadius)
    expect(geometry.imageFit).toBe('fill')
    expect(geometry.highlight).not.toBe('rgba(0, 0, 0, 0)')
  }
})

test('Nemesis setup exposes only visible Wave 1 Nemeses in tabs and picker', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await selectNemesis(page, 'rageborne')
  const nemesisSelect = page.getByRole('status', { name: 'Nemesis', exact: true })
  const waveTabs = page.getByRole('group', { name: 'Nemesis Wave Tabs' })
  await expect(waveTabs.getByRole('button', { name: 'Wave 9', exact: true })).toHaveCount(0)
  await waveTabs.getByRole('button', { name: 'Wave 1', exact: true }).click()
  const visibleNemesisTypes0 = new Set(VISIBLE_NEMESES.map(nemesis => nemesis.type))
  const pickedNemesis = await page.evaluate(async () =>
    (await import('/src/game/useGame.ts')).useGame().state.nemesisType)
  expect(visibleNemesisTypes0.has(pickedNemesis)).toBe(true)
  await expect(nemesisSelect).toHaveText(VISIBLE_NEMESES.find(nemesis => nemesis.type === pickedNemesis)!.name)

  await page.getByRole('button', { name: 'Choose Nemesis' }).click()
  const pickerTabs = page.getByRole('tablist', { name: 'Nemesis Wave', exact: true })
  await expect(pickerTabs.getByRole('tab', { name: 'Wave 9', exact: true })).toHaveCount(0)
  await expect(pickerTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.nemesis-picker-card')).toHaveCount(wave1Nemeses.length)
  await expect(page.getByRole('button', { name: 'Choose Crooked Mask Nemesis' })).toBeVisible()
})

test('Setup randomizes Mages and Nemesis without changing difficulty', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await page.getByRole('button', { name: 'Choose First Mage' }).click()
  const mageOptions = await page.locator('.mage-picker-card img').evaluateAll(images => images.map(image => image.alt))
  expect(mageOptions.every(option => !option.includes('('))).toBeTruthy()
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  await setNemesisDifficulty(page, 'increased')

  const player1Mage = page.getByRole('status', { name: 'Player 1 Mage', exact: true })
  const player2Mage = page.getByRole('status', { name: 'Player 2 Mage', exact: true })
  const nemesis = page.getByRole('status', { name: 'Nemesis', exact: true })
  const initialPlayer1 = await selectedMageName(page, 1)
  const initialPlayer2 = await selectedMageName(page, 2)
  const initialNemesis = (await nemesis.textContent())?.trim() ?? ''

  await page.getByRole('button', { name: 'Randomize First Mage' }).click()
  await page.getByRole('button', { name: 'Randomize Second Mage' }).click()
  await page.getByRole('button', { name: 'Randomize Nemesis' }).click()

  await expect(player1Mage).not.toHaveText(initialPlayer1)
  await expect(player2Mage).not.toHaveText(initialPlayer2)
  await expect(nemesis).not.toHaveText(initialNemesis)
  expect(await selectedMageName(page, 1)).not.toBe(await selectedMageName(page, 2))
  await expect(page.getByRole('combobox', { name: 'Nemesis Difficulty', exact: true })).toHaveValue('increased')
})

test('Setup randomizes both Mages on entry and Wave tabs select from their visible Wave', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/')
  const firstTabs = page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' })
  const secondTabs = page.getByRole('tablist', { name: 'Mage Wave Tabs — Second Player' })
  const firstMage = page.getByRole('status', { name: 'Player 1 Mage', exact: true })
  const secondMage = page.getByRole('status', { name: 'Player 2 Mage', exact: true })

  await expect(firstTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(secondTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(firstTabs.getByRole('tab', { name: 'Wave 9' })).toHaveCount(0)
  await expect(secondTabs.getByRole('tab', { name: 'Wave 9' })).toHaveCount(0)
  expect(await selectedMageName(page, 1)).not.toBe(await selectedMageName(page, 2))

  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Exit Game?' })).toBeVisible()
  await page.evaluate(() => { Math.random = () => 0.999999 })
  await page.getByRole('button', { name: 'Return to Main Menu' }).click()
  await page.getByRole('button', { name: /Start New Game/ }).click()
  await expect(firstTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(secondTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(firstTabs.getByRole('tab', { name: 'Wave 9' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Choose First Mage' }).click()
  await expect(page.locator('.mage-picker-card')).toHaveCount(wave1Mages.length)
  await expect(page.locator('.mage-picker-card:enabled')).toHaveCount(wave1Mages.length - 1)
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  await page.getByRole('button', { name: 'Choose Second Mage' }).click()
  await expect(page.locator('.mage-picker-card:enabled')).toHaveCount(wave1Mages.length - 1)
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  expect(await selectedMageName(page, 1)).not.toBe(await selectedMageName(page, 2))

  await firstTabs.getByRole('tab', { name: 'Wave 1' }).click()
  await expect(firstTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Choose First Mage' }).click()
  await expect(page.locator('.mage-picker-card:enabled')).toHaveCount(wave1Mages.length - 1)
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  const wave1Mage = await selectedMageName(page, 1)
  await firstTabs.getByRole('tab', { name: 'Wave 1' }).click()
  await expect(firstMage).not.toHaveText(wave1Mage)

  await secondTabs.getByRole('tab', { name: 'Wave 1' }).click()
  await expect(secondTabs.getByRole('tab', { name: 'Wave 1' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Choose Second Mage' }).click()
  await expect(page.locator('.mage-picker-card:enabled')).toHaveCount(wave1Mages.length - 1)
  await page.getByRole('button', { name: 'Close Mage picker' }).click()
  expect(await selectedMageName(page, 1)).not.toBe(await selectedMageName(page, 2))
})

test('Setup uses three columns, a visual market grid, and vertical scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('.setup-mage-column .mat-preview-button--mage')).toHaveCount(2)
  await expect(page.locator('.setup-nemesis-column .mat-preview-button--nemesis')).toHaveCount(1)
  await expect(page.locator('.market-slot-grid')).toHaveCount(1)
  await expect(page.locator('.market-slot-grid img')).toHaveCount(9)
  await expect(page.locator('.market-slot-name, .market-slot-cost, .market-slot-label')).toHaveCount(0)
  await expect(page.getByLabel('Market Setup Template')).toHaveText('Template One')
  await expect(page.getByLabel('Market Setup Template')).toHaveAttribute('aria-expanded', 'false')
  const toolbar = await page.locator('.market-setup-toolbar').evaluate(element => {
    const title = element.querySelector('h2')!.getBoundingClientRect()
    const select = element.querySelector('.setup-preview-select__trigger')!.getBoundingClientRect()
    const refresh = element.querySelector('button[aria-label="Refresh semi-random market"]')!.getBoundingClientRect()
    return {
      titleRight: title.right,
      selectLeft: select.left,
      selectRight: select.right,
      refreshLeft: refresh.left,
      selectHeight: select.height,
      refreshHeight: refresh.height,
    }
  })
  expect(toolbar.selectLeft).toBeGreaterThanOrEqual(toolbar.titleRight)
  expect(toolbar.refreshLeft).toBeGreaterThanOrEqual(toolbar.selectRight)
  expect(Math.abs(toolbar.selectHeight - toolbar.refreshHeight)).toBeLessThanOrEqual(1)
  const layout = await page.locator('.setup-layout').evaluate(element => {
    const style = getComputedStyle(element)
    const setup = element.closest('.setup')!
    return { columns: style.gridTemplateColumns.split(' ').length, scrollable: setup.scrollHeight > setup.clientHeight }
  })
  expect(layout.columns).toBe(3)
  expect(layout.scrollable).toBeTruthy()
})


test('Setup pickers expose every visible Wave 1 Mage and Nemesis and no Season 9 entries', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  const firstTabs = page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' })
  await expect(firstTabs.getByRole('tab', { name: 'Wave 9' })).toHaveCount(0)
  await firstTabs.getByRole('tab', { name: 'Wave 1' }).click()
  await page.getByRole('button', { name: 'Choose First Mage' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose Player 1 Mage' })).toBeVisible()
  await expect(page.locator('.mage-picker-card')).toHaveCount(wave1Mages.length)
  const labels = await page.locator('.mage-picker-card').evaluateAll(cards =>
    cards.map(card => card.getAttribute('aria-label')))
  expect(labels.sort()).toEqual(wave1Mages.map(mage => `Choose ${displayMageName(mage.type)} Mage`).sort())
  await page.getByRole('button', { name: 'Close Mage picker' }).click()

  await page.getByRole('button', { name: 'Choose Nemesis' }).click()
  const nemesisPicker = page.getByRole('dialog', { name: 'Choose Nemesis' })
  await expect(nemesisPicker).toBeVisible()
  await expect(nemesisPicker.getByRole('tab', { name: 'Wave 9', exact: true })).toHaveCount(0)
  await nemesisPicker.getByRole('tab', { name: 'Wave 1', exact: true }).click()
  await expect(page.locator('.nemesis-picker-card')).toHaveCount(wave1Nemeses.length)
  const nemesisLabels = await page.locator('.nemesis-picker-card').evaluateAll(cards =>
    cards.map(card => card.getAttribute('aria-label')))
  expect(nemesisLabels.sort()).toEqual(wave1Nemeses.map(nemesis => `Choose ${nemesis.name} Nemesis`).sort())
})

test('Market expansion labels are provided in English and Chinese', () => {
  expect(en['setup.expansion.wave1_depths']).toBe('Wave 1 · The Depths')
  expect(en['setup.expansion.wave1_nameless']).toBe('Wave 1 · The Nameless')
  expect(zh['setup.expansion.wave1_depths']).toBe('第 1 波 · 地底深处')
  expect(zh['setup.expansion.wave1_nameless']).toBe('第 1 波 · 不可名状')
  const baseEn = 'Wave 1 · Base Game'
  const baseZh = '第 1 波 · 基础版'
  expect(setupFiltersEn['setupFilters.marketExpansionMissingSlots']({ base: baseEn })).toContain('Template One')
  expect(setupFiltersEn['setupFilters.marketExpansionMissingSlots']({ base: baseEn })).toContain(baseEn)
  expect(setupFiltersZh['setupFilters.marketExpansionMissingSlots']({ base: baseZh })).toContain('模板一')
  expect(setupFiltersZh['setupFilters.marketExpansionMissingSlots']({ base: baseZh })).toContain(baseZh)
  expect(setupFiltersEn['setupFilters.marketExpansionNoSets']({ base: baseEn })).toContain(baseEn)
  expect(setupFiltersZh['setupFilters.marketExpansionNoSets']({ base: baseZh })).toContain(baseZh)
})

test('Setup market expansion toggles restrict slots, picker and rerolls', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await setMarketExpansions(page, ['wave1', 'wave1_depths'])

  const wave1 = page.locator('[data-market-expansion="wave1"]')
  const depths = page.locator('[data-market-expansion="wave1_depths"]')
  await expect(wave1).toBeChecked()
  await expect(depths).toBeChecked()
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Market expansions', exact: true })).toBeVisible()

  const slotsBefore = await page.evaluate(async () =>
    [...(await import('/src/game/useGame.ts')).useGame().state.marketSlots])
  const depthsSpell = Object.values(ALL_MARKET_CARDS)
    .find(card => card.set === 'wave1_depths' && card.type === 'spell' && !slotsBefore.includes(card.id))!
  expect(depthsSpell).toBeTruthy()
  await page.locator('.market-slot-card').nth(5).click()
  await page.getByRole('tablist', { name: 'Market Card Wave' }).getByRole('tab', { name: 'Wave 1' }).click()
  const depthsCard = page.locator('.market-picker-card').filter({ has: page.locator(`img[alt="${depthsSpell.name}"]`) })
  await expect(depthsCard).toBeEnabled()
  await depthsCard.click()
  await page.getByRole('button', { name: 'Close market card picker' }).click()

  await depths.uncheck()
  await expect(depths).not.toBeChecked()
  await expect(wave1).toBeChecked()
  await expect(wave1).toBeEnabled()
  const allSlotsFromSet = async (set: string) => {
    const ids = await displayedMarketSlotIds(page)
    return ids.length === 9 && new Set(ids).size === 9 && ids.every(id => ALL_MARKET_CARDS[id]?.set === set)
  }
  await expect.poll(() => allSlotsFromSet('wave1')).toBe(true)

  await page.locator('.market-slot-card').nth(5).click()
  const pickerTabs = page.getByRole('tablist', { name: 'Market Card Wave' })
  await expect(pickerTabs.getByRole('tab')).toHaveCount(1)
  await expect(pickerTabs.getByRole('tab', { name: 'Wave 9', exact: true })).toHaveCount(0)
  const pickerAlts = await page.locator('.market-picker-card img').evaluateAll(images =>
    images.map(image => image.getAttribute('alt') ?? ''))
  expect(pickerAlts.length).toBeGreaterThan(0)
  expect(pickerAlts).not.toContain(depthsSpell.name)
  await page.getByRole('button', { name: 'Close market card picker' }).click()

  await page.getByRole('button', { name: 'Refresh semi-random market' }).click()
  await expect.poll(() => allSlotsFromSet('wave1')).toBe(true)
  await expect(wave1).toBeEnabled()

  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.market-grid .pile img')).toHaveCount(9)
  await page.keyboard.press('Control+d')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const saved = JSON.parse(await page.locator('.debug-panel textarea').inputValue())
  expect(saved.game.market.piles.every((pile: { cardId: string }) => ALL_MARKET_CARDS[pile.cardId]?.set === 'wave1')).toBe(true)
  expect(saved.game.scenario.marketSetup.sets).toEqual(['wave1'])
})

test('Solo Setup can turn off the only enabled expansion without silently adding hidden or other sets', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('combobox', { name: 'Player count', exact: true }).selectOption('1')
  await setMarketExpansions(page, ['wave1'])

  const wave1 = page.locator('[data-market-expansion="wave1"]')
  const start = page.getByRole('button', { name: 'Start Game', exact: true })
  const refresh = page.getByRole('button', { name: 'Refresh semi-random market', exact: true })
  await expect(wave1).toBeChecked()
  await expect(wave1).toBeEnabled()
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)
  await expect.poll(async () => {
    const ids = await displayedMarketSlotIds(page)
    return ids.length === 9 && new Set(ids).size === 9 && ids.every(id => ALL_MARKET_CARDS[id]?.set === 'wave1')
  }).toBe(true)

  await wave1.uncheck()
  await expect(wave1).not.toBeChecked()
  await expect(wave1).toBeEnabled()
  for (const set of VISIBLE_MARKET_SETS) {
    const input = page.locator(`[data-market-expansion="${set}"]`)
    await expect(input).not.toBeChecked()
    await expect(input).toBeEnabled()
  }
  const alert = page.getByRole('status').filter({ hasText: /Select Wave 1 · Base Game/ })
  await expect(alert).toBeVisible()
  await expect(start).toBeDisabled()
  await expect(refresh).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Apply seed', exact: true })).toBeDisabled()
  await expect(page.locator('.market-slot-grid img')).toHaveCount(0)
  await expect(page.locator('.market-slot-card:disabled')).toHaveCount(9)
  const emptyState = await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return { slots: [...state.marketSlots], sets: [...state.marketSets] }
  })
  expect(emptyState).toEqual({ slots: Array(9).fill(''), sets: [] })

  await wave1.check()
  await expect(wave1).toBeChecked()
  await expect(alert).toHaveCount(0)
  await expect(start).toBeEnabled()
  await expect(refresh).toBeEnabled()
  await expect.poll(async () => {
    const ids = await displayedMarketSlotIds(page)
    return ids.length === 9 && new Set(ids).size === 9 && ids.every(id => ALL_MARKET_CARDS[id]?.set === 'wave1')
  }).toBe(true)
})

test('Setup blocks Start and market random when enabled expansions cannot fill Template One', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await setMarketExpansions(page, ['wave1_depths'])

  const depths = page.locator('[data-market-expansion="wave1_depths"]')
  const start = page.getByRole('button', { name: 'Start Game', exact: true })
  const refresh = page.getByRole('button', { name: 'Refresh semi-random market', exact: true })
  await expect(depths).toBeChecked()
  await expect(depths).toBeEnabled()
  const alert = page.getByRole('status').filter({ hasText: /cannot fill all nine Template One market slots.*Wave 1 · Base Game/ })
  await expect(alert).toBeVisible()
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(page.getByRole('status').filter({ hasText: /模板一的九个市场槽位.*第 1 波 · 基础版/ })).toBeVisible()
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(alert).toBeVisible()
  await expect(start).toBeDisabled()
  await expect(refresh).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Apply seed', exact: true })).toBeDisabled()

  const before = await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return { seed: state.setupSeed, slots: [...state.marketSlots], sets: [...state.marketSets] }
  })
  expect(before.sets).toEqual(['wave1_depths'])
  expect(before.slots.every(id => id === '' || ALL_MARKET_CARDS[id]?.set === 'wave1_depths')).toBe(true)
  expect(before.slots.some(id => id !== '' && ALL_MARKET_CARDS[id]?.set === 'wave9')).toBe(false)
  await page.locator('.market-slot-grid .market-slot-card').first().click({ force: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const after = await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return { seed: state.setupSeed, slots: [...state.marketSlots], sets: [...state.marketSets] }
  })
  expect(after).toEqual(before)

  await page.locator('[data-market-expansion="wave1"]').check()
  await expect(alert).toHaveCount(0)
  await expect(start).toBeEnabled()
  await expect(refresh).toBeEnabled()
})

test('Setup market filters persist in saves and reset for a new game', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await setMarketExpansions(page, ['wave1'])
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.market-grid .pile img')).toHaveCount(9)
  await page.keyboard.press('Control+d')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const saved = JSON.parse(await page.locator('.debug-panel textarea').inputValue())
  expect(saved.game.scenario.marketSetup.sets).toEqual(['wave1'])
  const pileIds = saved.game.market.piles.map((pile: { cardId: string }) => pile.cardId)
  expect(new Set(pileIds).size).toBe(9)
  expect(pileIds.every((id: string) => ALL_MARKET_CARDS[id]?.set === 'wave1')).toBe(true)

  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await page.locator('.main-menu__save-load').first().click()
  await expect(page.locator('.phase')).toBeVisible()
  await expect.poll(async () => page.evaluate(async () =>
    (await import('/src/game/useGame.ts')).useGame().state.game?.scenario.marketSetup.sets?.join(',') ?? '')).toBe('wave1')
  const restored = await page.evaluate(async () => {
    const game = (await import('/src/game/useGame.ts')).useGame().state.game
    return {
      nemesis: game?.nemesis.type,
      sets: game?.scenario.marketSetup.sets,
      piles: game?.market.piles.map(pile => pile.cardId),
    }
  })
  expect(restored.sets).toEqual(['wave1'])
  expect(restored.piles?.every(id => ALL_MARKET_CARDS[id]?.set === 'wave1')).toBe(true)

  await page.locator('[data-exit-open]').click()
  await expect(page.getByRole('heading', { name: 'Exit Game?' })).toBeVisible()
  await page.getByRole('button', { name: 'Return to Main Menu' }).click()
  await page.getByRole('button', { name: /Start New Game/ }).click()
  await expect(page.getByRole('group', { name: 'Market expansions', exact: true })).toBeVisible()
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)
  for (const set of VISIBLE_MARKET_SETS) {
    const input = page.locator(`[data-market-expansion="${set}"]`)
    await expect(input).toBeChecked()
    await expect(input).toBeEnabled()
  }
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeEnabled()
  await expect(page.locator('.market-slot-grid img')).toHaveCount(9)
})


test('New Wave 1 market expansions are ordered, labelled, grouped, and guarded', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await expect(page.getByRole('group', { name: 'Market expansions', exact: true })).toBeVisible()
  const expansionInputs = page.locator('[data-market-expansion]')
  await expect(expansionInputs).toHaveCount(3)
  const sets = await expansionInputs.evaluateAll(inputs =>
    inputs.map(input => input.getAttribute('data-market-expansion')))
  expect(sets).toEqual(['wave1', 'wave1_depths', 'wave1_nameless'])
  for (const set of sets) await expect(page.locator(`[data-market-expansion="${set}"]`)).toBeChecked()
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)

  const depthsToggle = page.locator('[data-market-expansion="wave1_depths"]')
  const namelessToggle = page.locator('[data-market-expansion="wave1_nameless"]')
  const depthsLabel = page.locator('.market-expansion-toggle').filter({ has: depthsToggle })
  const namelessLabel = page.locator('.market-expansion-toggle').filter({ has: namelessToggle })
  await expect(depthsLabel).toContainText('Wave 1 · The Depths')
  await expect(depthsLabel.locator('.market-expansion-toggle__count')).toHaveText('8')
  await expect(namelessLabel).toContainText('Wave 1 · The Nameless')
  await expect(namelessLabel.locator('.market-expansion-toggle__count')).toHaveText('7')

  const depthsCard = Object.values(ALL_MARKET_CARDS).find(card => card.set === 'wave1_depths' && !card.setupOnlyNemesisSupplyFor)
  expect(depthsCard).toBeTruthy()
  const slotIndex = depthsCard!.type === 'gem' ? 0 : depthsCard!.type === 'relic' ? 3 : 5
  await page.locator('.market-slot-card').nth(slotIndex).click()
  const pickerTabs = page.getByRole('tablist', { name: 'Market Card Wave' })
  await expect(pickerTabs.getByRole('tab', { name: 'Wave 1', exact: true })).toBeVisible()
  await pickerTabs.getByRole('tab', { name: 'Wave 1', exact: true }).click()
  const depthsPickerCard = page.locator('.market-picker-card').filter({ has: page.locator(`img[alt="${depthsCard!.name}"]`) }).first()
  await expect(depthsPickerCard).toBeVisible()
  await page.getByRole('button', { name: 'Close market card picker' }).click()

  await setMarketExpansions(page, ['wave1', 'wave1_depths'])
  const wave1Toggle = page.locator('[data-market-expansion="wave1"]')
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)
  await expect(namelessToggle).not.toBeChecked()
  await expect(wave1Toggle).toBeEnabled()
  await expect(depthsToggle).toBeEnabled()
  await expect(page.getByRole('status').filter({ hasText: /Template One market slots/ })).toHaveCount(0)

  await wave1Toggle.uncheck()
  await expect(wave1Toggle).not.toBeChecked()
  await expect(wave1Toggle).toBeEnabled()
  await expect(depthsToggle).toBeChecked()
  await expect(page.getByRole('status').filter({ hasText: /Template One market slots.*Wave 1 · Base Game/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeDisabled()
  const partialSlots = await page.evaluate(async () =>
    [...(await import('/src/game/useGame.ts')).useGame().state.marketSlots])
  expect(partialSlots.every(id => id === '' || ALL_MARKET_CARDS[id]?.set === 'wave1_depths')).toBe(true)

  await wave1Toggle.check()
  await expect(wave1Toggle).toBeChecked()
  await expect(page.getByRole('status').filter({ hasText: /Template One market slots/ })).toHaveCount(0)

  await page.goto('/?lang=zh')
  await page.reload()
  const zhDepthsLabel = page.locator('.market-expansion-toggle').filter({ has: page.locator('[data-market-expansion="wave1_depths"]') })
  const zhNamelessLabel = page.locator('.market-expansion-toggle').filter({ has: page.locator('[data-market-expansion="wave1_nameless"]') })
  await expect(zhDepthsLabel).toContainText('地底深处')
  await expect(zhDepthsLabel.locator('.market-expansion-toggle__count')).toHaveText('8')
  await expect(zhNamelessLabel).toContainText('不可名状')
  await expect(zhNamelessLabel.locator('.market-expansion-toggle__count')).toHaveText('7')
})

test('Setup offers only the visible Season 1 Crooked Mask and hides hidden-season Nemeses', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('button', { name: 'Choose Nemesis', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Choose Nemesis', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('tab', { name: 'Wave 9', exact: true })).toHaveCount(0)
  await dialog.getByRole('tab', { name: 'Wave 1', exact: true }).click()
  await expect(dialog.locator('.nemesis-picker-card')).toHaveCount(7)
  await expect(dialog.locator('[data-nemesis-type="crooked_mask_core"]')).toHaveCount(1)
  await expect(dialog.locator('[data-nemesis-type="crooked_mask"]')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Choose Crooked Mask Nemesis', exact: true })).toHaveCount(1)

  const crookedMaskOption = dialog.getByRole('button', { name: 'Choose Crooked Mask Nemesis', exact: true })
  if (!(await crookedMaskOption.evaluate(element => element.classList.contains('selected')))) {
    await crookedMaskOption.click()
  }
  await expect(page.getByRole('status', { name: 'Nemesis', exact: true })).toHaveText('Crooked Mask')
  expect(await page.evaluate(async () =>
    (await import('/src/game/useGame.ts')).useGame().state.nemesisType)).toBe('crooked_mask_core')
  await dialog.getByRole('button', { name: 'Close Nemesis picker', exact: true }).click()

  const visibleNemesisTypes = new Set(VISIBLE_NEMESES.map(nemesis => nemesis.type))
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.evaluate((value) => { Math.random = () => value }, (attempt * 0.083 + 0.01) % 1)
    await page.getByRole('button', { name: 'Randomize Nemesis', exact: true }).click()
    const picked = await page.evaluate(async () =>
      (await import('/src/game/useGame.ts')).useGame().state.nemesisType)
    expect(visibleNemesisTypes.has(picked)).toBe(true)
    expect(['crooked_mask', 'oracle_of_filth', 'the_timeless', 'twice_dead_prophet', 'the_terror_in_brass'])
      .not.toContain(picked)
  }

  await page.evaluate(() => { Math.random = () => 0.9 })
  await page.getByRole('group', { name: 'Nemesis Wave Tabs', exact: true })
    .getByRole('button', { name: 'Wave 1', exact: true }).click()
  const pickedOnWave = await page.evaluate(async () =>
    (await import('/src/game/useGame.ts')).useGame().state.nemesisType)
  expect(visibleNemesisTypes.has(pickedOnWave)).toBe(true)
})

test('Legacy Crooked Mask saves remain loadable after hiding the old printing from Setup', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.evaluate(async () => {
    const { newGame } = await import('/src/game/useGame.ts')
    newGame('jian', 'brama', 'crooked_mask_core', 'standard')
  })
  await expect.poll(async () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]').length)).toBeGreaterThan(0)

  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await page.locator('.main-menu__save-load').first().click()
  await expect.poll(async () => page.evaluate(async () => {
    const game = (await import('/src/game/useGame.ts')).useGame().state.game
    return game?.nemesis.type ?? ''
  })).toBe('crooked_mask_core')
  const corruptionDeckSize = await page.evaluate(async () => {
    const game = (await import('/src/game/useGame.ts')).useGame().state.game
    return game?.nemesis.corruptionDeck?.length ?? 0
  })
  expect(corruptionDeckSize).toBeGreaterThan(0)
})
