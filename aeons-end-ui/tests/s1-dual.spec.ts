import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame } from './hidden-season-helpers'
import { resumeLatestSave } from './helpers'
import { ALL_MARKET_CARDS, INITIAL_CARDS, createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame } from '../../aeons-end-engine/src/engine'
import type { GameState } from '../../aeons-end-engine/src/types'

const dualSpellId = [...Object.values(ALL_MARKET_CARDS), ...Object.values(INITIAL_CARDS)]
  .find(card => card.type === 'spell' && card.dualBreach === true)?.id ?? null

function dualSave(name: string, mutate?: (game: GameState) => void) {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama']))
  const activePlayer = game.players[0]!
  game.currentTurn = activePlayer.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  for (const player of game.players) {
    player.hand = []
    player.playedThisTurn = []
    player.discard = []
    for (const breach of player.breaches) {
      breach.opened = false
      breach.focusedThisTurn = false
      breach.prepSpells = []
      breach.preppedThisTurn = []
      breach.preppedSpellFaceDown = []
      breach.preppedSpellInstanceIds = []
      breach.prepSpellPartnerBreach = []
      breach.dualBreachReservation = undefined
    }
  }
  for (const breach of activePlayer.breaches) {
    if (breach.index === 2 || breach.index === 3) breach.opened = true
  }
  activePlayer.hand = [dualSpellId!, 'crystal']
  mutate?.(game)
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
    phase: game.currentPhase,
    selectedPlayer: activePlayer.id,
    discardRemaining: [],
    undoStack: [],
  }
}

async function resumeSave(page: Page, save: ReturnType<typeof dualSave>) {
  await page.addInitScript(saved => {
    localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved]))
  }, save)
  await resumeLatestSave(page)
  await expect(page.locator('.breach[data-breach-index="2"]')).toBeVisible()
  if (await page.locator('.turn-transition-shield').isVisible().catch(() => false)) {
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  }
}

async function readGame(page: Page): Promise<GameState> {
  await page.keyboard.press('Control+d')
  await expect(page.getByText('Debug Tools', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const snapshot = JSON.parse(await page.locator('.debug-panel textarea').inputValue()) as { game: GameState }
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)', exact: true }).click()
  return snapshot.game
}

test('dragging a dual-breach spell marks both Breaches of the legal pair and preps to the smaller primary', async ({ page }) => {
  test.skip(dualSpellId === null, 'requires merged dual-breach spell data')
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, dualSave('dual-prep'))

  const handSpell = page.locator(`.hand [data-hand-card-id="${dualSpellId}"]`)
  const primaryBreach = page.locator('.breach[data-breach-index="2"]')
  const partnerBreach = page.locator('.breach[data-breach-index="3"]')
  const unrelatedBreach = page.locator('.breach[data-breach-index="1"]')
  await handSpell.scrollIntoViewIfNeeded()
  const source = await handSpell.boundingBox()
  const target = await partnerBreach.boundingBox()
  expect(source).not.toBeNull()
  expect(target).not.toBeNull()

  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
  await page.mouse.down()
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 8 })

  await expect(primaryBreach).toHaveClass(/drag-target/)
  await expect(primaryBreach).toHaveAttribute('data-dual-prep-role', 'primary')
  await expect(primaryBreach).toHaveAttribute('data-dual-prep-pair', '2-3')
  await expect(primaryBreach).toHaveAttribute('data-dual-prep-pairs', '2-3')
  await expect(primaryBreach.locator('.dual-prep-badge')).toBeVisible()
  await expect(partnerBreach).toHaveClass(/drag-target/)
  await expect(partnerBreach).toHaveAttribute('data-dual-prep-role', 'partner')
  await expect(partnerBreach).toHaveAttribute('data-dual-prep-pair', '2-3')
  await expect(partnerBreach.locator('.dual-prep-badge')).toBeVisible()
  await expect(unrelatedBreach).not.toHaveClass(/drag-target/)
  await expect(unrelatedBreach).not.toHaveAttribute('data-dual-prep-role', /primary|partner/)

  await page.mouse.up()

  await expect(primaryBreach.locator('.breach-spell-card-frame.dual-breach-spell')).toHaveCount(1)
  await expect(primaryBreach.locator('.breach-spell-card-frame.dual-breach-spell'))
    .toHaveAttribute('data-dual-breach-role', 'primary')
  await expect(primaryBreach.locator('.breach-spell-card-frame.dual-breach-spell'))
    .toHaveAttribute('data-dual-partner-breach-index', '3')
  await expect(primaryBreach.locator('.dual-breach-badge')).toBeVisible()
  await expect(partnerBreach.locator('.dual-breach-reservation')).toHaveCount(1)
  await expect(partnerBreach.locator('.dual-breach-reservation'))
    .toHaveAttribute('data-dual-reserved-card-id', dualSpellId!)
  await expect(partnerBreach.locator('.dual-breach-reservation'))
    .toHaveAttribute('data-dual-primary-breach-index', '2')
  await expect(partnerBreach.locator('.dual-reservation-label')).toBeVisible()
  await expect(partnerBreach.locator('.breach-spell-card-frame')).toHaveCount(0)
  await expect(primaryBreach).toHaveAttribute('data-dual-occupation', 'primary')
  await expect(partnerBreach).toHaveAttribute('data-dual-occupation', 'partner')
  await expect(page.locator('.player-area .breach-spell-card-frame')).toHaveCount(1)

  const game = await readGame(page)
  const player = game.players[0]!
  const primary = player.breaches.find(breach => breach.index === 2)!
  const partner = player.breaches.find(breach => breach.index === 3)!
  expect(primary.prepSpells).toEqual([dualSpellId])
  expect(primary.prepSpellPartnerBreach?.[0]).toBe(3)
  expect(partner.dualBreachReservation).toMatchObject({
    cardId: dualSpellId,
    primaryBreachIndex: 2,
    primarySpellIndex: 0,
  })
})

