import { expect, test, type Page } from '@playwright/test'
import { createMultiPlayerScenario, ALL_MARKET_CARDS, MAGES, NEMESES } from '../../aeons-end-engine/src/data'
import { gameUsesHiddenContent, scenarioUsesHiddenContent, storedSaveUsesHiddenContent } from '../src/game/content-visibility'
import { selectMage, selectNemesis, setNemesisDifficulty } from './helpers'
import { createVisibleGame, visibleBasicPool } from './hidden-season-helpers'

function saveEntry(game: ReturnType<typeof createVisibleGame>, id: string, name: string) {
  const player = game.players[0]!
  return {
    formatVersion: 4,
    id,
    name,
    mageTypes: game.players.map(candidate => candidate.mageType),
    players: game.players.map(candidate => candidate.mageType),
    nemesisDefinitionId: game.nemesis.definitionId || game.nemesis.type,
    nemesisType: game.nemesis.definitionId || game.nemesis.type,
    round: game.round,
    turn: game.turnOrderDiscard.length,
    currentTurn: player.id,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    game,
    phase: 'main',
    selectedPlayer: player.id,
    discardRemaining: [],
    undoStack: [],
  }
}

function makeValidSave() {
  const game = createVisibleGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7))
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  return saveEntry(game, 'valid-save', 'Valid Season 1 Save')
}

function makeHiddenMageSave() {
  const game = createVisibleGame(createMultiPlayerScenario(['nook', 'brama'], 'rageborne', 'standard', 7))
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  return saveEntry(game, 'hidden-mage-save', 'Hidden Mage Save')
}

function makeHiddenBasicCardSave() {
  const game = createVisibleGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7))
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesis.deck = [...game.nemesis.deck, 'bury']
  return saveEntry(game, 'hidden-basic-save', 'Hidden Basic Save')
}

test('hidden-season saves are preserved until cleared, never loadable, and other saves and storage keys survive', async ({ page }) => {
  const valid = makeValidSave()
  const hiddenMage = makeHiddenMageSave()
  const hiddenBasic = makeHiddenBasicCardSave()
  const future = { ...makeValidSave(), id: 'future-save', name: 'Future Save', formatVersion: 99 }
  await page.addInitScript(entries => {
    localStorage.setItem('aeons-end-saves-v3', JSON.stringify(entries))
    localStorage.setItem('aeonsEnd.gameThemePreference.v1', 'obsidian')
    sessionStorage.setItem('aeons-end-online-seat:v2:ws://127.0.0.1:1', JSON.stringify({
      roomCode: 'ABC234', token: 'seat-token', seatIndex: 0,
    }))
  }, [valid, hiddenMage, hiddenBasic, future])
  await page.goto('/?main-menu=1&lang=en')

  await expect(page.locator('[data-hidden-saves-notice]')).toBeVisible()
  await expect(page.locator('[data-hidden-saves-notice]')).toContainText('hidden Season 9 content')
  await expect(page.locator('[data-hidden-saves-notice]')).toContainText('clear them or start a new game')
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]'))
  expect(before).toHaveLength(4)

  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await expect(page.locator('.main-menu__save-card')).toHaveCount(1)
  await expect(page.locator('.main-menu__save-card')).toContainText('Valid Season 1 Save')
  await expect(page.locator('.main-menu__save-card')).not.toContainText('Hidden Mage Save')
  await page.locator('[data-clear-hidden-saves-panel]').click()

  await expect(page.locator('[data-hidden-saves-notice]')).toHaveCount(0)
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]'))
  expect(after).toHaveLength(2)
  expect(after.map((entry: { id: string }) => entry.id).sort()).toEqual(['future-save', 'valid-save'])
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.gameThemePreference.v1'))).toBe('obsidian')
  expect(await page.evaluate(() => sessionStorage.getItem('aeons-end-online-seat:v2:ws://127.0.0.1:1'))).toContain('seat-token')
  await expect(page.locator('.main-menu__save-card')).toHaveCount(1)

  await page.locator('.main-menu__save-load').click()
  await expect.poll(async () => page.evaluate(async () =>
    (await import('/src/game/useGame.ts')).useGame().state.game?.scenario.mageTypes ?? [])).toEqual(['jian', 'brama'])
})

