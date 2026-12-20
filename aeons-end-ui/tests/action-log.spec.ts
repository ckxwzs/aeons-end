import { expect, test, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

async function configureMainPhase(page: Page, edit: (state: any) => void, hand: string[] = []) {
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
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
  player.hand = [...hand]
  player.playedThisTurn = []
  player.regularAetherSpent = 0
  player.conditionalAetherEarned = {}
  player.condAetherSpent = {}
  player.aetherTokens = 0
  player.charge = 0
  for (const breach of player.breaches) {
    breach.prepSpells = []
    breach.preppedThisTurn = []
    breach.preppedSpellFaceDown = []
  }
  const breachIII = player.breaches.find((breach: any) => breach.index === 3)
  Object.assign(breachIII, {
    opened: false,
    focusCount: 0,
    focusToOpen: 2,
    focusDirection: 'east',
    focusCost: 1,
    openCost: { east: 1, south: 1, west: 1, north: 1 },
  })
  const breachIV = player.breaches.find((breach: any) => breach.index === 4)
  Object.assign(breachIV, {
    opened: false,
    focusCount: 0,
    focusToOpen: 1,
    focusDirection: 'north',
    focusCost: 1,
    openCost: { east: 1, south: 1, west: 1, north: 1 },
  })
  game.market.piles[0] = { cardId: 'diamond_cluster', remaining: 5 }
  edit(current)
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await page.getByRole('button', { name: 'Toggle log' }).click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

async function startGame(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
}

async function switchLanguage(page: Page, language: 'en' | 'zh') {
  await page.getByRole('button', { name: language === 'zh' ? 'Game settings' : '游戏设置' }).click()
  await page.getByLabel(language === 'zh' ? 'Language' : '语言', { exact: true }).selectOption(language)
  await page.getByRole('button', { name: language === 'zh' ? '游戏设置' : 'Game settings' }).click()
}

test('successful buy, charge, focus, and open actions localize and restore original English', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureMainPhase(page, current => {
    const player = current.game.players[0]
    player.bonusAether = 20
  })

  const log = page.locator('.log-panel .log')
  await page.locator('[data-supply-card-id="diamond_cluster"]').first().click()
  await expect(log).toContainText('Bought Diamond Cluster (4a) -> Gained Diamond Cluster -> discard pile')
  await expect(log.locator('div', { hasText: 'Bought Diamond Cluster (4a)' })).toHaveClass('ok')

  await page.getByRole('button', { name: 'Charge', exact: true }).click()
  await expect(log).toContainText('Gained 1 charge (1/4)')
  await expect(log.locator('div', { hasText: 'Gained 1 charge (1/4)' })).toHaveClass('ok')

  const breachIII = page.locator('.breach[data-breach-index="3"]')
  const focusButton = breachIII.getByRole('button', {
    name: 'Focus Breach III for 1 Aether',
    exact: true,
  })
  await focusButton.click()
  await expect(log).toContainText('Focused: facing ↓ (1/2)')
  await expect(log.locator('div', { hasText: 'Focused: facing ↓ (1/2)' })).toHaveClass('ok')

  await focusButton.click()
  await expect(log).toContainText('Breach III OPENED!')
  await expect(log.locator('div', { hasText: 'Breach III OPENED!' })).toHaveClass('ok')

  const breachIV = page.locator('.breach[data-breach-index="4"]')
  await breachIV.getByRole('button', { name: 'Open 4', exact: true }).click()
  await expect(log).toContainText('Breach IV opened (4a direct)!')
  await expect(log.locator('div', { hasText: 'Breach IV opened (4a direct)!' })).toHaveClass('ok')

  await switchLanguage(page, 'zh')
  await expect(log).toContainText('购买了钻石簇（花费 4 点以太） → 获得钻石簇，置于弃牌堆顶')
  await expect(log).not.toContainText('Gained Diamond Cluster')
  const zhBuyLog = log.locator('div', { hasText: '购买了钻石簇（花费 4 点以太）' })
  await expect(zhBuyLog).toHaveCount(1)
  await expect(zhBuyLog).toContainText('获得钻石簇')
  await expect(zhBuyLog).toContainText('获得钻石簇，置于弃牌堆顶')
  await expect(zhBuyLog).toContainText('弃牌堆')
  await expect(log).toContainText('获得 1 点充能（1/4）')
  await expect(log).toContainText('调整：朝向 ↓（1/2）')
  await expect(log).toContainText('裂隙 III 已开启！')
  await expect(log).toContainText('裂隙 IV 已开启（花费 4 点以太直接开启）！')
  await expect(log).not.toContainText('Bought Diamond Cluster (4a)')
  await expect(log).not.toContainText('Focused: facing')

  await switchLanguage(page, 'en')
  await expect(log).toContainText('Bought Diamond Cluster (4a) -> Gained Diamond Cluster -> discard pile')
  const enBuyLog = log.locator('div', { hasText: 'Bought Diamond Cluster (4a)' })
  await expect(enBuyLog).toHaveCount(1)
  await expect(enBuyLog).toHaveText('Bought Diamond Cluster (4a) -> Gained Diamond Cluster -> discard pile')
  const enBuyText = await enBuyLog.innerText()
  expect(enBuyText.match(/Gained Diamond Cluster -> discard pile/g)).toHaveLength(1)
  expect(enBuyText).not.toMatch(/[\u0000\u200b-\u200d\ufeff\ufffd]/)
  expect(enBuyText).not.toMatch(/\s{2,}|->\s*->|Gained\s+->/)
  await expect(log).toContainText('Gained 1 charge (1/4)')
  await expect(log).toContainText('Focused: facing ↓ (1/2)')
  await expect(log).toContainText('Breach III OPENED!')
  await expect(log).toContainText('Breach IV opened (4a direct)!')
  await expect(log).not.toContainText('购买了钻石簇')
})

test('failed buy, charge, focus, and open actions keep full warnings without false success', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureMainPhase(page, current => {
    current.game.players[0].bonusAether = 0
  }, ['crystal']) // keep a legal hand action so failed purchases do not auto-end the turn

  const log = page.locator('.log-panel .log')
  const okBefore = await log.locator('div.ok').count()

  await page.locator('.breach[data-breach-index="3"]').getByRole('button', {
    name: 'Focus Breach III for 1 Aether',
    exact: true,
  }).click()
  await expect(log).toContainText('Need 1 Aether, have 0')

  await page.locator('.breach[data-breach-index="4"]').getByRole('button', {
    name: 'Open 4',
    exact: true,
  }).click()
  await expect(log).toContainText('Need 4 Aether (direct open), have 0')

  await page.evaluate(async () => {
    const game = await import('/src/game/useGame.ts')
    await game.buyCard(0)
    await game.gainCharge(1)
  })
  await expect(log).toContainText('Need 4 Aether, have 0')
  await expect(log).toContainText('Need 2 Aether, have 0')

  for (const text of [
    'Need 1 Aether, have 0',
    'Need 4 Aether (direct open), have 0',
    'Need 4 Aether, have 0',
    'Need 2 Aether, have 0',
  ]) {
    const entry = log.getByText(text, { exact: true })
    await expect(entry).toBeVisible()
    await expect(entry).toHaveClass('warn')
  }
  expect(await log.locator('div.ok').count()).toBe(okBefore)
  await expect(log).not.toContainText('Focused:')
  await expect(log).not.toContainText('OPENED!')
  await expect(log).not.toContainText('opened (')
  await expect(log).not.toContainText('Bought ')

  await switchLanguage(page, 'zh')
  for (const [text, count] of [
    ['需要 1 点以太，当前有 0', 1],
    ['需要 4 点以太，当前有 0', 2],
    ['需要 2 点以太，当前有 0', 1],
  ] as const) {
    const entries = log.getByText(text, { exact: true })
    await expect(entries).toHaveCount(count)
    for (let i = 0; i < count; i++) {
      await expect(entries.nth(i)).toBeVisible()
      await expect(entries.nth(i)).toHaveClass('warn')
    }
  }
  await expect(log).not.toContainText('Need 1 Aether')
  await expect(log).not.toContainText('Need 4 Aether')
  await expect(log).not.toContainText('Need 2 Aether')
  await expect(log).not.toContainText('购买了')
  await expect(log).not.toContainText('获得 1 点充能')
  await expect(log).not.toContainText('调整：')
  await expect(log).not.toContainText('已开启')

  await switchLanguage(page, 'en')
  for (const text of [
    'Need 1 Aether, have 0',
    'Need 4 Aether (direct open), have 0',
    'Need 4 Aether, have 0',
    'Need 2 Aether, have 0',
  ]) {
    const entry = log.getByText(text, { exact: true })
    await expect(entry).toBeVisible()
    await expect(entry).toHaveClass('warn')
  }
  await expect(log).not.toContainText('需要 1 点以太')
  await expect(log).not.toContainText('需要 4 点以太')
  await expect(log).not.toContainText('需要 2 点以太')
  await expect(log).not.toContainText('购买了')
  await expect(log).not.toContainText('获得 1 点充能')
  await expect(log).not.toContainText('调整：')
  await expect(log).not.toContainText('已开启')
})
