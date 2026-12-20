import { expect, test, type Page } from '@playwright/test'
import { resumeLatestSave } from './helpers'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, resolvePreppedEffects } from '../../aeons-end-engine/src/engine'

type Phase = 'casting' | 'main'

function prepSave(
  name: string,
  mages: [string, string],
  phase: Phase,
  mutate: (game: any) => void,
) {
  const game = createGame(createTwoPlayerScenario(mages))
  const activePlayer = game.players[0]!
  game.currentTurn = activePlayer.id
  game.currentPhase = phase
  game.pendingDecision = null
  game.pendingEffect = null
  for (const player of game.players) {
    player.hand = []
    player.playedThisTurn = []
    player.discard = []
    for (const breach of player.breaches) {
      breach.prepSpells = []
      breach.preppedThisTurn = []
      breach.preppedSpellFaceDown = []
      breach.preppedSpellInstanceIds = []
      breach.prepSpellPartnerBreach = []
      breach.dualBreachReservation = undefined
    }
  }
  mutate(game)
  return {
    id: name,
    name,
    players: game.players.map(player => player.mageType),
    nemesisType: game.nemesis.definitionId,
    round: game.round,
    turn: game.timestamp,
    currentTurn: game.currentTurn,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    game,
    phase,
    selectedPlayer: activePlayer.id,
    discardRemaining: [],
    undoStack: [],
  }
}

function prepBreach(game: any, playerIndex: number, breachIndex: number, cardId: string, opened: boolean) {
  const player = game.players[playerIndex]
  const breach = player.breaches.find((candidate: any) => candidate.index === breachIndex)
  breach.opened = opened
  breach.prepSpells = [cardId]
  breach.preppedThisTurn = [false]
  breach.preppedSpellFaceDown = [false]
}

async function resumeSave(page: Page, saved: ReturnType<typeof prepSave>, locale: 'en' | 'zh' = 'en') {
  await page.addInitScript(({ save, lang }: { save: unknown; lang: string }) => {
    localStorage.setItem('aeonsEnd.locale.v1', lang)
    localStorage.setItem('aeons-end-saves-v3', JSON.stringify([save]))
  }, { save: saved, lang: locale })
  if (locale === 'zh') {
    await page.goto('/?main-menu=1')
    await page.getByRole('button', { name: /读取存档/ }).click()
    await expect(page.getByRole('heading', { name: /存档/ })).toBeVisible()
    await page.locator('.main-menu__save-load').first().click()
  } else {
    await resumeLatestSave(page)
  }
  await expect(page.locator('.breach[data-breach-index="2"]')).toBeVisible()
  if (await page.locator('.turn-transition-shield').isVisible().catch(() => false)) {
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  }
}

async function readGame(page: Page): Promise<any> {
  await page.keyboard.press('Control+d')
  await expect(page.getByText('Debug Tools', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const snapshot = JSON.parse(await page.locator('.debug-panel textarea').inputValue())
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)', exact: true }).click()
  return snapshot.game
}

test('a spell on a closed Breach marks MUST and explains why Start Main Phase is blocked', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('closed-breach-immolate', ['malastar', 'jian'], 'casting', game => {
    prepBreach(game, 0, 3, 'immolate', false)
  }))

  const breach = page.locator('.breach[data-breach-index="3"]')
  const spell = breach.locator('.breach-spell-card-frame')
  await expect(spell).toHaveClass(/must-cast-spell/)
  await expect(breach.locator('.spell-must-cast-badge')).toHaveText('Must cast')

  await page.getByRole('button', { name: 'Start Main Phase →' }).click()
  const notice = page.locator('.prep-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toHaveAttribute('role', 'alert')
  await expect(notice).toContainText('Cast mandatory spells before the Main Phase')
  await expect(notice).toContainText('Immolate (Breach III, closed)')
  await expect(notice).toContainText('opened Breaches may stay prepped')
  await expect(page.getByText('Casting Phase · Spell Selection', { exact: true })).toBeVisible()

  await spell.click()
  await expect(page.getByText('Main Phase · Action', { exact: true })).toBeVisible()
  await expect(notice).toHaveCount(0)
  const game = await readGame(page)
  expect(game.players[0].breaches.find((item: any) => item.index === 3).prepSpells).toEqual([])
  expect(game.nemesis.hp).toBe(69)
})

