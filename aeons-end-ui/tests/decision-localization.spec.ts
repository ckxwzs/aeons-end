import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame, injectGameState } from './hidden-season-helpers'
import { createTwoPlayerScenario, getCard, MAGES } from '../../aeons-end-engine/src/data'
import { castSpell, createGame, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect } from '../../aeons-end-engine/src/types'

async function resumeChoice(page: Page, effects: CardEffect[], source?: string, legacy = false, direct = false) {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  player.pulseTokens = 3
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, effects, source)
  if (legacy && game.pendingDecision?.kind === 'choose_token_amount') {
    delete game.pendingDecision.promptKey
    if (game.pendingDecision.summary) delete game.pendingDecision.summary.messageKey
  }
  if (direct) {
    await page.goto('/?lang=zh')
    await injectGameState(page, game, { phase: 'main', selectedPlayer: player.id })
    return
  }
  await page.addInitScript(save => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([save])),
    { game, id: 'decision', name: 'Decision fixture', phase: 'main', selectedPlayer: player.id })
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: /读取存档/ }).click()
  await page.locator('.main-menu__save-load').click()
}

test('a restored Aether decision keeps the actual token count', async ({ page }) => {
  await resumeChoice(page, [{ kind: 'gain_aether_token', amount: 3, target: 'any_player' }])
  await expect(page.getByText('选择一名玩家获得 3 个以太标记', { exact: true })).toBeVisible()
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(page.getByText('Choose a player to gain 3 Aether tokens', { exact: true })).toBeVisible()
})

test('simultaneous effects keep their sources and original labels after restore', async ({ page }) => {
  const game = createVisibleGame(createTwoPlayerScenario(['stake', 'brama'], 'rageborne'))
  const caster = game.players[0]!
  game.currentTurn = caster.id
  game.currentPhase = 'casting'
  const breach = caster.breaches.find(item => item.index === 4)!
  breach.opened = true
  breach.installedUpgrades = ['upgraded_energetics']
  breach.prepSpells = ['spark']
  castSpell(game, caster.id, 4)
  const choice = game.pendingDecision
  if (choice?.kind !== 'choose_one') throw new Error('Expected simultaneous effects')
  await page.goto('/?main-menu=1&lang=zh')
  await injectGameState(page, game, { phase: 'casting', selectedPlayer: caster.id })
  await expect(page.getByText('裂隙 IV：获得 1 点知识', { exact: true })).toBeVisible()
  await expect(page.getByText('升级：能量：获得 1 点充能', { exact: true })).toBeVisible()
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  for (const option of choice.options) await expect(page.getByText(option.label, { exact: true })).toBeVisible()
})

test('ability prompts localize all registered Mages and preserve legacy names', async ({ page }) => {
  await page.goto('/?lang=en')
  const mages = Object.values(MAGES).map(mage => ({ abilityMage: mage.type, ability: mage.abilityName }))
  const result = await page.evaluate(async entries => {
    const { translateEngineText } = await import('/src/i18n/engine.ts')
    const key = 'engine.prompt.activateAbility'
    return {
      zh: entries.map(params => translateEngineText('zh', '', key, params)),
      en: entries.map(params => translateEngineText('en', '', key, params)),
      legacy: translateEngineText('zh', '', key, { ability: 'Black Mirror' }),
      unknown: translateEngineText('zh', 'Legacy prompt', key, { abilityMage: 'future_mage' }),
    }
  }, mages)
  expect(result.en).toEqual(mages.map(mage => `Activate ${mage.ability}?`))
  for (const prompt of result.zh) expect(prompt).toMatch(/^激活 [\u4e00-\u9fff]+？$/)
  expect(result.zh).toContain('激活 黑镜？')
  expect(result.legacy).toBe('激活 Black Mirror？')
  expect(result.unknown).toBe('Legacy prompt')
})

test('a restored turn order decision switches languages without changing the cards', async ({ page }) => {
  await resumeChoice(page, [{ kind: 'reveal_turn_order_deck' }])
  const tokens = page.locator('.turn-order-token-choice')
  await expect(tokens).toHaveCount(6)
  const order = await tokens.evaluateAll(items => items.map(item => item.getAttribute('data-sort-key')))
  await expect(page.getByText('揭示回合顺序牌库，重新排列其中的牌', { exact: true })).toBeVisible()
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(page.getByText('Reveal the turn order deck and choose its order', { exact: true })).toBeVisible()
  expect(await tokens.evaluateAll(items => items.map(item => item.getAttribute('data-sort-key')))).toEqual(order)
})

for (const legacy of [false, true]) {
  test(`Pulse damage updates with the selected amount (${legacy ? 'legacy' : 'localized'})`, async ({ page }) => {
    const spell = getCard('frostfire_maelstrom')
    const cast = spell.effects!.find(block => block.trigger.kind === 'on_cast')!
    await resumeChoice(page, cast.effects, spell.id, legacy, true)
    await expect(page.getByText(legacy ? 'Choose how many Pulse tokens to lose' : '选择要失去的脉冲标记数量', { exact: true })).toBeVisible()
    const input = page.locator('.token-amount-choice input')
    for (const value of [0, 3]) {
      await input.fill(String(value))
      await input.blur()
      await expect(page.locator('.token-amount-choice-summary')).toHaveText(legacy
        ? `Deal ${2 + value} damage divided however you choose among enemies.`
        : `造成 ${2 + value} 点伤害，可在敌人之间任意分配。`)
    }
  })
}

for (const minAmount of [0, 2]) {
  test(`destroy prompt preserves the selection limit with min ${minAmount}`, async ({ page }) => {
    await resumeChoice(page, [{ kind: 'destroy_cards', source: 'hand_or_discard', minAmount, maxAmount: 2 }])
    await expect(page.getByRole('heading', { name: minAmount ? '选择 2 张牌摧毁' : '最多选择 2 张牌摧毁', exact: true })).toBeVisible()
  })
}
