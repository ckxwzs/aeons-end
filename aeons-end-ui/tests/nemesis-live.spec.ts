import { expect, test, type Locator, type Page } from '@playwright/test'

type NemesisStateMutator = (game: any) => void

const LIVE_CASES: Array<{
  type: string
  mechanic: string
  expected: string[]
  mutate?: NemesisStateMutator
  hasTrack?: boolean
}> = [
  {
    type: 'rageborne',
    mechanic: 'rageborne',
    expected: ['Fury & Strike', 'Fury 2 / 4', 'Unleash adds 1 Fury → 3 / 4', 'No Strike yet'],
    mutate: game => { game.nemesis.counters = { fury: 2 } },
  },
  {
    type: 'prince_of_gluttons',
    mechanic: 'gluttons',
    expected: ['Devour', 'Devoured pile 2', 'Next Unleash Devours 3', 'no shortfall damage'],
    mutate: game => { game.nemesis.strikeDeck = ['vriswood_amber', 'diamond_cluster'] },
  },
  {
    type: 'crooked_mask',
    mechanic: 'corruption',
    expected: ['Corruption', 'Corruption deck 2', 'Corruptions held by players', 'shuffles their discard'],
    mutate: game => { game.nemesis.corruptionDeck = ['blind_abandon', 'contagion'] },
  },
  {
    type: 'oracle_of_filth',
    mechanic: 'oracle',
    expected: ['Pupil & Vortex', 'Pupil of Oblivion life 6', 'gives the Pupil +4 life → 10', 'At 13+ life', 'Only Vortex Blast'],
    mutate: game => {
      game.nemesis.playArea = [{
        cardId: 'pupil_of_oblivion', cardType: 'minion', placedAt: 9, lifeTokens: 6, maxLifeTokens: 6,
        instanceId: 'pupil-live',
      }]
      game.nemesis.strikeDeck = ['wave9_crystal', 'wave9_crystal']
      game.nemesis.strikeDiscard = []
    },
  },
  {
    type: 'the_timeless',
    mechanic: 'timeless',
    expected: ['Finality tokens', 'Nemesis tokens 2 / 3', 'Unleash adds 1 token → 3 / 3', 'summon a Finality'],
    mutate: game => {
      game.nemesis.counters = { nemesis: 2 }
      game.nemesis.strikeDeck = ['vriswood_amber']
      game.nemesis.strikeDiscard = ['finality', 'finality']
    },
  },
  {
    type: 'twice_dead_prophet',
    mechanic: 'prophet',
    expected: ['Prophecy tokens', 'Nemesis tokens 5 / 6', 'Unleash heals 2 and adds 1 token → 6 / 6', 'Top Prophecy'],
    mutate: game => {
      game.nemesis.counters = { nemesis: 5 }
      game.nemesis.strikeDeck = ['finality']
      game.nemesis.strikeDiscard = []
    },
  },
  {
    type: 'the_terror_in_brass',
    mechanic: 'terror',
    expected: ['Armor & Worldsplitter', 'Armor covered 1 / 5', 'Damage capped at 1', 'Worldsplitter 3 / 6', 'Armor · 3 Aether (have 3)'],
    hasTrack: true,
    mutate: game => {
      game.players[0].aetherTokens = 3
      game.nemesis.subBoardTokens = [
        { instanceId: 'a-1', tokenId: 'nemesis', regionId: 'a1' },
        { instanceId: 'w-1', tokenId: 'terror', regionId: 'w3' },
      ]
    },
  },
  {
    type: 'carapace_queen',
    mechanic: 'queen',
    expected: ['Husk Track & Swarm', 'Husks 9 / 15', 'Next Unleash: 9 + 2 → 11 husks', 'If a Swarm card is played now (7–10): Gravehold suffers 5 damage', 'Split damage'],
    hasTrack: true,
    mutate: game => {
      game.nemesis.subBoardTokens = Array.from({ length: 9 }, (_, index) => ({
        instanceId: `q-${index}`, tokenId: 'husk', regionId: `h${index + 1}`, lifeTokens: 1, maxLifeTokens: 1,
      }))
    },
  },
  {
    type: 'horde_crone',
    mechanic: 'horde',
    expected: ['Trogg horde', 'Troggs in play 1', 'Trogg life 2', 'Next Unleash draws Orp', 'Orp (2/3/4+)'],
    mutate: game => {
      game.nemesis.playArea = [{
        cardId: 'orp', cardType: 'minion', placedAt: 9, lifeTokens: 2, minionTag: 'orp', instanceId: 'orp-live',
      }]
      game.nemesis.strikeDeck = ['orp', 'yud', 'zom']
      game.nemesis.strikeDiscard = ['orp']
    },
  },
  {
    type: 'blight_lord',
    mechanic: 'blight',
    expected: ['Tainted Track', 'Tainted Jade supply 1', '1 advance → space 6', 'Advance to space 6: No effect'],
    hasTrack: true,
    mutate: game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'b-1', tokenId: 'blight', regionId: 'b5' }]
      game.nemesis.strikeDeck = ['tainted_jade']
    },
  },
  {
    type: 'wayward_one',
    mechanic: 'wayward',
    expected: ['Position Chart', 'Position 2 / 4', 'Aligned Breach 2', 'shift to Position 3', 'Gravehold suffers 3'],
    hasTrack: true,
    mutate: game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'w-1', tokenId: 'wayward', regionId: 'p2' }]
    },
  },
]