test('importing a save export with hidden-season content is rejected and cannot bypass the hide', async ({ page }) => {
  const hidden = makeHiddenMageSave()
  await page.goto('/?main-menu=1&lang=en')
  const result = await page.evaluate(async save => {
    const { importSaveExport } = await import('/src/game/save-transfer.ts')
    return importSaveExport(JSON.stringify({
      format: 'aeons-end-saves-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      saves: [save],
    }))
  }, hidden)
  expect(result).toEqual({ ok: false, imported: 0, reason: 'hidden' })
  expect(await page.evaluate(() => localStorage.getItem('aeons-end-saves-v3'))).toBeNull()
})

test('single-player Season 1 defaults, rerolls, random picks and basic Nemesis deck stay inside visible content and save/load', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  const hiddenMages = new Set(['nook', 'indira', 'dezmodia', 'remnant', 'stake', 'wolf', 'inco', 'qu', 'tressa', 'yan_magda'])
  const hiddenNemeses = new Set(['crooked_mask', 'oracle_of_filth', 'twice_dead_prophet', 'the_terror_in_brass', 'the_timeless'])
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.evaluate(value => { Math.random = () => value }, (attempt * 0.17 + 0.03) % 1)
    await page.getByRole('button', { name: 'Randomize First Mage' }).click()
    await page.getByRole('button', { name: 'Randomize Second Mage' }).click()
    await page.getByRole('button', { name: 'Randomize Nemesis' }).click()
    const selection = await page.evaluate(async () => {
      const { state } = (await import('/src/game/useGame.ts')).useGame()
      return { mage1: state.mage1, mage2: state.mage2, nemesis: state.nemesisType }
    })
    expect(hiddenMages.has(selection.mage1)).toBe(false)
    expect(hiddenMages.has(selection.mage2)).toBe(false)
    expect(hiddenNemeses.has(selection.nemesis)).toBe(false)
    expect(selection.mage1).not.toBe(selection.mage2)
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    await page.getByRole('button', { name: 'Refresh semi-random market' }).click()
    const slots = await page.evaluate(async () =>
      [...(await import('/src/game/useGame.ts')).useGame().state.marketSlots])
    expect(slots).toHaveLength(9)
    expect(slots.every(cardId => ALL_MARKET_CARDS[cardId] && !ALL_MARKET_CARDS[cardId]!.set.startsWith('wave9'))).toBe(true)
  }

  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  const gameInfo = await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const game = state.game!
    return {
      basicPool: game.scenario.basicNemesisPool,
      nemesisDeck: game.nemesis.deck,
      market: game.market.piles.map(pile => pile.cardId),
      mages: game.players.map(player => player.mageType),
      nemesis: game.nemesis.definitionId || game.nemesis.type,
    }
  })
  expect(gameInfo.basicPool).toEqual(visibleBasicPool())
  expect(gameInfo.mages).toEqual(['jian', 'brama'])
  expect(gameInfo.nemesis).toBe('rageborne')
  const wave9BasicIds = new Set(['dark_conclusion', 'dismal_outcome', 'escalate', 'ferrous_brute', 'glinting_stinger',
    'rising_twilight', 'tear_apart', 'vapor_wraith', 'desperate_hour', 'flailer', 'fragment_btb', 'persist',
    'portal_fright', 'suffering', 'violent_detonation', 'bury', 'cosmodium', 'devouring_wave',
    'elsewhere_invocation', 'masticate', 'obliterate_btb', 'punish'])
  expect(gameInfo.nemesisDeck.some(cardId => wave9BasicIds.has(cardId))).toBe(false)
  expect(gameInfo.market.every(cardId => ALL_MARKET_CARDS[cardId] && !ALL_MARKET_CARDS[cardId]!.set.startsWith('wave9'))).toBe(true)

  await page.locator('.hand [data-hand-card-id="crystal"]').first().click()
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]').length)).toBe(1)
  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await expect(page.locator('.main-menu__save-card')).toHaveCount(1)
  await page.locator('.main-menu__save-load').first().click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expect.poll(async () => page.evaluate(async () => {
    const state = (await import('/src/game/useGame.ts')).useGame().state
    return state.game?.players[0]?.playedThisTurn.includes('crystal') ?? false
  })).toBe(true)
})

