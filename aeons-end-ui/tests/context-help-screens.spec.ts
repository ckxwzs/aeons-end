import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { createVisibleGame, injectGameState } from './hidden-season-helpers'
import { createTwoPlayerScenario, getCard } from '../../aeons-end-engine/src/data'
import { createGame, getPlayerCardInstanceZone, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect, GameState } from '../../aeons-end-engine/src/types'

type DecisionFixture = {
  game: GameState
  id: string
  name: string
  phase: 'main'
  selectedPlayer: string
}

function decisionFixture(id: string, build: (game: GameState) => void): DecisionFixture {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  build(game)
  if (!game.pendingDecision) throw new Error(`Expected a pending decision for ${id}`)
  return { game, id, name: id, phase: 'main', selectedPlayer: player.id }
}

function damageTargetFixture(id: string, minionCount: number): DecisionFixture {
  return decisionFixture(id, game => {
    game.nemesis.playArea = Array.from({ length: minionCount }, (_, index) => ({
      cardId: 'needlemaw',
      cardType: 'minion' as const,
      placedAt: 1234 + index,
      lifeTokens: 10,
    }))
    resolveEffects(game, game.players[0]!.id, [{ kind: 'deal_damage', amount: 2, target: 'nemesis_or_minion' }])
  })
}

function playerTargetFixture(id: string, effects: CardEffect[]): DecisionFixture {
  return decisionFixture(id, game => {
    resolveEffects(game, game.players[0]!.id, effects)
  })
}

function pulseAmountFixture(id: string, pulseTokens: number): DecisionFixture {
  return decisionFixture(id, game => {
    const player = game.players[0]!
    player.pulseTokens = pulseTokens
    const spell = getCard('frostfire_maelstrom')
    const cast = spell.effects!.find(block => block.trigger.kind === 'on_cast')!
    resolveEffects(game, player.id, cast.effects, spell.id)
  })
}

function destroyCardsFixture(id: string, minAmount: number): DecisionFixture {
  return decisionFixture(id, game => {
    const player = game.players[0]!
    player.hand = ['crystal', 'spark']
    player.handInstanceIds = undefined
    player.playedThisTurn = []
    player.playedThisTurnInstanceIds = undefined
    getPlayerCardInstanceZone(game, player.id, 'hand')
    getPlayerCardInstanceZone(game, player.id, 'played_this_turn')
    resolveEffects(game, player.id, [{ kind: 'destroy_cards', source: 'hand', minAmount, maxAmount: 2 }])
  })
}

function dividedDamageFixture(id: string, target: 'nemesis_or_minion' | 'all_players', amount: number): DecisionFixture {
  return decisionFixture(id, game => {
    if (target === 'nemesis_or_minion') {
      game.nemesis.playArea = [{
        cardId: 'needlemaw',
        cardType: 'minion',
        placedAt: 1234,
        lifeTokens: 10,
      }]
    }
    resolveEffects(game, game.players[0]!.id, [{ kind: 'deal_damage_divided', amount, target }])
  })
}

async function openDecisionFixture(page: Page, fixture: DecisionFixture): Promise<void> {
  // Leave the previous match before replacing saves: pagehide persists its state.
  await page.goto('/?main-menu=1&lang=zh')
  await expect(page.locator('.main-menu')).toBeVisible()
  await page.evaluate(saved => localStorage.setItem('aeons-end-saves-v3', saved), JSON.stringify([fixture]))
  await page.reload()
  await page.getByRole('button', { name: /读取存档/ }).click()
  await page.locator('.main-menu__save-load').click()
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.game?.pendingDecision?.id ?? null
  })).toBe(fixture.game.pendingDecision!.id)
}

async function openDecisionFixtureDirect(page: Page, fixture: DecisionFixture): Promise<void> {
  await page.goto('/?lang=zh')
  await injectGameState(page, fixture.game, { phase: fixture.phase, selectedPlayer: fixture.selectedPlayer })
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.game?.pendingDecision?.id ?? null
  })).toBe(fixture.game.pendingDecision!.id)
}

async function captureDecisionHelp(
  page: Page,
  testInfo: TestInfo,
  fixture: DecisionFixture,
  expected: { zh: string; en: string },
  name: string,
  direct = false,
): Promise<void> {
  if (direct) await openDecisionFixtureDirect(page, fixture)
  else await openDecisionFixture(page, fixture)
  await page.keyboard.press('F1')
  const help = page.locator('.context-help')
  await expect(help).toBeVisible()
  const decisionHelp = help.locator('.context-help__decision')
  await expect(decisionHelp).toBeVisible()
  await expect(decisionHelp).toHaveText(expected.zh)
  await page.screenshot({ path: testInfo.outputPath(`${name}-zh.png`), animations: 'disabled' })

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(decisionHelp).toHaveText(expected.en)
  await page.screenshot({ path: testInfo.outputPath(`${name}-en.png`), animations: 'disabled' })

  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
})

