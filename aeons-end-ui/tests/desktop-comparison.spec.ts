import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'

const VIEWPORTS = [
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
] as const

type Viewport = (typeof VIEWPORTS)[number]

type ElementAudit = {
  clipped: string[]
  outsideViewport: string[]
}

async function openSetup(page: Page, viewport: Viewport): Promise<void> {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await expect(page.locator('.setup')).toBeVisible()
}

async function waitForImages(page: Page): Promise<void> {
  await page.waitForFunction(() => [...document.images].every(image => image.complete))
}

async function clearStartupInterrupts(page: Page): Promise<void> {
  let quietChecks = 0
  for (let attempt = 0; attempt < 30; attempt++) {
    const shield = page.locator('.turn-transition-shield')
    if (await shield.isVisible().catch(() => false)) {
      await expect(shield).toBeHidden({ timeout: 5000 })
      quietChecks = 0
      continue
    }
    const flight = page.locator('.nemesis-draw-flight-scene')
    if (await flight.isVisible().catch(() => false)) {
      await expect(flight).toHaveCount(0, { timeout: 5000 })
      quietChecks = 0
      continue
    }
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    if (await reveal.isVisible().catch(() => false)) {
      await reveal.click({ position: { x: 12, y: 12 } })
      quietChecks = 0
      continue
    }
    await page.waitForTimeout(100)
    if (++quietChecks >= 2) return
  }
}

async function startDesktopGame(page: Page, viewport: Viewport): Promise<void> {
  await openSetup(page, viewport)
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await clearStartupInterrupts(page)
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
}

async function applyDebugState(page: Page, update: (debugState: any) => void): Promise<void> {
  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await expect(stateField).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  update(debugState)
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)', exact: true }).click()
}