test('old wave9-only market preference produces an explicit reason instead of silently adding hidden sets', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')
  await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    state.marketSets = ['wave9']
  })
  await page.getByRole('button', { name: '开始新游戏' }).click()
  await expect(page.locator('.setup-hint--alert')).toBeVisible()
  await expect(page.locator('.setup-hint--alert')).toContainText('第 1 波 · 基础版')
  await expect(page.locator('[data-market-expansion]')).toHaveCount(3)
  await expect(page.locator('[data-market-expansion="wave9"]')).toHaveCount(0)
  for (const set of ['wave1', 'wave1_depths', 'wave1_nameless']) {
    await expect(page.locator(`[data-market-expansion="${set}"]`)).not.toBeChecked()
  }
  await expect(page.locator('.market-slot-grid img')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '开始游戏', exact: true })).toBeDisabled()
  const state = await page.evaluate(async () => {
    const current = (await import('/src/game/useGame.ts')).useGame().state
    return { sets: [...current.marketSets], slots: [...current.marketSlots] }
  })
  expect(state).toEqual({ sets: [], slots: Array(9).fill('') })
})

test('Chinese compendium search, stats and roadmap do not list hidden Season 9 content', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')
  await page.locator('[data-codex-open]').click()
  const dialog = page.locator('dialog[data-codex-dialog]')
  await expect(dialog.locator('[data-codex-summary]')).toHaveText('天罚 7 · 法师 12 · 卡牌 162')
  await dialog.locator('[data-codex-search]').fill('nook')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(0)
  await expect(dialog.locator('.codex-empty')).toBeVisible()
  await dialog.locator('[data-codex-search]').fill('污秽神谕')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(0)
  await dialog.locator('[data-codex-tab="mages"]').click()
  await dialog.locator('[data-codex-search]').fill('nook')
  await expect(dialog.locator('[data-codex-mage]')).toHaveCount(0)
  await dialog.locator('[data-codex-tab="cards"]').click()
  await dialog.locator('[data-codex-search]').fill('wave9_crystal')
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(0)
  await dialog.locator('[data-codex-tab="expansions"]').click()
  await expect(dialog.locator('[data-codex-expansion-summary]')).toHaveText('9 个赛季/分类 · 27 个盒/扩展 · 法师 94 · 天罚 66')
  await dialog.locator('[data-codex-search]').fill('beyond')
  await expect(dialog.locator('[data-codex-box]')).toHaveCount(0)
  await dialog.locator('[data-codex-search]').fill('裂隙之外')
  await expect(dialog.locator('[data-codex-box]')).toHaveCount(0)

  const allMages = Object.values(MAGES)
  const allNemeses = Object.values(NEMESES)
  expect(allMages.filter(mage => mage.wave === 9)).toHaveLength(10)
  expect(allNemeses.filter(nemesis => nemesis.wave === 9)).toHaveLength(5)
})