test('a spell on an opened Breach may stay prepped when entering the Main Phase', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('open-breach-immolate', ['malastar', 'jian'], 'casting', game => {
    prepBreach(game, 0, 2, 'immolate', true)
  }))

  const breach = page.locator('.breach[data-breach-index="2"]')
  const spell = breach.locator('.breach-spell-card-frame')
  await expect(spell).not.toHaveClass(/must-cast-spell/)
  await expect(breach.locator('.spell-must-cast-badge')).toHaveCount(0)
  await expect(breach.locator('[data-prepped-passive-badge]')).toHaveText('On damage: +1 charge')

  await page.getByRole('button', { name: 'Start Main Phase →' }).click()
  await expect(page.getByText('Main Phase · Action', { exact: true })).toBeVisible()
  await expect(page.locator('.prep-notice')).toHaveCount(0)
  const game = await readGame(page)
  const openBreach = game.players[0].breaches.find((item: any) => item.index === 2)
  expect(openBreach.prepSpells).toEqual(['immolate'])
})

test('mandatory Lava Tendril resolves through the red confirmation frame without a Skip option', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('lava-tendril-mandatory', ['jian', 'brama'], 'casting', game => {
    prepBreach(game, 0, 1, 'lava_tendril', true)
  }))

  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('70')
  await page.getByRole('button', { name: 'Start Main Phase →' }).click()
  const breach = page.locator('.breach[data-breach-index="1"]')
  const spell = breach.locator('.breach-spell-card-frame')
  await expect(spell).toHaveClass(/mandatory-prepped-effect/)
  await expect(spell).toHaveClass(/game-highlight--required/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0)
  await expect(page.locator('.prep-notice')).toHaveCount(0)
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('70')
  const pending = await readGame(page)
  expect(pending.pendingDecision.kind).toBe('confirm_prepped_effect')
  expect(pending.pendingEffect.preppedPhase).toBe('casting_phase_end')

  await spell.click()
  await expect(page.getByText('Main Phase · Action', { exact: true })).toBeVisible()
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('69')
  const game = await readGame(page)
  expect(game.pendingDecision).toBeNull()
  expect(game.players[0].breaches.find((item: any) => item.index === 1).prepSpells).toEqual(['lava_tendril'])
})

test('a saved legacy confirm_prepped_effect decision restores and resolves from the red frame', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('legacy-confirm-prepped', ['jian', 'brama'], 'casting', game => {
    prepBreach(game, 0, 2, 'lava_tendril', true)
    resolvePreppedEffects(game, game.players[0].id, 'casting_phase_end')
  }))

  const breach = page.locator('.breach[data-breach-index="2"]')
  const spell = breach.locator('.breach-spell-card-frame')
  await expect(spell).toHaveClass(/mandatory-prepped-effect/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-exit-open]')).toBeVisible()
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('70')
  await spell.click()
  await expect(page.getByText('Main Phase · Action', { exact: true })).toBeVisible()
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('69')
  const game = await readGame(page)
  expect(game.pendingDecision).toBeNull()
  expect(game.pendingEffect).toBeNull()
})