async function startCleanGame(page: Page): Promise<void> {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.app')).toBeVisible()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await expect(page.locator('.nemesis-area')).toHaveCount(1)
  await page.waitForTimeout(300)
}

async function applyNemesisState(
  page: Page,
  type: string,
  mutate?: NemesisStateMutator,
  extra?: (state: any, game: any) => void,
): Promise<void> {
  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await expect(stateField).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const state = JSON.parse(await stateField.inputValue())
  const game = state.game
  const player = game.players[0]
  state.phase = 'main'
  state.selectedPlayer = player.id
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  game.pendingNemesisDiscard = null
  game.nemesisResolution = null
  game.nemesis.type = type
  game.nemesis.definitionId = type
  game.nemesis.playArea = []
  game.nemesis.subBoardTokens = []
  game.nemesis.counters = {}
  player.aetherTokens = 0
  player.regularAetherSpent = 0
  mutate?.(game)
  extra?.(state, game)
  await stateField.fill(JSON.stringify(state))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await page.mouse.move(650, 700)
}

function huskTokens(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    instanceId: `q-${index}`, tokenId: 'husk', regionId: `h${index + 1}`, lifeTokens: 1, maxLifeTokens: 1,
  }))
}

async function expectReachable(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded()
  await expect(locator).toBeVisible()
  await expect.poll(() => locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return top && element.contains(top) ? 'reachable' : top?.outerHTML.slice(0, 160)
  })).toBe('reachable')
}