test('hidden-content checks cover set-aside, reset, pending, resolution, destroyed, corruption, trinket and instance references', () => {
  const base = makeValidSave()
  expect(gameUsesHiddenContent(base.game)).toBe(false)
  expect(storedSaveUsesHiddenContent(base)).toBe(false)
  expect(storedSaveUsesHiddenContent({ ...base, name: 'wave9 journey' })).toBe(false)

  const mutations: Array<[string, (game: any) => void]> = [
    ['setAsideCards', game => {
      game.nemesis.setAsideCards = [{ cardId: 'dark_conclusion', cardType: 'power', placedAt: 1, instanceId: 'hidden-set-aside:1' }]
    }],
    ['turnOrderDeckResetCardId', game => { game.nemesis.turnOrderDeckResetCardId = 'dark_conclusion' }],
    ['setAsideCards + reset reference (audit sample)', game => {
      game.nemesis.setAsideCards = [{ cardId: 'dark_conclusion', cardType: 'power', placedAt: 1, instanceId: 'hidden-set-aside:1' }]
      game.nemesis.turnOrderDeckResetCardId = 'dark_conclusion'
    }],
    ['resolvingStrikeCardId', game => { game.nemesis.resolvingStrikeCardId = 'abyssal_vial' }],
    ['nemesisResolution.activeCardId', game => {
      game.nemesisResolution = { step: 'main', mainQueue: [], mainIndex: 0, activeCardId: 'the_terror_in_brass' }
    }],
    ['nemesisResolution.mainQueue legacy instance key', game => {
      game.nemesisResolution = { step: 'main', mainQueue: ['dark_conclusion:1'], mainIndex: 0 }
    }],
    ['trinketDeck', game => { game.trinketDeck = ['clouded_trinket'] }],
    ['trinket instance reference', game => {
      game.cardInstanceStates['hidden-trinket'] = { cardId: 'clouded_trinket', revealed: false }
      game.trinketDeckInstanceIds = ['hidden-trinket']
    }],
    ['pendingDestroyedCards', game => {
      game.pendingDestroyedCards = [{ playerId: null, cardId: 'blind_abandon_btb', instanceId: 'x', effects: [] }]
    }],
    ['pendingCorruptionDiscards', game => { game.pendingCorruptionDiscards = [{ cardId: 'bury', instanceId: 'x' }] }],
    ['pendingDecision candidates', game => {
      game.pendingDecision = {
        id: 'd1', kind: 'select_cards', source: 'hand',
        candidates: [{ zone: 'hand', index: 0, cardId: 'nook', cardName: 'Nook' }], min: 0, max: 1,
      }
    }],
    ['pendingDecision confirm_nemesis_effect', game => {
      game.pendingDecision = {
        id: 'd2', kind: 'confirm_nemesis_effect', cardId: 'dark_conclusion', instanceId: 'x', trigger: 'immediately',
      }
    }],
    ['pendingEffect awaiting/selected/source', game => {
      game.pendingEffect = {
        sourceCardId: 'omen_loop', remainingEffects: [],
        awaiting: { kind: 'play_set_aside_nemesis_card', cardId: 'dark_conclusion' },
        selectedCardId: 'wave9_crystal',
      }
    }],
    ['pendingNemesisDiscard', game => {
      game.pendingNemesisDiscard = {
        playerId: game.players[0].id, cardInstanceId: 'x', costs: [], nextCostIndex: 0,
        selectedCards: [{ zone: 'hand', index: 0, cardId: 'wave9_crystal', cardName: 'Wave 9 Crystal' }],
        selectedPreppedSpells: [], selectedCardPayments: [], selectedPreppedSpellPayments: [],
      }
    }],
    ['cardInstanceStates', game => {
      game.cardInstanceStates = { ...(game.cardInstanceStates || {}), x: { cardId: 'bury', revealed: false } }
    }],
    ['players corruptionsDrawnThisTurn', game => { game.players[0].corruptionsDrawnThisTurn = ['blind_abandon_btb'] }],
    ['players pendingEndTurnCardIds', game => { game.players[0].pendingEndTurnCardIds = ['genesis_emerald'] }],
    ['players cardPlayCountsThisTurn key', game => { game.players[0].cardPlayCountsThisTurn = { wave9_crystal: 1 } }],
    ['breach installedUpgrades', game => { game.players[0].breaches[0].installedUpgrades = ['genesis_emerald'] }],
    ['breach attachedRelic', game => {
      game.players[0].breaches[0].attachedRelic = { cardId: 'book_of_before', ownerId: game.players[0].id }
    }],
    ['breach dualBreachReservation', game => {
      game.players[0].breaches[0].dualBreachReservation = { cardId: 'genesis_emerald', primaryBreachIndex: 1, primarySpellIndex: 0 }
    }],
  ]

  for (const [name, mutate] of mutations) {
    const cloned = JSON.parse(JSON.stringify(base))
    mutate(cloned.game)
    expect(gameUsesHiddenContent(cloned.game), name).toBe(true)
    expect(storedSaveUsesHiddenContent(cloned), name).toBe(true)
  }

  const undoHidden = JSON.parse(JSON.stringify(base))
  const hiddenCopy = JSON.parse(JSON.stringify(base))
  hiddenCopy.game.nemesis.deck.push('bury')
  undoHidden.undoStack = [{ game: hiddenCopy.game, phase: 'main', prepTarget: null, selectedPlayer: base.selectedPlayer, discardRemaining: [] }]
  expect(storedSaveUsesHiddenContent(undoHidden)).toBe(true)

  const visibleScenario = { ...createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7), basicNemesisPool: visibleBasicPool() }
  expect(scenarioUsesHiddenContent(visibleScenario)).toBe(false)
  const hiddenPoolScenario = {
    ...visibleScenario,
    basicNemesisPool: { 1: ['dark_conclusion'], 2: [], 3: [] },
  }
  expect(scenarioUsesHiddenContent(hiddenPoolScenario)).toBe(true)
  expect(gameUsesHiddenContent({ ...base.game, scenario: hiddenPoolScenario })).toBe(true)
})