test('a saved optional prepped-effect choice restores its menu without the mandatory red frame', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('optional-prep-choice', ['jian', 'brama'], 'casting', game => {
    prepBreach(game, 0, 1, 'spark', true)
    const playerId = game.players[0].id
    const effect = {
      kind: 'choose_one',
      prompt: "Resolve Spark's effect",
      promptKey: 'engine.target.resolveCard',
      promptParams: { card: 'spark', prepMarker: 'prepped-spell:optional-entity', prepPlayer: playerId, prepInstanceId: 'optional-entity' },
      layout: 'two-button-choice',
      options: [
        { id: 'use', label: 'Activate', labelKey: 'engine.option.activate', effects: [{ kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' }] },
        { id: 'skip', label: 'Skip', labelKey: 'engine.option.skip', effects: [] },
      ],
    }
    game.pendingDecision = {
      id: 'optional-prep-choice-1',
      kind: 'choose_one',
      prompt: effect.prompt,
      promptKey: effect.promptKey,
      promptParams: effect.promptParams,
      layout: effect.layout,
      options: effect.options.map(option => ({ ...option, effects: option.effects })),
    }
    game.pendingEffect = {
      sourcePlayerId: playerId,
      sourceCardOwnerId: playerId,
      sourceCardId: 'spark',
      effectPlayerId: playerId,
      remainingEffects: [],
      awaiting: effect,
      preppedPhase: 'casting_phase_end',
    }
  }))

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Activate', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Skip', exact: true })).toBeVisible()
  await expect(page.locator('.breach-spell-card-frame.mandatory-prepped-effect')).toHaveCount(0)
  await expect(page.locator('.prep-notice')).toContainText('End of Casting Phase choice')
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('70')
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(page.getByText('Main Phase · Action', { exact: true })).toBeVisible()
  await expect(page.locator('.nemesis-info-nemesis .hp-num b')).toHaveText('70')
  const game = await readGame(page)
  expect(game.pendingDecision).toBeNull()
})

test('prepped Sacrifice hints that it only charges when damaged and cannot be triggered harmlessly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('sacrifice-passive', ['malastar', 'jian'], 'main', game => {
    prepBreach(game, 0, 2, 'immolate', true)
    game.players[0].hand = ['obsidian_shard', 'crystal']
    game.players[0].charge = 0
  }))

  const charge = page.locator('.char-btn[data-player-control-id]').first().locator('.cch')
  await expect(charge).toContainText('0/6')
  const spell = page.locator('.breach[data-breach-index="2"] .breach-spell-card-frame')
  await expect(page.locator('.breach[data-breach-index="2"] [data-prepped-passive-badge]'))
    .toHaveText('On damage: +1 charge')
  await spell.click()
  const notice = page.locator('.prep-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('Immolate')
  await expect(notice).toContainText('only when its owner suffers damage')
  await expect(notice).toContainText('does not trigger without damage')
  await expect(charge).toContainText('0/6')
  const beforeDamage = await readGame(page)
  expect(beforeDamage.players[0].charge).toBe(0)
  expect(beforeDamage.pendingEffect).toBeNull()

  await page.locator('.hand [data-hand-card-id="obsidian_shard"]').click()
  const optionalDialog = page.getByRole('dialog')
  await expect(optionalDialog).toContainText('Suffer 1 damage to gain 2 additional Aether?')
  await optionalDialog.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.locator('.prep-notice')).toHaveCount(0)
  await expect(charge).toContainText('1/6')
  await expect(page.locator('.status-change-bubble--charge')).toHaveText('+1')
  const afterDamage = await readGame(page)
  expect(afterDamage.players[0].hp).toBe(9)
  expect(afterDamage.players[0].charge).toBe(1)
})

test('prep hints are bilingual through the independent prep-help messages', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, prepSave('closed-breach-immolate-zh', ['malastar', 'jian'], 'casting', game => {
    prepBreach(game, 0, 3, 'immolate', false)
  }), 'zh')

  const breach = page.locator('.breach[data-breach-index="3"]')
  await expect(breach.locator('.spell-must-cast-badge')).toHaveText('必须施放')
  await expect(breach.locator('[data-prepped-passive-badge]')).toHaveText('受伤时：+1 充能')
  await page.getByRole('button', { name: '开始主要阶段 →' }).click()
  const notice = page.locator('.prep-notice')
  await expect(notice).toContainText('进入主要阶段前须先施放必须施放的法术')
  await expect(notice).toContainText('牺牲（裂隙 III，未开启）')
})