test.describe('single-player Nemesis live mechanics', () => {
  test('all 11 visible Nemeses show live state without clipping or overlap at 1366×768', async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    for (const entry of LIVE_CASES) {
      await applyNemesisState(page, entry.type, entry.mutate)
      const live = page.locator('.nemesis-live')
      await expect(live).toBeVisible()
      await expect(live).toHaveAttribute('data-nemesis-live', entry.mechanic)
      for (const text of entry.expected) {
        await expect(live, `${entry.type}: ${text}`).toContainText(text)
      }
      if (entry.hasTrack) {
        expect(await live.locator('button.nemesis-live-step').count(), `${entry.type} track buttons`).toBeGreaterThan(0)
      }
      const layout = await page.evaluate(() => {
        const box = (selector: string) => {
          const element = document.querySelector<HTMLElement>(selector)
          if (!element) throw new Error(`Missing ${selector}`)
          const rect = element.getBoundingClientRect()
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
        }
        const liveElement = document.querySelector<HTMLElement>('.nemesis-live')!
        const liveRect = liveElement.getBoundingClientRect()
        return {
          live: box('.nemesis-live'),
          board: box('.nemesis-board'),
          upper: box('.nemesis-board-upper'),
          info: box('.nemesis-info-bar'),
          scrollHeight: liveElement.scrollHeight,
          clientHeight: liveElement.clientHeight,
          scrollWidth: liveElement.scrollWidth,
          clientWidth: liveElement.clientWidth,
          liveLeft: liveRect.left,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
          mainOverflow: document.querySelector<HTMLElement>('.main-col')!.scrollHeight -
            document.querySelector<HTMLElement>('.main-col')!.clientHeight,
          innerOverflow: [...liveElement.querySelectorAll<HTMLElement>('*')].some(element => {
            const rect = element.getBoundingClientRect()
            if (rect.width === 0 || rect.height === 0) return false
            return rect.right > liveRect.right + 1 || rect.left < liveRect.left - 1
          }),
        }
      })
      expect(layout.scrollHeight, `${entry.type} vertical fit`).toBeLessThanOrEqual(layout.clientHeight + 1)
      expect(layout.scrollWidth, `${entry.type} horizontal fit`).toBeLessThanOrEqual(layout.clientWidth + 1)
      expect(layout.innerOverflow, `${entry.type} inner overflow`).toBe(false)
      expect(layout.live.top, `${entry.type} panel top`).toBeGreaterThanOrEqual(layout.board.top - 1)
      expect(layout.live.bottom, `${entry.type} panel bottom`).toBeLessThanOrEqual(layout.board.bottom + 1)
      expect(layout.live.left, `${entry.type} panel left of column`).toBeGreaterThanOrEqual(layout.upper.right - 1)
      expect(layout.live.left, `${entry.type} panel right of info bar`).toBeGreaterThanOrEqual(layout.info.right - 1)
      expect(layout.docOverflow, `${entry.type} document overflow`).toBeLessThanOrEqual(1)
      expect(layout.mainOverflow, `${entry.type} main column overflow`).toBeLessThanOrEqual(1)
    }
  })

  test('Carapace Queen live Swarm forecast, tier clicks, highlight and danger state', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    await applyNemesisState(page, 'carapace_queen', game => { game.nemesis.subBoardTokens = huskTokens(9) })

    const live = page.locator('.nemesis-live')
    await expect(live).toContainText('Husks 9 / 15')
    await expect(live.locator('[data-live-stat="husks"]')).toHaveText('Husks 9 / 15')
    await expect(live.locator('[data-live-forecast]')).toContainText('Next Unleash: 9 + 2 → 11 husks.')
    await expect(live.locator('[data-live-forecast]')).toContainText('If a Swarm card is played now (7–10): Gravehold suffers 5 damage.')
    await expect(live.locator('[data-live-forecast]')).not.toContainText('Then Swarm')
    await expect(live.locator('[data-live-forecast]')).not.toContainText('11–12')
    const tiers = live.locator('button.nemesis-live-step')
    await expect(tiers).toHaveCount(5)
    await expect(live.locator('[data-live-step="tier:swarm_7_10"]')).toHaveClass(/is-current/)
    await expect(live.locator('[data-live-step="tier:swarm_11_12"]')).not.toHaveClass(/is-next/)
    await expect(live.locator('[data-live-step="tier:swarm_13_plus"]')).not.toHaveClass(/is-danger/)
    await expect(live).not.toHaveAttribute('data-live-danger', 'true')

    const nextTier = live.locator('[data-live-step="tier:swarm_11_12"]')
    await nextTier.click()
    await expect(nextTier).toHaveAttribute('aria-pressed', 'true')
    await expect(live.locator('[data-live-detail]')).toContainText('Swarm 11–12: lowest-life player suffers 3 damage, then discard a husk.')
    await expect(page.locator('.nemesis-sub-board-region[data-track-highlight="true"]')).toHaveCount(2)
    await expect(page.locator('.nemesis-sub-board-region[data-sub-board-region="h11"]')).toHaveAttribute('data-track-highlight', 'true')
    await expect(page.locator('.nemesis-sub-board-region[data-sub-board-region="h12"]')).toHaveAttribute('data-track-highlight', 'true')

    await nextTier.click()
    await expect(nextTier).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.nemesis-sub-board-region[data-track-highlight="true"]')).toHaveCount(0)
    await expect(live.locator('[data-live-detail]')).toContainText('Split damage: when you deal 2+ damage to a husk, you may suffer 1 damage')

    await applyNemesisState(page, 'carapace_queen', game => { game.nemesis.subBoardTokens = huskTokens(14) })
    await expect(live).toHaveAttribute('data-live-danger', 'true')
    await expect(live.locator('[data-live-stat="husks"]')).toHaveText('Husks 14 / 15')
    await expect(live.locator('[data-live-forecast]')).toContainText('Next Unleash: 14 + 2 → 15 husks.')
    await expect(live.locator('[data-live-forecast]')).toContainText('If a Swarm card is played now (13+): the players lose.')
    await expect(live.locator('[data-live-forecast]')).toContainText('Track full: 1 overflow × 1 damage to Gravehold.')
    await expect(live.locator('[data-live-step="tier:swarm_13_plus"]')).toHaveClass(/is-current/)
    await expect(live.locator('[data-live-step="tier:swarm_13_plus"]')).toHaveClass(/is-danger/)
    await expect(live.locator('[data-live-step="tier:swarm_13_plus"]')).toHaveAttribute('aria-label', /if a Swarm card is played now/)
    await live.locator('[data-live-step="tier:swarm_13_plus"]').click()
    await expect(live.locator('[data-live-detail]')).toContainText('Swarm 13+: the players lose (if a Swarm card is played now).')
    await expect(page.locator('.nemesis-sub-board-region[data-track-highlight="true"]')).toHaveCount(3)
    await live.locator('[data-live-step="tier:swarm_13_plus"]').click()
    await expect(live.locator('[data-live-step="tier:swarm_13_plus"]')).toHaveAttribute('aria-pressed', 'false')

    await applyNemesisState(page, 'carapace_queen', game => {
      game.nemesis.subBoardTokens = huskTokens(9)
      game.nemesis.playArea = [{ cardId: 'foul_multitudes', cardType: 'power', placedAt: 1 }]
    })
    await expect(live.locator('[data-live-stat="huskLife"]')).toHaveText('Husk life 2')
    await expect(live.locator('[data-live-detail]')).toContainText('Foul Multitudes is in play: husks have 2 life and heal to full at the end of every turn.')
    await applyNemesisState(page, 'carapace_queen', game => {
      game.nemesis.subBoardTokens = huskTokens(9)
      game.nemesis.playArea = [{ cardId: 'broodwomb', cardType: 'minion', placedAt: 1, lifeTokens: 5 }]
    })
    await expect(live.locator('[data-live-detail]')).toContainText('Broodwomb is immune to damage while any husk is in play.')
  })

  test('The Terror in Brass armor action and Worldsplitter track are clickable', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    await applyNemesisState(page, 'the_terror_in_brass', game => {
      game.players[0].aetherTokens = 3
      game.nemesis.subBoardTokens = [
        { instanceId: 'a-1', tokenId: 'nemesis', regionId: 'a1' },
        { instanceId: 'w-1', tokenId: 'terror', regionId: 'w1' },
      ]
    })
    const live = page.locator('.nemesis-live')
    await expect(live.locator('[data-live-stat="armor"]')).toHaveText('Armor covered 1 / 5')
    await expect(live).toContainText('Armor · 3 Aether (have 3)')
    await expect(live.locator('[data-live-step="armor:a2"]')).toHaveClass(/is-action/)
    await expect(live.locator('[data-live-step="armor:a1"]')).toHaveClass(/is-current/)
    await expect(live.locator('[data-live-step="armor:a1"]')).toHaveAttribute('aria-disabled', 'true')

    await live.locator('[data-live-step="armor:a2"]').click()
    await expect(live.locator('[data-live-stat="armor"]')).toHaveText('Armor covered 2 / 5')
    await expect(live).toContainText('Armor · 3 Aether (have 0)')
    await expect(live.locator('[data-live-step="armor:a2"]')).toHaveClass(/is-current/)
    await expect(live.locator('[data-live-detail]')).toContainText('Armor A2 is already covered.')
    await expect(page.locator('.nemesis-sub-board [data-sub-board-region-id="a2"]')).toHaveCount(1)
    await expect(page.locator('.nemesis-sub-board-region[data-track-highlight="true"]')).toHaveCount(1)

    await live.locator('[data-live-step="world:w4"]').click()
    await expect(live.locator('[data-live-step="world:w4"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(live.locator('[data-live-detail]')).toHaveText('Worldsplitter space 4: Gravehold suffers 2 damage.')
    await expect(page.locator('.nemesis-sub-board-region[data-sub-board-region="w4"]')).toHaveAttribute('data-track-highlight', 'true')

    await applyNemesisState(page, 'the_terror_in_brass', game => {
      game.nemesis.subBoardTokens = [
        ...['a1', 'a2', 'a3', 'a4', 'a5'].map((regionId, index) => ({
          instanceId: `armor-${index}`, tokenId: 'nemesis', regionId,
        })),
        { instanceId: 'w-1', tokenId: 'terror', regionId: 'w3' },
      ]
    })
    await expect(live.locator('[data-live-stat="armor"]')).toHaveText('Armor covered 5 / 5')
    await expect(live.locator('[data-live-stat="damage"]')).toHaveText('Damage ×2')
    await applyNemesisState(page, 'the_terror_in_brass', game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'a-1', tokenId: 'nemesis', regionId: 'a1' }]
      game.nemesis.playArea = [{ cardId: 'regeneration', cardType: 'attack', placedAt: 1 }]
    })
    await expect(live.locator('[data-live-forecast]')).toContainText('Regeneration is in play: the next Unleash heals the Nemesis 5 instead of advancing.')
  })

  test('Blight Lord and Wayward One tracks update details and highlight spaces', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    await applyNemesisState(page, 'blight_lord', game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'b-1', tokenId: 'blight', regionId: 'b1' }]
      game.nemesis.strikeDeck = Array.from({ length: 6 }, () => 'tainted_jade')
    })
    const live = page.locator('.nemesis-live')
    await expect(live.locator('button.nemesis-live-step')).toHaveCount(9)
    await expect(live.locator('[data-live-forecast]')).toContainText('2+ Jades remain, so the track does not advance.')
    await live.locator('[data-live-step="blight:b3"]').click()
    await expect(live.locator('[data-live-detail]')).toHaveText('Space 3: Gravehold suffers 7 damage.')
    await expect(page.locator('.nemesis-sub-board-region[data-sub-board-region="b3"]')).toHaveAttribute('data-track-highlight', 'true')

    await applyNemesisState(page, 'blight_lord', game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'b-1', tokenId: 'blight', regionId: 'b1' }]
      game.nemesis.strikeDeck = []
    })
    await expect(live.locator('[data-live-forecast]')).toContainText('2 advance → space 3.')
    await expect(live.locator('[data-live-forecast]')).toContainText('Advance to space 3: Gravehold suffers 7 damage.')
    await expect(live.locator('[data-live-forecast]')).toContainText('The supply is empty right now: gaining a Jade deals 1 damage instead.')

    await applyNemesisState(page, 'wayward_one', game => {
      game.nemesis.subBoardTokens = [{ instanceId: 'w-1', tokenId: 'wayward', regionId: 'p2' }]
    })
    await expect(live.locator('button.nemesis-live-step')).toHaveCount(4)
    await expect(live.locator('[data-live-forecast]')).toContainText('shift to Position 3; discard an aligned spell or Gravehold suffers 3.')
    await live.locator('[data-live-step="wayward:p4"]').click()
    await expect(live.locator('[data-live-detail]')).toHaveText('Position 4: spells in Breach 4 and Position-4 minions are aligned.')
    await expect(page.locator('.nemesis-sub-board-region[data-sub-board-region="p4"]')).toHaveAttribute('data-track-highlight', 'true')
  })

  test('the live mechanics panel offers the main-phase specific pile purchase', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    await applyNemesisState(page, 'the_timeless', game => {
      game.nemesis.strikeDeck = ['vriswood_amber']
      game.nemesis.strikeDiscard = ['finality', 'finality']
      game.players[0].aetherTokens = 5
    })
    const buy = page.locator('.nemesis-live [data-live-buy]')
    await expect(buy).toBeVisible()
    await expect(buy).toHaveText("Buy top card: V'riswood Amber")
    await expect(buy).toBeEnabled()
    await buy.click()
    await expect(buy).toHaveCount(0)
  })

  test('the live mechanics panel switches between Chinese and English', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await startCleanGame(page)
    await applyNemesisState(page, 'carapace_queen', game => { game.nemesis.subBoardTokens = huskTokens(9) })
    await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
    const live = page.locator('.nemesis-live')
    await expect(live.locator('.nemesis-live-title')).toHaveText('实时机制')
    await expect(live).toContainText('幼虫 9 / 15')
    await expect(live.locator('[data-live-forecast]')).toContainText('下次爆发：9 + 2 → 11 只幼虫。')
    await expect(live.locator('[data-live-forecast]')).toContainText('若此刻打出集群牌（7–10 档）：墓都受 5 点伤害。')
    await expect(live.locator('[data-live-detail]')).toContainText('分裂伤害：对幼虫造成至少 2 点伤害时，可承受 1 点伤害并把伤害分配给多只幼虫。')
    const fit = await live.evaluate(element => [element.scrollHeight, element.clientHeight, element.scrollWidth, element.clientWidth])
    expect(fit[0]).toBeLessThanOrEqual(fit[1] + 1)
    expect(fit[2]).toBeLessThanOrEqual(fit[3] + 1)
    await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
    await expect(live.locator('.nemesis-live-title')).toHaveText('Live mechanics')
  })

})