test('a must-cast dual-breach spell marks both Breaches and casts through one entity', async ({ page }) => {
  test.skip(dualSpellId === null, 'requires merged dual-breach spell data')
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, dualSave('dual-must-cast', game => {
    const player = game.players[0]!
    const primary = player.breaches.find(breach => breach.index === 2)!
    const partner = player.breaches.find(breach => breach.index === 3)!
    primary.opened = true
    partner.opened = false
    primary.prepSpells = [dualSpellId!]
    primary.preppedThisTurn = [false]
    primary.preppedSpellFaceDown = [false]
    primary.preppedSpellInstanceIds = ['dual-cast-copy']
    primary.prepSpellPartnerBreach = [3]
    partner.dualBreachReservation = {
      cardId: dualSpellId!,
      instanceId: 'dual-cast-copy',
      primaryBreachIndex: 2,
      primarySpellIndex: 0,
    }
    player.hand = []
    game.currentPhase = 'casting'
  }))

  const primaryBreach = page.locator('.breach[data-breach-index="2"]')
  const partnerBreach = page.locator('.breach[data-breach-index="3"]')
  const primarySpell = primaryBreach.locator('.breach-spell-card-frame.dual-breach-spell')
  const reservation = partnerBreach.locator('.dual-breach-reservation')

  await expect(primarySpell).toHaveCount(1)
  await expect(primarySpell).toHaveClass(/must-cast-spell/)
  await expect(primarySpell).toHaveClass(/game-highlight--required/)
  await expect(primarySpell).toHaveAttribute('data-dual-must-cast', 'true')
  await expect(primarySpell.locator('.dual-spell-must-cast-badge')).toBeVisible()
  await expect(reservation).toHaveCount(1)
  await expect(reservation).toHaveClass(/game-highlight--required/)
  await expect(reservation).toHaveClass(/must-cast-spell/)
  await expect(reservation).toHaveAttribute('data-dual-must-cast', 'true')
  await expect(reservation.locator('.dual-reservation-must-cast-badge')).toBeVisible()
  await expect(primaryBreach).toHaveClass(/must-cast/)
  await expect(primaryBreach).toHaveClass(/dual-must-cast/)
  await expect(primaryBreach).toHaveAttribute('data-dual-must-cast', 'true')
  await expect(partnerBreach).toHaveClass(/must-cast/)
  await expect(partnerBreach).toHaveClass(/dual-must-cast/)
  await expect(partnerBreach).toHaveAttribute('data-dual-must-cast', 'true')
  await expect(partnerBreach.locator('.breach-spell-card-frame')).toHaveCount(0)
  await expect(page.locator('.player-area .breach-spell-card-frame')).toHaveCount(1)

  await reservation.click({ force: true })
  await expect(page.locator('.player-area .breach-spell-card-frame.dual-breach-spell')).toHaveCount(1)
  await expect(partnerBreach.locator('.dual-breach-reservation')).toHaveCount(1)

  await primarySpell.click()
  await expect(page.locator('.player-area .breach-spell-card-frame')).toHaveCount(0)
  await expect(partnerBreach.locator('.dual-breach-reservation')).toHaveCount(0)
  const game = await readGame(page)
  expect(game.players[0]!.spellsCastThisTurn).toBe(1)
})

test('a Breach occupied by a dual-breach spell is not offered as a combination for another dual-breach spell', async ({ page }) => {
  test.skip(dualSpellId === null, 'requires merged dual-breach spell data')
  await page.setViewportSize({ width: 1440, height: 900 })
  await resumeSave(page, dualSave('dual-occupied', game => {
    const player = game.players[0]!
    const primary = player.breaches.find(breach => breach.index === 2)!
    const partner = player.breaches.find(breach => breach.index === 3)!
    for (const breach of player.breaches) breach.opened = true
    primary.prepSpells = [dualSpellId!]
    primary.preppedThisTurn = [false]
    primary.preppedSpellFaceDown = [false]
    primary.preppedSpellInstanceIds = ['dual-occupied-copy']
    primary.prepSpellPartnerBreach = [3]
    partner.dualBreachReservation = {
      cardId: dualSpellId!,
      instanceId: 'dual-occupied-copy',
      primaryBreachIndex: 2,
      primarySpellIndex: 0,
    }
    player.hand = [dualSpellId!, dualSpellId!]
  }))

  const secondSpell = page.locator(`.hand [data-hand-card-id="${dualSpellId}"]`).nth(1)
  const target = page.locator('.breach[data-breach-index="2"]')
  await secondSpell.scrollIntoViewIfNeeded()
  const source = await secondSpell.boundingBox()
  const targetBox = await target.boundingBox()
  expect(source).not.toBeNull()
  expect(targetBox).not.toBeNull()
  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, { steps: 8 })

  await expect(page.locator('.breach.drag-target')).toHaveCount(0)
  await expect(page.locator('.breach .dual-prep-badge')).toHaveCount(0)
  await expect(page.locator('.breach[data-breach-index="2"]')).toHaveAttribute('data-dual-occupation', 'primary')
  await expect(page.locator('.breach[data-breach-index="3"]')).toHaveAttribute('data-dual-occupation', 'partner')
  await page.mouse.up()
  await expect(page.locator('.player-area .breach-spell-card-frame')).toHaveCount(1)
  await expect(page.locator('.breach .dual-breach-reservation')).toHaveCount(1)
})