async function auditElements(page: Page, selectors: string[], checkVertical = false): Promise<ElementAudit> {
  return page.evaluate(({ selectors, checkVertical }) => {
    const clipped: string[] = []
    const outsideViewport: string[] = []
    const describe = (element: HTMLElement) => {
      const text = (element.innerText || element.getAttribute('aria-label') || '')
        .trim().replace(/\s+/g, ' ').slice(0, 48)
      const classes = typeof element.className === 'string'
        ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
        : ''
      return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${classes ? `.${classes}` : ''} "${text}"`
    }
    for (const selector of selectors) {
      for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
        const style = getComputedStyle(element)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const rect = element.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        if (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1) {
          clipped.push(`${describe(element)} (${element.scrollWidth}x${element.scrollHeight} vs ${element.clientWidth}x${element.clientHeight})`)
        }
        const outsideHorizontally = rect.left < -1 || rect.right > window.innerWidth + 1
        const outsideVertically = rect.top < -1 || rect.bottom > window.innerHeight + 1
        if (outsideHorizontally || (checkVertical && outsideVertically)) {
          outsideViewport.push(`${describe(element)} [${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}]`)
        }
      }
    }
    return { clipped, outsideViewport }
  }, { selectors, checkVertical })
}

async function boxMetrics(locator: Locator) {
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      scrollWidth: element.scrollWidth,
      scrollHeight: element.scrollHeight,
      clientWidth: element.clientWidth,
      clientHeight: element.clientHeight,
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      documentScrollWidth: document.documentElement.scrollWidth,
    }
  })
}

function expectInsideViewport(metrics: Awaited<ReturnType<typeof boxMetrics>>): void {
  expect(metrics.left).toBeGreaterThanOrEqual(-1)
  expect(metrics.top).toBeGreaterThanOrEqual(-1)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1)
}

async function saveScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await waitForImages(page)
  await page.screenshot({ path: testInfo.outputPath(name), animations: 'disabled' })
}

async function expectFullyReachable(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(-1)
  expect(box!.y).toBeGreaterThanOrEqual(-1)
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
  const className = await locator.evaluate(element => element.classList[0] ?? '')
  const hittable = await page.evaluate(({ x, y, className }) => {
    const hit = document.elementFromPoint(x, y)
    return !!hit && (className ? !!hit.closest(`.${className}`) : true)
  }, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, className })
  expect(hittable).toBe(true)
}

for (const viewport of VIEWPORTS) {
  test.describe(`desktop comparison ${viewport.name}`, () => {
    test('setup screen keeps content reachable and text untruncated', async ({ page }, testInfo) => {
      await openSetup(page, viewport)
      await waitForImages(page)

      const setupMetrics = await page.evaluate(() => {
        const setup = document.querySelector<HTMLElement>('.setup')!
        const style = getComputedStyle(setup)
        return {
          documentScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          setupScrollWidth: setup.scrollWidth,
          setupClientWidth: setup.clientWidth,
          overflowX: style.overflowX,
          overflowY: style.overflowY,
        }
      })
      expect(setupMetrics.documentScrollWidth).toBeLessThanOrEqual(setupMetrics.viewportWidth + 1)
      expect(setupMetrics.setupScrollWidth).toBeLessThanOrEqual(setupMetrics.setupClientWidth + 1)
      expect(setupMetrics.overflowX).not.toBe('visible')
      expect(['auto', 'scroll']).toContain(setupMetrics.overflowY)

      const setupAudit = await auditElements(page, [
        '.setup-header h1',
        '.setup-header p',
        '.setup-party-controls label',
        '.setup-party-controls select',
        '.setup-field-label',
        '.setup .wave-tabs button',
        '.setup-selected-name',
        '.setup-random-button',
        '.setup-difficulty-toggle',
        '.setup-preview-select__trigger',
        '.setup .market-setup h2',
        '.setup .setup-hint',
        '.setup-seed label',
        '.setup-seed input',
        '.setup-seed button',
        '.setup-start-button',
        '.setup-back-button',
      ])
      expect(setupAudit.clipped).toEqual([])
      expect(setupAudit.outsideViewport).toEqual([])

      await saveScreenshot(page, testInfo, `setup-${viewport.name}.png`)

      const startButton = page.getByRole('button', { name: 'Start Game', exact: true })
      await expectFullyReachable(page, startButton)
      const footerAudit = await auditElements(page, [
        '.setup-start-row .setup-seed label',
        '.setup-start-row .setup-seed input',
        '.setup-start-row .setup-seed button',
        '.setup-start-button',
      ], true)
      expect(footerAudit.clipped).toEqual([])
      expect(footerAudit.outsideViewport).toEqual([])

      await page.getByRole('button', { name: 'Choose First Mage', exact: true }).click()
      const picker = page.locator('.setup-mage-picker')
      await expect(picker).toBeVisible()
      await waitForImages(page)

      const pickerMetrics = await boxMetrics(picker)
      expectInsideViewport(pickerMetrics)
      expect(pickerMetrics.scrollWidth).toBeLessThanOrEqual(pickerMetrics.clientWidth + 1)
      expect(['auto', 'scroll']).toContain(pickerMetrics.overflowY)

      const pickerAudit = await auditElements(page, [
        '.setup-mage-picker h2',
        '.setup-picker-hint',
        '.setup-mage-picker .mage-picker-wave-tabs button',
        '.setup-mage-picker .modal-close-button',
      ])
      expect(pickerAudit.clipped).toEqual([])
      expect(pickerAudit.outsideViewport).toEqual([])

      await saveScreenshot(page, testInfo, `setup-mage-picker-${viewport.name}.png`)

      await picker.evaluate(element => { element.scrollTop = element.scrollHeight })
      const pickerBottom = await picker.evaluate(element => {
        const box = element.getBoundingClientRect()
        const cards = [...element.querySelectorAll<HTMLElement>('.mage-picker-card')]
        const last = cards[cards.length - 1]!.getBoundingClientRect()
        return {
          count: cards.length,
          withinPicker: last.top >= box.top - 1 && last.bottom <= box.bottom + 1,
          withinViewport: last.top >= -1 && last.bottom <= window.innerHeight + 1,
        }
      })
      expect(pickerBottom.count).toBeGreaterThan(0)
      expect(pickerBottom.withinPicker).toBe(true)
      expect(pickerBottom.withinViewport).toBe(true)
      await picker.evaluate(element => { element.scrollTop = 0 })

      await picker.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
      await expect(picker).toHaveCount(0)
    })

    test('in-game main buttons stay reachable without clipped text', async ({ page }, testInfo) => {
      await startDesktopGame(page, viewport)
      await waitForImages(page)

      const layout = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('.main-col')!
        const controls = document.querySelector<HTMLElement>('.controls')!
        const controlsRect = controls.getBoundingClientRect()
        return {
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          documentScrollWidth: document.documentElement.scrollWidth,
          mainScrollWidth: main.scrollWidth,
          mainClientWidth: main.clientWidth,
          mainScrollHeight: main.scrollHeight,
          mainClientHeight: main.clientHeight,
          mainOverflowX: getComputedStyle(main).overflowX,
          mainOverflowY: getComputedStyle(main).overflowY,
          controlsScrollWidth: controls.scrollWidth,
          controlsClientWidth: controls.clientWidth,
          controlsTop: controlsRect.top,
          controlsBottom: controlsRect.bottom,
        }
      })
      expect(layout.documentScrollWidth).toBeLessThanOrEqual(layout.viewportWidth + 1)
      expect(layout.mainScrollWidth).toBeLessThanOrEqual(layout.mainClientWidth + 1)
      expect(layout.mainOverflowX).not.toBe('visible')
      expect(['auto', 'scroll']).toContain(layout.mainOverflowY)
      expect(layout.controlsScrollWidth).toBeLessThanOrEqual(layout.controlsClientWidth + 1)
      expect(layout.controlsTop).toBeGreaterThanOrEqual(-1)
      expect(layout.controlsBottom).toBeLessThanOrEqual(layout.viewportHeight + 1)

      for (const name of ['Charge', 'Play All Gems', 'End Turn', 'Open game help']) {
        await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
      }
      expect(await page.locator('.breach .btns .btn:visible').count()).toBeGreaterThan(0)
      expect(await page.locator('.controls .btn:visible').count()).toBeGreaterThanOrEqual(5)

      const buttonAudit = await auditElements(page, [
        '.controls .btn',
        '.controls .utility-icon-button',
        '.controls .phase',
        '.controls .char-btn .cn',
        '.controls .char-btn .chp-status',
        '.controls .char-btn .cch',
        '.controls .char-btn .chand',
        '.breach .btns .btn',
      ], true)
      expect(buttonAudit.clipped).toEqual([])
      expect(buttonAudit.outsideViewport).toEqual([])

      await saveScreenshot(page, testInfo, `board-controls-${viewport.name}.png`)

      if (layout.mainScrollHeight > layout.mainClientHeight + 1) {
        const scrolled = await page.evaluate(() => {
          const main = document.querySelector<HTMLElement>('.main-col')!
          main.scrollTop = main.scrollHeight
          const controls = document.querySelector<HTMLElement>('.controls')!.getBoundingClientRect()
          return {
            scrollTop: main.scrollTop,
            controlsBottom: controls.bottom,
            viewportHeight: window.innerHeight,
          }
        })
        expect(scrolled.scrollTop).toBeGreaterThan(0)
        expect(scrolled.controlsBottom).toBeLessThanOrEqual(scrolled.viewportHeight + 1)
      }
    })

    test('pile modal keeps every card reachable and text untruncated', async ({ page }, testInfo) => {
      await startDesktopGame(page, viewport)
      await applyDebugState(page, debugState => {
        const game = debugState.game
        const player = game.players[0]
        player.deck = Array.from({ length: 36 }, () => 'crystal')
        player.deckInstanceIds = []
        debugState.selectedPlayer = player.id
        debugState.phase = 'main'
        game.currentTurn = player.id
        game.currentPhase = 'main'
        game.pendingDecision = null
        game.pendingEffect = null
        game.pendingNemesisDiscard = null
        game.nemesisResolution = null
      })

      await page.locator('.player-deck-pile').click()
      const modal = page.locator('.pile-modal')
      await expect(modal).toBeVisible()
      await expect(modal.locator('h3')).toContainText('Deck')
      await expect(modal.locator('.pile-card')).toHaveCount(36)
      await waitForImages(page)

      const metrics = await boxMetrics(modal)
      expectInsideViewport(metrics)
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
      expect(['auto', 'scroll']).toContain(metrics.overflowY)

      const modalAudit = await auditElements(page, [
        '.pile-modal h3',
        '.pile-modal h3 .muted',
        '.pile-modal .pile-row-label',
      ])
      expect(modalAudit.clipped).toEqual([])
      expect(modalAudit.outsideViewport).toEqual([])

      const closeButton = modal.getByRole('button', { name: 'Close pile viewer', exact: true })
      await expect(closeButton).toBeVisible()
      await expectFullyReachable(page, closeButton)

      await saveScreenshot(page, testInfo, `pile-modal-${viewport.name}.png`)

      const initialScroll = await modal.evaluate(element => ({
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }))
      await modal.evaluate(element => { element.scrollTop = element.scrollHeight })
      const bottomAudit = await modal.evaluate(element => {
        const box = element.getBoundingClientRect()
        const cards = [...element.querySelectorAll<HTMLElement>('.pile-card')]
        const last = cards[cards.length - 1]!.getBoundingClientRect()
        return {
          scrollTop: element.scrollTop,
          withinModal: last.top >= box.top - 1 && last.bottom <= box.bottom + 1,
          withinViewport: last.top >= -1 && last.bottom <= window.innerHeight + 1,
        }
      })
      if (initialScroll.scrollHeight > initialScroll.clientHeight + 1) {
        expect(bottomAudit.scrollTop).toBeGreaterThan(0)
      }
      expect(bottomAudit.withinModal).toBe(true)
      expect(bottomAudit.withinViewport).toBe(true)

      await modal.evaluate(element => { element.scrollTop = 0 })
      await closeButton.click()
      await expect(modal).toHaveCount(0)
    })

    test('divided damage player allocation stays readable', async ({ page }, testInfo) => {
      await startDesktopGame(page, viewport)
      await applyDebugState(page, debugState => {
        const game = debugState.game
        const [first, second] = game.players
        debugState.selectedPlayer = first.id
        debugState.phase = 'nemesis_main'
        game.currentTurn = 'nemesis'
        game.currentPhase = 'nemesis_main'
        game.pendingDecision = null
        game.pendingEffect = null
        game.pendingNemesisDiscard = null
        game.nemesisResolution = null
        const targets = [first, second].map(player => ({
          kind: 'player',
          id: `player:${player.id}`,
          playerId: player.id,
          label: player.mageType,
        }))
        game.pendingDecision = {
          id: 'desktop-player-divided-damage',
          prompt: 'Allocate 7 damage among the players',
          kind: 'allocate_divided_damage',
          sourceCardId: 'absorb',
          targets,
          total: 7,
        }
        game.pendingEffect = {
          sourceCardId: 'absorb',
          remainingEffects: [],
          awaiting: { kind: 'deal_damage_divided', amount: 7, target: 'all_players' },
          nemesisResume: true,
          dividedDamageAllocation: { total: 7, remaining: 7, target: 'all_players', amounts: {} },
        }
      })

      const modal = page.locator('.player-damage-allocation-modal')
      await expect(modal).toBeVisible()
      const buttons = modal.locator('.damage-target-choice')
      await expect(buttons).toHaveCount(2)
      const stat = modal.locator('.decision-footer .stat')
      const confirm = modal.locator('.decision-footer .btn.primary')
      await expect(stat).toHaveText('Assigned 0/7')
      await expect(confirm).toBeDisabled()

      await buttons.first().click()
      await expect(stat).toHaveText('Assigned 1/7')
      await buttons.first().click()
      await expect(stat).toHaveText('Assigned 2/7')
      await buttons.nth(1).click()
      await expect(stat).toHaveText('Assigned 3/7')
      await expect(buttons.first().locator('.damage-choice-assigned')).toHaveText('−2')
      await expect(buttons.nth(1).locator('.damage-choice-assigned')).toHaveText('−1')
      await expect(confirm).toBeDisabled()

      const metrics = await boxMetrics(modal)
      expectInsideViewport(metrics)
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
      expect(['auto', 'scroll']).toContain(metrics.overflowY)

      const modalAudit = await auditElements(page, [
        '.player-damage-allocation-modal h2',
        '.player-damage-allocation-modal .decision-hint',
        '.player-damage-allocation-modal .damage-choice-summary',
        '.player-damage-allocation-modal .damage-choice-amount',
        '.player-damage-allocation-modal .damage-choice-detail',
        '.player-damage-allocation-modal .damage-target-choice .cn',
        '.player-damage-allocation-modal .damage-target-choice .chp',
        '.player-damage-allocation-modal .damage-choice-assigned',
        '.player-damage-allocation-modal .decision-footer .stat',
        '.player-damage-allocation-modal .decision-footer .btn',
      ])
      expect(modalAudit.clipped).toEqual([])
      expect(modalAudit.outsideViewport).toEqual([])

      const badgesInsideModal = await modal.evaluate(element => {
        const box = element.getBoundingClientRect()
        return [...element.querySelectorAll<HTMLElement>('.damage-choice-assigned')].every(badge => {
          const rect = badge.getBoundingClientRect()
          return rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
            rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
        })
      })
      expect(badgesInsideModal).toBe(true)

      await saveScreenshot(page, testInfo, `damage-split-player-${viewport.name}.png`)

      await modal.evaluate(element => { element.scrollTop = element.scrollHeight })
      const confirmBox = await confirm.boundingBox()
      expect(confirmBox).not.toBeNull()
      expect(confirmBox!.x).toBeGreaterThanOrEqual(-1)
      expect(confirmBox!.y).toBeGreaterThanOrEqual(-1)
      expect(confirmBox!.x + confirmBox!.width).toBeLessThanOrEqual(viewport.width + 1)
      expect(confirmBox!.y + confirmBox!.height).toBeLessThanOrEqual(viewport.height + 1)
    })

    test('divided damage enemy allocation keeps prompt and badges readable', async ({ page }, testInfo) => {
      await startDesktopGame(page, viewport)
      await applyDebugState(page, debugState => {
        const game = debugState.game
        const player = game.players[0]
        debugState.selectedPlayer = player.id
        debugState.phase = 'casting'
        game.currentTurn = player.id
        game.currentPhase = 'casting'
        game.pendingDecision = null
        game.pendingEffect = null
        game.pendingNemesisDiscard = null
        game.nemesisResolution = null
        game.nemesis.hp = 70
        game.nemesis.playArea = [{
          instanceId: 'desktop-minion',
          cardId: 'haze_spewer',
          cardType: 'minion',
          placedAt: 123456,
          lifeTokens: 5,
          enteredOnNemesisTurn: 0,
        }]
        player.pulseTokens = 0
        for (const breach of player.breaches) {
          breach.prepSpells = []
          breach.preppedThisTurn = []
          breach.preppedSpellFaceDown = []
          breach.preppedSpellInstanceIds = []
        }
        const breach = player.breaches[0]
        breach.opened = true
        breach.prepSpells = ['frostfire_maelstrom']
        breach.preppedThisTurn = [false]
        breach.preppedSpellFaceDown = [false]
        breach.preppedSpellInstanceIds = ['desktop-frostfire']
      })

      await page.locator('.breach[data-breach-index="1"] .breach-spell-card-frame').click()
      const prompt = page.locator('.centered-decision-modal')
      await expect(prompt).toBeVisible()
      const promptHint = prompt.locator('.decision-hint')
      await expect(promptHint).toContainText('Damage assigned: 2/2.')

      const minion = page.locator('.nemesis-play-card[data-damage-target="minion:123456"]')
      await expect(minion).toBeVisible()
      const minionBadge = minion.locator('.damage-allocation-badge')
      const nemesisBadge = page.locator('.nemesis-mat-wrap .damage-allocation-badge')
      await expect(minionBadge).toHaveText('−2')
      await expect(nemesisBadge).toHaveCount(0)

      await minion.click({ button: 'right' })
      await expect(promptHint).toContainText('Damage assigned: 1/2.')
      await expect(minionBadge).toHaveText('−1')
      await expect(nemesisBadge).toHaveCount(0)

      await page.locator('.nemesis-mat-wrap').click()
      await expect(promptHint).toContainText('Damage assigned: 2/2.')
      await expect(minionBadge).toHaveText('−1')
      await expect(nemesisBadge).toHaveText('−1')

      const metrics = await boxMetrics(prompt)
      expectInsideViewport(metrics)
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)

      const promptAudit = await auditElements(page, [
        '.centered-decision-modal h2',
        '.centered-decision-modal .decision-hint',
      ])
      expect(promptAudit.clipped).toEqual([])
      expect(promptAudit.outsideViewport).toEqual([])

      const badgeAudit = await page.evaluate(() => {
        const viewportWidth = window.innerWidth
        const viewportHeight = window.innerHeight
        return [...document.querySelectorAll<HTMLElement>('.damage-allocation-badge')].map(badge => {
          const rect = badge.getBoundingClientRect()
          const host = badge.closest<HTMLElement>('.nemesis-mat-wrap, .nemesis-play-card')
          const hostRect = host?.getBoundingClientRect()
          return {
            text: badge.textContent?.trim() ?? '',
            clipped: badge.scrollWidth > badge.clientWidth + 1 || badge.scrollHeight > badge.clientHeight + 1,
            withinViewport: rect.left >= -1 && rect.top >= -1 &&
              rect.right <= viewportWidth + 1 && rect.bottom <= viewportHeight + 1,
            withinHost: !hostRect || (rect.left >= hostRect.left - 1 && rect.right <= hostRect.right + 1 &&
              rect.top >= hostRect.top - 1 && rect.bottom <= hostRect.bottom + 1),
          }
        })
      })
      expect(badgeAudit).toHaveLength(2)
      for (const badge of badgeAudit) {
        expect(badge.text).toBe('−1')
        expect(badge.clipped).toBe(false)
        expect(badge.withinViewport).toBe(true)
        expect(badge.withinHost).toBe(true)
      }

      await saveScreenshot(page, testInfo, `damage-split-enemy-${viewport.name}.png`)
    })
  })
}