test.describe('single-player Nemesis live mechanics on touch mobile', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('the live mechanics panel is usable without overlap on a 390×844 touch screen', async ({ page }) => {
    test.setTimeout(45_000)
    await startCleanGame(page)
    await applyNemesisState(page, 'carapace_queen', game => { game.nemesis.subBoardTokens = huskTokens(9) })
    await page.locator('.mobile-nav button[data-pane="nemesis"]').tap()
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'nemesis')
    const live = page.locator('.nemesis-live')
    await live.scrollIntoViewIfNeeded()
    await expect(live).toBeVisible()
    await expect(live).toContainText('Next Unleash: 9 + 2 → 11 husks.')

    const layout = await page.evaluate(() => {
      const liveElement = document.querySelector<HTMLElement>('.nemesis-live')!
      const rect = liveElement.getBoundingClientRect()
      const steps = [...liveElement.querySelectorAll<HTMLElement>('.nemesis-live-step')].map(element => {
        const box = element.getBoundingClientRect()
        return { width: box.width, height: box.height, left: box.left, right: box.right }
      })
      return {
        left: rect.left, right: rect.right, width: rect.width,
        scrollWidth: liveElement.scrollWidth, clientWidth: liveElement.clientWidth,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        appOverflow: document.querySelector<HTMLElement>('.app')!.scrollWidth -
          document.querySelector<HTMLElement>('.app')!.clientWidth,
        mainOverflow: document.querySelector<HTMLElement>('.main-col')!.scrollWidth -
          document.querySelector<HTMLElement>('.main-col')!.clientWidth,
        steps,
      }
    })
    expect(layout.left).toBeGreaterThanOrEqual(0)
    expect(layout.right).toBeLessThanOrEqual(390.5)
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1)
    expect(layout.docOverflow).toBeLessThanOrEqual(1)
    expect(layout.appOverflow).toBeLessThanOrEqual(1)
    expect(layout.mainOverflow).toBeLessThanOrEqual(1)
    expect(layout.steps.length).toBe(5)
    for (const step of layout.steps) {
      expect(step.width).toBeGreaterThanOrEqual(43.5)
      expect(step.height).toBeGreaterThanOrEqual(43.5)
      expect(step.left).toBeGreaterThanOrEqual(-0.5)
      expect(step.right).toBeLessThanOrEqual(390.5)
    }

    const tier = live.locator('[data-live-step="tier:swarm_11_12"]')
    await expectReachable(page, tier)
    await tier.tap()
    await expect(tier).toHaveAttribute('aria-pressed', 'true')
    await expect(live.locator('[data-live-detail]')).toContainText('Swarm 11–12: lowest-life player suffers 3 damage, then discard a husk.')
    await expect(page.locator('.nemesis-sub-board-region[data-track-highlight="true"]')).toHaveCount(2)
  })
})