test('context help explains damage targeting and changes when another Minion is present', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const twoEnemies = damageTargetFixture('context-help-screens-damage-two', 1)
  const threeEnemies = damageTargetFixture('context-help-screens-damage-three', 2)
  await captureDecisionHelp(page, testInfo, twoEnemies, {
    zh: '从 2 个符合条件的敌人中选择一个承受伤害；只能选择列出的目标。',
    en: 'Choose one of 2 eligible enemies to receive the damage; only the listed targets can be chosen.',
  }, 'select-damage-target-2-enemies')
  await captureDecisionHelp(page, testInfo, threeEnemies, {
    zh: '从 3 个符合条件的敌人中选择一个承受伤害；只能选择列出的目标。',
    en: 'Choose one of 3 eligible enemies to receive the damage; only the listed targets can be chosen.',
  }, 'select-damage-target-3-enemies')
})

test('context help explains player targeting and changes when the choice includes damage', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const aetherChoice = playerTargetFixture('context-help-screens-player-aether', [
    { kind: 'gain_aether_token', amount: 3, target: 'any_player' },
  ])
  const damageChoice = playerTargetFixture('context-help-screens-player-damage', [
    { kind: 'deal_player_damage', amount: 2, target: 'any_player' },
  ])
  await captureDecisionHelp(page, testInfo, aetherChoice, {
    zh: '从 2 名符合条件的玩家中选择一名；只能选择一名玩家。',
    en: 'Choose one of 2 eligible player(s); only one player can be chosen.',
  }, 'select-player-target-aether')
  await captureDecisionHelp(page, testInfo, damageChoice, {
    zh: '从 2 名符合条件的玩家中选择一名：每名玩家将承受的伤害显示在其选项上；只能选择一名玩家。',
    en: 'Choose one of 2 eligible player(s): the damage each player would suffer is shown on their option; only one player can be chosen.',
  }, 'select-player-target-damage')
})

test('context help explains the Pulse token amount choice with the current token supply', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const threeTokens = pulseAmountFixture('context-help-screens-pulse-three', 3)
  const fiveTokens = pulseAmountFixture('context-help-screens-pulse-five', 5)
  await captureDecisionHelp(page, testInfo, threeTokens, {
    zh: '选择 0 到 3 之间的整数个脉冲标记（现有 3 个），选 0 即不消耗，如有确认按钮再点击确认。',
    en: 'Choose a whole number of Pulse tokens from 0 to 3 (3 available); choosing 0 spends none. Confirm if prompted.',
  }, 'choose-token-amount-3', true)
  await captureDecisionHelp(page, testInfo, fiveTokens, {
    zh: '选择 0 到 5 之间的整数个脉冲标记（现有 5 个），选 0 即不消耗，如有确认按钮再点击确认。',
    en: 'Choose a whole number of Pulse tokens from 0 to 5 (5 available); choosing 0 spends none. Confirm if prompted.',
  }, 'choose-token-amount-5', true)
})

test('context help explains destroy-card selection and changes between optional and required choices', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const optional = destroyCardsFixture('context-help-screens-destroy-optional', 0)
  const required = destroyCardsFixture('context-help-screens-destroy-required', 2)
  await captureDecisionHelp(page, testInfo, optional, {
    zh: '可选：选择至多 2 张牌，也可以不选并跳过。',
    en: 'Optional: select up to 2 card(s), or skip the selection.',
  }, 'select-cards-destroy-optional')
  await captureDecisionHelp(page, testInfo, required, {
    zh: '选择恰好 2 张牌，如有确认按钮再点击确认。',
    en: 'Select exactly 2 card(s). Confirm if prompted.',
  }, 'select-cards-destroy-required')
})

test('context help explains divided damage allocation and changes between enemy and player pools', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const enemyPool = dividedDamageFixture('context-help-screens-divided-enemies', 'nemesis_or_minion', 5)
  const playerPool = dividedDamageFixture('context-help-screens-divided-players', 'all_players', 7)
  await captureDecisionHelp(page, testInfo, enemyPool, {
    zh: '检查在敌人之间分配的 5 点伤害：左键增加 1 点，右键取消 1 点。结算前必须保持所有伤害都已分配。',
    en: 'Review the 5 damage assigned among the enemies: left-click adds 1 damage and right-click removes 1. Every point must stay assigned before you resolve.',
  }, 'allocate-divided-damage-enemies')
  await captureDecisionHelp(page, testInfo, playerPool, {
    zh: '在玩家之间分配全部 7 点伤害：左键增加 1 点，右键取消 1 点。必须分配完所有伤害才能结算。',
    en: 'Assign all 7 damage among the players: left-click adds 1 damage and right-click removes 1. Every point must be assigned before you can resolve.',
  }, 'allocate-divided-damage-players')
})