test('a first-season paused decision save can be saved, exported, imported and resumed', async ({ browser, page }) => {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'prince_of_gluttons')
  await setNemesisDifficulty(page, 'increased')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return state.game?.pendingDecision?.kind ?? null
  })).toBe('select_setup_devour_pile')
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('aeons-end-saves-v3') || '[]').length > 0, null, { timeout: 15000 })

  const paused = await page.evaluate(async () => {
    const transfer = await import('/src/game/save-transfer.ts')
    const saved = JSON.parse(localStorage.getItem('aeons-end-saves-v3') || '[]')
    const exported = transfer.buildSaveExport()
    return {
      savedPending: saved[0]?.game?.pendingDecision?.kind ?? null,
      savedPendingId: saved[0]?.game?.pendingDecision?.id ?? null,
      exportCount: exported.count,
      exportContent: exported.content,
    }
  })
  expect(paused.savedPending).toBe('select_setup_devour_pile')
  expect(paused.exportCount).toBe(1)

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const resumed = await ctx.newPage()
  await resumed.goto('/?main-menu=1&lang=en')
  const imported = await resumed.evaluate(async content => {
    const { importSaveExport } = await import('/src/game/save-transfer.ts')
    return importSaveExport(content)
  }, paused.exportContent)
  expect(imported).toEqual({ ok: true, imported: 1 })
  await resumed.reload()
  await resumed.getByRole('button', { name: /Load Saved Game/ }).click()
  await expect(resumed.locator('.main-menu__save-card')).toHaveCount(1)
  await resumed.locator('.main-menu__save-load').first().click()
  await expect.poll(() => resumed.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return state.game?.pendingDecision
      ? `${state.game.pendingDecision.kind}:${state.game.pendingDecision.id}`
      : null
  })).toBe(`select_setup_devour_pile:${paused.savedPendingId}`)
  await expect(resumed.locator('.decision-modal, .centered-decision-modal').first()).toBeVisible()
  await ctx.close()
})
